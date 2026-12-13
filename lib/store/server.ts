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
import { openLocalStore } from '@/lib/local/store';
import {
  makeExplicit,
  WRITE_CALLS,
  type WriteCall,
} from '@/lib/local/explicit';
import { createHttpStore } from '@/lib/store/http';
import {
  counts,
  dropOutbox,
  oldest,
  queue,
  refuse,
  remove,
  waiting,
  type Entry,
} from '@/lib/store/outbox';
import type { WealthStore } from '@/lib/store/types';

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
export type ServerStore = WealthStore & {
  // This device's id, which every request names in X-Device-Id and the
  // history names for the movements recorded here.
  device: string;
  // Replaces the copy with the server's data, pulled for `userId`, then
  // applies the changes still waiting on top. Rejects as the request does
  // (Unreachable when there is no answer), leaving the copy as it was.
  pull(userId: string): Promise<void>;
  copy(): Promise<CopyState>;
  // Empties the copy and the outbox, as when its user signs out.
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
};

const UPDATES = new Set<WriteCall>([
  'updateAccount',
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

// The id a create gives its record, which later entries may name.
function created(entry: Entry): string | undefined {
  if (!entry.call.startsWith('create')) return undefined;
  const input = entry.args[entry.call === 'createValuation' ? 1 : 0];
  const id = (input as { id?: unknown } | undefined)?.id;
  return typeof id === 'string' ? id : undefined;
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
export async function openServerStore(
  db: Db,
  send: typeof request,
  today: () => string,
): Promise<ServerStore> {
  const copy = await openLocalStore(db, today);
  const { id: device } = await copy.register();
  const sendAs: typeof request = (path, body, method) =>
    send(path, body, method, { 'X-Device-Id': device });
  const server = createHttpStore(sendAs);

  // Applies the waiting entries again on a fresh copy, so changes the server
  // has not taken yet stay on screen. One that no longer applies is refused;
  // its savepoint undoes whatever part of it was written.
  async function rebase(tx: Db) {
    const local = await openLocalStore(tx, today);
    for (const entry of await waiting(tx)) {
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
      }
      await tx.run('RELEASE entry');
    }
  }

  // One pull at a time, each started after the last ended, so an answer
  // from before a change never lands after one from after it.
  let pulling: Promise<unknown> = Promise.resolve();
  const pull = (userId: string): Promise<void> => {
    const pulled = pulling.then(async () => {
      const snapshot = await sendAs<Snapshot>('/v1/snapshot');
      await db.transaction(async (tx) => {
        // Another user's changes are never sent under this one's session.
        const before = await copyState(tx);
        if (before && before.userId !== userId) await dropOutbox(tx);
        await importSnapshot(tx, snapshot, userId, new Date().toISOString());
        await rebase(tx);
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
      await refuse(db, later, null, `depends on ${ids.get(named)}`);
      const own = created(later);
      if (own !== undefined) ids.set(own, later.id);
    }
  }

  // Sends one entry and settles it. False when the server did not answer,
  // which leaves the entry waiting.
  async function deliver(entry: Entry): Promise<boolean> {
    try {
      await callOf(server, entry.call)(...entry.args);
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
    await remove(db, entry);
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
    (call: WriteCall): Call =>
    async (...args) => {
      const result = await db.transaction((tx) => apply(tx, call, args));
      // The change is saved; the person need not wait for the server.
      sync().catch(() => undefined);
      return result;
    };
  const writes = Object.fromEntries(
    WRITE_CALLS.map((call) => [call, write(call)]),
  ) as unknown as Pick<WealthStore, WriteCall>;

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
    recurring: () => copy.recurring(),
    dueOccurrences: () => copy.dueOccurrences(),
    ...writes,
    pull,
    copy: () => copyState(db),
    clear: () =>
      db.transaction(async (tx) => {
        await clearCopy(tx);
        await dropOutbox(tx);
      }),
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
  };
}
