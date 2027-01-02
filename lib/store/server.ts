import { isApiError, Unreachable, type request } from '@/lib/api';
import { SignedOut } from '@/lib/auth';
import type { Db } from '@/lib/local/db';
import {
  clearCopy,
  copyState,
  importSnapshot,
  type CopyState,
  type Snapshot,
} from '@/lib/local/snapshot';
import { memoryPhotoFiles, type PhotoFiles } from '@/lib/local/photo-files';
import { openLocalStore } from '@/lib/local/store';
import {
  makeExplicit,
  WRITE_CALLS,
  type WriteCall,
} from '@/lib/local/explicit';
import { createHttpStore } from '@/lib/store/http';
import {
  counts,
  dependantOf,
  discard,
  dropOutbox,
  oldest,
  queue,
  refuse,
  refused,
  remove,
  rename,
  waiting,
  type Entry,
  type Refused,
} from '@/lib/store/outbox';
import type { DeviceStore, WealthStore } from '@/lib/store/types';
import type { DueOccurrence } from '@/lib/types';

// What a sync round leaves: entries still waiting, entries refused, and
// whether it stopped because the server did not answer.
export type SyncResult = { waiting: number; refused: number; offline: boolean };

// A write call to apply. Its args may be read from the copy as it stands
// when the change is applied, for an id the server gave.
export type Change = {
  call: WriteCall;
  args: unknown[] | ((copy: Db) => Promise<unknown[]>);
};

// The change at `index` of a batch was refused; nothing of the batch stays.
export class ChangeRefused extends Error {
  constructor(
    readonly index: number,
    readonly cause: unknown,
  ) {
    super((cause as Error).message);
  }
}

// Server mode: every change goes to the copy of the server's data in `db`
// and to an outbox, in one transaction, and a sync round sends the outbox to
// wealth-service oldest first. Every read comes from the copy, so the
// screens work the same whether or not the server answers.
export type ServerStore = DeviceStore & {
  // This device's id, which every request names in X-Device-Id and the
  // history names for the movements recorded here.
  device: string;
  // Replaces the copy with the server's data, pulled for `userId`, then
  // applies the changes still waiting on top. Rejects as the request does
  // (Unreachable when there is no answer), leaving the copy as it was.
  pull(userId: string): Promise<void>;
  copy(): Promise<CopyState>;
  // Empties the copy and the outbox and deletes the photo files, as when its
  // user signs out.
  clear(): Promise<void>;
  // Sends what waits in the outbox, then pulls once nothing waits. Rejects
  // with SignedOut when the session is gone; the entries stay.
  sync(): Promise<SyncResult>;
  outbox(): Promise<{ waiting: number; refused: number }>;
  // Applies `changes` as the write calls do, to the copy and the outbox, all
  // in one transaction with `alongside`, and starts no round: whoever queues
  // many changes sends them with one sync() after. Rejects with
  // ChangeRefused, leaving everything as it was.
  writeAll(
    changes: readonly Change[],
    alongside?: (tx: Db) => Promise<void>,
  ): Promise<void>;
  // Applies `changes` to the copy only, lets `look` read the result, then
  // undoes them. With no changes, a plain read of the copy.
  rehearse<T>(
    changes: readonly Change[],
    look: (copy: Db) => Promise<T>,
  ): Promise<T>;
  // The "Couldn't sync" list: what the server refused, oldest first.
  refusedChanges(): Promise<Refused[]>;
  // Drops the refused change `id` and the refused changes that depend on it.
  discard(id: string): Promise<void>;
  // The writes, each of which also drops the refused change `id` (as discard
  // does) in the same transaction, so a redo replaces what it redoes. A write
  // the copy refuses leaves the refused change in the list.
  redo(id: string): Pick<WealthStore, WriteCall>;
};

const UPDATES = new Set<WriteCall>([
  'updateAccount',
  'updateAsset',
  'updateValuation',
  'updateBucket',
  'updateGoal',
  'updateRecurring',
]);

// Reversal has no client id, so a resent one answers this; the first one
// did the work.
const ALREADY_REVERSED = 'Transaction was already reversed';

type Call = (...args: unknown[]) => Promise<unknown>;

// Thrown to roll a rehearsal back once it has been looked at.
const UNDO = new Error('rehearsal undone');
const callOf = (store: WealthStore, call: WriteCall) =>
  store[call] as unknown as Call;

// The id a change gives the record it creates, which later entries may name:
// a create's own, or that of the movement a confirm or a completion records.
function created({ call, args }: Entry): string | undefined {
  const [first, second] = args as (Record<string, unknown> | undefined)[];
  const record =
    call === 'completeGoal'
      ? second?.expense
      : call === 'createValuation' ||
          call === 'createGoalPhoto' ||
          call === 'confirmOccurrence'
        ? second
        : call.startsWith('create')
          ? first
          : undefined;
  const id = (record as { id?: unknown } | undefined)?.id;
  return typeof id === 'string' ? id : undefined;
}

// The server takes no id for the movement a confirm records. Once it has
// recorded it as `theirs`, the copy and the changes waiting call it that, so
// they reach it: a category change, or its reversal.
async function adopt(tx: Db, ours: string | undefined, theirs: unknown) {
  if (ours === undefined || typeof theirs !== 'string' || ours === theirs)
    return;
  await rename(tx, ours, theirs);
  await tx.run(
    // One statement: a reversal's reference is checked as it ends.
    `UPDATE transactions SET
       id = CASE id WHEN ? THEN ? ELSE id END,
       reversal_of = CASE reversal_of WHEN ? THEN ? ELSE reversal_of END
     WHERE ? IN (id, reversal_of)`,
    [ours, theirs, ours, theirs, ours],
  );
}

// The ids of `ids` that `value` names anywhere inside it.
function names(value: unknown, ids: ReadonlyMap<string, string>): string[] {
  if (typeof value === 'string') return ids.has(value) ? [value] : [];
  if (Array.isArray(value)) return value.flatMap((item) => names(item, ids));
  if (value && typeof value === 'object')
    return Object.values(value).flatMap((item) => names(item, ids));
  return [];
}

// S3 answers a stale version with the current record itself, which has no
// problem detail or title.
const isStale = (entry: Entry, error: unknown) =>
  isApiError(error, 409) &&
  UPDATES.has(entry.call) &&
  error.problem.detail === undefined &&
  error.problem.title === undefined;

// `send` is lib/api's `request`. Every request names this database's device
// id in X-Device-Id, so the server can tell which device recorded what.
// `files` holds the bytes of the copy's photos.
export async function openServerStore(
  db: Db,
  send: typeof request,
  today: () => string,
  files: PhotoFiles = memoryPhotoFiles(),
): Promise<ServerStore> {
  const copy = await openLocalStore(db, today);
  const { id: device } = await copy.register();
  const sendAs: typeof request = (path, body, method) =>
    send(path, body, method, { 'X-Device-Id': device });
  const server = createHttpStore(sendAs, files);

  // Applies the waiting entries again on a fresh copy, so changes the server
  // has not taken yet stay on screen. One that no longer applies is refused;
  // its savepoint undoes whatever part of it was written.
  async function rebase(tx: Db) {
    const local = await openLocalStore(tx, today);
    // A confirm that landed though its answer never came.
    for (const entry of await waiting(tx)) {
      if (entry.call !== 'confirmOccurrence') continue;
      const [id, body] = entry.args as [string, { occurrenceOn?: string }];
      const [row] = await tx.query<{ id: string }>(
        'SELECT id FROM transactions WHERE recurring_id = ? AND occurrence_on = ?',
        [id, body.occurrenceOn ?? null],
      );
      await adopt(tx, created(entry), row?.id);
    }
    // The ids refused creates were to make, by the entry that made them.
    const missing = new Map<string, string>();
    for (const entry of await waiting(tx)) {
      const [named] = names(entry.args, missing);
      if (named !== undefined) {
        await refuse(tx, entry, null, dependantOf(missing.get(named)!));
        const own = created(entry);
        if (own !== undefined) missing.set(own, entry.id);
        continue;
      }
      await tx.run('SAVEPOINT entry');
      try {
        await callOf(local, entry.call)(...entry.args);
      } catch (error) {
        await tx.run('ROLLBACK TO entry');
        await refuse(
          tx,
          entry,
          isApiError(error) ? error.status : null,
          (error as Error).message,
        );
        const own = created(entry);
        if (own !== undefined) missing.set(own, entry.id);
      }
      await tx.run('RELEASE entry');
    }
  }

  // Why the AUTO job could not record an occurrence (S5) is in
  // /v1/recurring/due, and in the snapshot only once the server puts it
  // there. Until then the due list is asked too, and only when an AUTO
  // occurrence is due, since only then can there be a reason.
  async function withPendingReasons(snapshot: Snapshot): Promise<Snapshot> {
    const recurring: unknown[] = Array.isArray(snapshot?.recurring)
      ? snapshot.recurring
      : [];
    const unsaid = (item: unknown): item is Snapshot['recurring'][number] =>
      typeof item === 'object' && item !== null && !('pendingReason' in item);
    const asks = recurring.some(
      (item) =>
        unsaid(item) &&
        item.mode === 'AUTO' &&
        item.nextOn !== null &&
        item.nextOn <= today(),
    );
    if (!asks) return snapshot;
    const due = await sendAs<DueOccurrence[]>('/v1/recurring/due');
    const reasons = new Map(
      due.map((item) => [item.recurringId, item.reason ?? null]),
    );
    return {
      ...snapshot,
      recurring: recurring.map((item) =>
        unsaid(item)
          ? { ...item, pendingReason: reasons.get(item.id) ?? null }
          : item,
      ) as Snapshot['recurring'],
    };
  }

  // One pull at a time, each started after the last ended, so an answer
  // from before a change never lands after one from after it.
  let pulling: Promise<unknown> = Promise.resolve();
  const pull = (userId: string): Promise<void> => {
    const pulled = pulling.then(async () => {
      const snapshot = await withPendingReasons(
        await sendAs<Snapshot>('/v1/snapshot'),
      );
      await db.transaction(async (tx) => {
        // Another user's changes are never sent under this one's session.
        const before = await copyState(tx);
        const another = before !== null && before.userId !== userId;
        if (another) await dropOutbox(tx);
        await importSnapshot(tx, snapshot, userId, new Date().toISOString());
        await rebase(tx);
        // Last, and before anyone can read the new copy: no photo of the new
        // user's is here yet.
        if (another) await files.keep([]);
      });
    });
    pulling = pulled.catch(() => undefined);
    return pulled;
  };

  // Refuses every later waiting entry that names an id `entry` created,
  // and those that name theirs in turn.
  async function refuseDependants(entry: Entry) {
    const id = created(entry);
    if (id === undefined) return;
    const ids = new Map([[id, entry.id]]);
    for (const later of await waiting(db)) {
      const [named] = names(later.args, ids);
      if (named === undefined) continue;
      await refuse(db, later, null, dependantOf(ids.get(named)!));
      const own = created(later);
      if (own !== undefined) ids.set(own, later.id);
    }
  }

  // Sends one entry and settles it. False when the server did not answer,
  // which leaves the entry waiting.
  async function deliver(entry: Entry): Promise<boolean> {
    let answer: unknown;
    try {
      answer = await callOf(server, entry.call)(...entry.args);
    } catch (error) {
      if (error instanceof Unreachable) return false;
      if (error instanceof SignedOut || !isApiError(error)) throw error;
      if (
        error.status === 409 &&
        entry.call === 'reverseTransaction' &&
        error.problem.detail === ALREADY_REVERSED
      ) {
        await remove(db, entry);
        return true;
      }
      if (isStale(entry, error))
        await refuse(db, entry, 409, 'stale', error.problem);
      else await refuse(db, entry, error.status, error.message);
      await refuseDependants(entry);
      return true;
    }
    if (entry.call === 'confirmOccurrence')
      await db.transaction(async (tx) => {
        await adopt(tx, created(entry), (answer as { id?: unknown })?.id);
        await remove(tx, entry);
      });
    else await remove(db, entry);
    return true;
  }

  // Sends the waiting entries oldest first. False when the server stopped
  // answering, which leaves the rest waiting.
  async function deliverAll(): Promise<boolean> {
    const next = await oldest(db);
    if (!next) return true;
    return (await deliver(next)) && deliverAll();
  }

  async function round(): Promise<SyncResult> {
    let offline = !(await deliverAll());
    const state = await copyState(db);
    if (!offline && state) {
      try {
        await pull(state.userId);
      } catch (error) {
        if (!(error instanceof Unreachable)) throw error;
        offline = true;
      }
    }
    return { ...(await counts(db)), offline };
  }

  // One round at a time. A call made during a round joins it: the round
  // sends what is queued while it sends, so only a change queued during its
  // pull is left, and then one more round runs. Each round downloads the
  // whole snapshot, so a round per call would cost a download per tap.
  let running: Promise<SyncResult> | undefined;
  const sync = (): Promise<SyncResult> => {
    if (!running) {
      running = round().finally(() => (running = undefined));
      return running;
    }
    return running.then((result) =>
      result.waiting > 0 && !result.offline ? sync() : result,
    );
  };

  // Applies the change to the copy, where a refusal throws at once for the
  // person to see, and queues it unless this is a rehearsal.
  async function apply(
    tx: Db,
    call: WriteCall,
    args: unknown[],
    queued = true,
  ): Promise<unknown> {
    const explicit = await makeExplicit(tx, call, args, today());
    const local = await openLocalStore(tx, today);
    const done = await callOf(local, call)(...explicit);
    if (queued) await queue(tx, call, explicit);
    return done;
  }

  // Each change in turn; a refusal names which one it was.
  async function applyAll(tx: Db, changes: readonly Change[], queued: boolean) {
    for (const [index, { call, args }] of changes.entries()) {
      try {
        const given = typeof args === 'function' ? await args(tx) : args;
        await apply(tx, call, given, queued);
      } catch (error) {
        throw new ChangeRefused(index, error);
      }
    }
  }

  const write =
    (call: WriteCall, replaces?: string): Call =>
    async (...args) => {
      const result = await db.transaction(async (tx) => {
        const done = await apply(tx, call, args);
        if (replaces !== undefined) await discard(tx, replaces);
        return done;
      });
      // The change is saved; the person need not wait for the server.
      sync().catch(() => undefined);
      return result;
    };
  const writesFor = (replaces?: string) =>
    Object.fromEntries(
      WRITE_CALLS.map((call) => [call, write(call, replaces)]),
    ) as unknown as Pick<WealthStore, WriteCall>;
  const writes = writesFor();

  return {
    device,
    register: () => server.register(),
    // The copy's dashboard, under the id the server knows its user by.
    dashboard: async () => {
      const [dashboard, state] = await Promise.all([
        copy.dashboard(),
        copyState(db),
      ]);
      return { ...dashboard, userId: state?.userId ?? '' };
    },
    transactions: (page) => copy.transactions(page),
    valuations: (accountId, from) => copy.valuations(accountId, from),
    assets: () => copy.assets(),
    recurring: () => copy.recurring(),
    dueOccurrences: () => copy.dueOccurrences(),
    completedGoals: () => copy.completedGoals(),
    years: () => copy.years(),
    yearFlow: (year) => copy.yearFlow(year),
    ...writes,
    pull,
    copy: () => copyState(db),
    clear: async () => {
      await db.transaction(async (tx) => {
        await clearCopy(tx);
        await dropOutbox(tx);
      });
      await files.keep([]);
    },
    sync,
    outbox: () => counts(db),
    writeAll: (changes, alongside) =>
      db.transaction(async (tx) => {
        await applyAll(tx, changes, true);
        await alongside?.(tx);
      }),
    rehearse: async <T>(
      changes: readonly Change[],
      look: (copy: Db) => Promise<T>,
    ) => {
      let seen: { value: T } | undefined;
      await db
        .transaction(async (tx) => {
          await applyAll(tx, changes, false);
          seen = { value: await look(tx) };
          throw UNDO;
        })
        .catch((error: unknown) => {
          if (error !== UNDO) throw error;
        });
      return seen!.value;
    },
    refusedChanges: () => refused(db),
    discard: (id) => db.transaction((tx) => discard(tx, id)),
    redo: (id) => writesFor(id),
  };
}
