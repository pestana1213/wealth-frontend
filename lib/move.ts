import { t } from '@/lib/i18n';
import type { Db } from '@/lib/local/db';
import type { WriteCall } from '@/lib/local/explicit';
import { linesOf } from '@/lib/local/lines';
import type { PhotoFiles } from '@/lib/local/photo-files';
import type { Leg, LineRow } from '@/lib/local/rules/model';
import {
  occurrenceOnOrAfter,
  type Schedule,
} from '@/lib/local/rules/recurring';
import { OUTBOX_META, refused } from '@/lib/store/outbox';
import {
  ChangeRefused,
  type Change,
  type ServerStore,
} from '@/lib/store/server';
import type {
  AccountType,
  AssetClass,
  Category,
  MovementType,
  RecurringFrequency,
  RecurringMode,
} from '@/lib/types';

/*
 * Moving the data kept "On this device" into an empty account on a server
 * (plan 3, F5). The device's history is replayed through the server store's
 * write path, so it lands in the server's copy and outbox as any change made
 * in server mode does, and each create carries the device's id. The device's
 * database is only read.
 *
 * Accounts (at the sum of their adjustments), assets, buckets (at their
 * opening amount, in the account they started in), goals and recurrings come
 * first. A valuation replays as it is now, lines included: no history is kept
 * of its corrections.
 * The server checks each change against balances as they stand, not as of a
 * date, so history follows in the order the device accepted it (when each
 * row was created), each movement on its own date: every state the
 * replay passes through is one the device passed through, and the rules the
 * device applied are the server's. Bucket corrections replay at their place
 * in that order, and a bucket that moved between accounts moves at a point
 * where it was empty, between its last movement in the old account and its
 * first in the new one.
 *
 * What a confirm records cannot name an id, so its movement and the
 * recurring's state are matched by recurring and occurrence. A recurring is
 * made in CONFIRM mode, takes the name, category and sides each recorded
 * occurrence shows before that occurrence is confirmed again, and only at
 * the end gets today's values, its nextOn, and AUTO if it is AUTO: the
 * server's job never records an occurrence twice. Archiving and deleting
 * come last. Deleted goals are left out: nothing refers to them.
 *
 * The expense a goal was completed with replays as that completion, at the
 * expense's place in the history. A completion without one moves no money,
 * so it waits for the end, before its bucket is archived, and photos follow
 * it. Their bytes are in files, copied to the server's files before the
 * changes that name them are queued.
 */

type Stamped = { id: string; createdAt: string };
type Cents = number;

// The rows of one database, device or copy, that a move reads and compares.
// Amounts in cents; deleted rows marked, as the device keeps them.
export type Data = {
  accounts: (Stamped & { name: string; type: AccountType; balance: Cents })[];
  buckets: (Stamped & {
    accountId: string;
    name: string;
    balance: Cents;
    archived: boolean;
  })[];
  goals: (Stamped & {
    bucketId: string;
    amount: Cents;
    objective: string | null;
    completedOn: string | null;
    // The expense its completion recorded.
    spentTransactionId: string | null;
    deleted: boolean;
  })[];
  photos: (Stamped & { goalId: string })[];
  recurrings: (Stamped &
    Schedule & {
      name: string;
      from: Leg | null;
      to: Leg | null;
      amount: Cents;
      category: Category;
      mode: RecurringMode;
      nextOn: string | null;
      deleted: boolean;
    })[];
  skips: (Stamped & { recurringId: string; on: string; deleted: boolean })[];
  transactions: (Stamped & {
    from: Leg | null;
    to: Leg | null;
    amount: Cents;
    type: MovementType;
    category: Category;
    occurredAt: string;
    description: string | null;
    reversalOf: string | null;
    recurringId: string | null;
    occurrenceOn: string | null;
  })[];
  assets: (Stamped & { name: string; assetClass: AssetClass })[];
  valuations: (Stamped & {
    accountId: string;
    value: Cents;
    invested: Cents;
    valuedAt: string;
    lines: LineRow[];
  })[];
  // Balance set by hand: an opening amount or a bucket's correction.
  adjustments: (Stamped & {
    accountId: string | null;
    bucketId: string | null;
    delta: Cents;
  })[];
};

type Sides = {
  fromAccount: string | null;
  fromBucket: string | null;
  toAccount: string | null;
  toBucket: string | null;
};
const SIDES = `provider_account_id AS fromAccount, source_bucket_id AS fromBucket,
  destination_account_id AS toAccount, destination_bucket_id AS toBucket`;
const legs = <T extends Sides>({
  fromAccount,
  fromBucket,
  toAccount,
  toBucket,
  ...row
}: T) => ({
  ...row,
  from:
    fromAccount === null
      ? null
      : { accountId: fromAccount, bucketId: fromBucket },
  to: toAccount === null ? null : { accountId: toAccount, bucketId: toBucket },
});
const ORDER = 'ORDER BY created_at, id';
const STAMPS = 'id, created_at AS createdAt';

export async function readData(db: Db): Promise<Data> {
  const accounts = await db.query<Data['accounts'][number]>(
    `SELECT ${STAMPS}, name, type, current_amount AS balance FROM accounts
     WHERE deleted_at IS NULL ${ORDER}`,
  );
  const buckets = await db.query<
    Omit<Data['buckets'][number], 'archived'> & { archived: number }
  >(
    `SELECT ${STAMPS}, account_id AS accountId, name, current_amount AS balance,
       archived FROM buckets WHERE deleted_at IS NULL ${ORDER}`,
  );
  const goals = await db.query<
    Omit<Data['goals'][number], 'deleted'> & { deleted: number }
  >(
    `SELECT ${STAMPS}, bucket_id AS bucketId, goal_amount AS amount,
       goal_objective AS objective, completed_on AS completedOn,
       spent_transaction_id AS spentTransactionId,
       deleted_at IS NOT NULL AS deleted
     FROM goals ${ORDER}`,
  );
  const photos = await db.query<Data['photos'][number]>(
    `SELECT ${STAMPS}, goal_id AS goalId FROM goal_photos
     WHERE deleted_at IS NULL ${ORDER}`,
  );
  const recurrings = await db.query<
    Omit<Data['recurrings'][number], 'from' | 'to' | 'deleted'> &
      Sides & { deleted: number }
  >(
    `SELECT ${STAMPS}, name, ${SIDES}, transaction_amount AS amount, category,
       frequency, day, starts_on AS startsOn, ends_on AS endsOn, mode,
       next_on AS nextOn, deleted_at IS NOT NULL AS deleted
     FROM recurring ${ORDER}`,
  );
  const skips = await db.query<
    Omit<Data['skips'][number], 'deleted'> & { deleted: number }
  >(
    `SELECT ${STAMPS}, recurring_id AS recurringId, occurrence_on AS "on",
       deleted_at IS NOT NULL AS deleted FROM recurring_skips ${ORDER}`,
  );
  const transactions = await db.query<
    Omit<Data['transactions'][number], 'from' | 'to'> & Sides
  >(
    `SELECT ${STAMPS}, ${SIDES}, transaction_amount AS amount, type, category,
       occurred_at AS occurredAt, description, reversal_of AS reversalOf,
       recurring_id AS recurringId, occurrence_on AS occurrenceOn
     FROM transactions WHERE deleted_at IS NULL ${ORDER}`,
  );
  const assets = await db.query<Data['assets'][number]>(
    `SELECT ${STAMPS}, name, asset_class AS assetClass FROM assets
     WHERE deleted_at IS NULL ${ORDER}`,
  );
  const valuations = await db.query<
    Omit<Data['valuations'][number], 'lines'> & { lines: string | null }
  >(
    `SELECT ${STAMPS}, account_id AS accountId, value,
       invested_money AS invested, valued_at AS valuedAt, lines
     FROM account_valuations WHERE deleted_at IS NULL ${ORDER}`,
  );
  const adjustments = await db.query<Data['adjustments'][number]>(
    `SELECT ${STAMPS}, account_id AS accountId, bucket_id AS bucketId,
       amount - previous_amount AS delta
     FROM balance_adjustments WHERE deleted_at IS NULL ${ORDER}`,
  );
  const flag = <T extends { deleted: number }>(row: T) => ({
    ...row,
    deleted: row.deleted === 1,
  });
  return {
    accounts,
    buckets: buckets.map((row) => ({ ...row, archived: row.archived === 1 })),
    goals: goals.map(flag),
    photos,
    recurrings: recurrings.map((row) => flag(legs(row))),
    skips: skips.map(flag),
    transactions: transactions.map(legs),
    assets,
    valuations: valuations.map((row) => ({
      ...row,
      lines: linesOf(row.lines),
    })),
    adjustments,
  };
}

// What the person is shown before anything is sent: what the device holds
// as its screens show it, and the dates its movements span.
export type Preview = {
  accounts: number;
  buckets: number;
  goals: number;
  // Of those goals, the ones marked as spent.
  completed: number;
  photos: number;
  // Photos whose bytes this device no longer has, which are not sent.
  photosMissing: number;
  recurrings: number;
  movements: number;
  assets: number;
  valuations: number;
  from: string | null;
  to: string | null;
};

// One change of the move: a write call and its args, as plain data so a plan
// can be kept. A reversal of a recorded occurrence names the occurrence,
// since only the server knows the id of what its confirm recorded.
export type Occurrence = { recurringId: string; occurrenceOn: string };
export type Step = { call: WriteCall; args: unknown[] };

export type Plan = { steps: Step[]; preview: Preview };

export type Refusal =
  // The server account holds data already.
  | 'notEmpty'
  // A balance on the device is not what its history adds up to.
  | 'unbalanced'
  // The replay would leave the server unlike the device, or is refused.
  | 'differs'
  // The server refused a change it was sent.
  | 'refused';

export class MoveRefused extends Error {
  constructor(
    readonly reason: Refusal,
    readonly details: string[] = [],
  ) {
    super(t().move.refused[reason]);
  }
}

// The server did not answer; what was queued waits for the next try.
export class MoveInterrupted extends Error {
  constructor() {
    super(t().move.interrupted);
  }
}

// Decimal euros, as the API takes them.
const euros = (cents: Cents) => {
  const whole = Math.abs(cents);
  return `${cents < 0 ? '-' : ''}${Math.floor(whole / 100)}.${String(whole % 100).padStart(2, '0')}`;
};

const sameLeg = (a: Leg | null, b: Leg | null) =>
  (a?.accountId ?? null) === (b?.accountId ?? null) &&
  (a?.bucketId ?? null) === (b?.bucketId ?? null);

// A side as a create or an edit names it: a bucket alone, or an account.
const sideBody = (prefix: 'from' | 'to', leg: Leg | null) => ({
  [`${prefix}AccountId`]: leg && !leg.bucketId ? leg.accountId : null,
  [`${prefix}BucketId`]: leg?.bucketId ?? null,
});

const DAY = 86_400_000;
const nextDay = (date: string) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + DAY).toISOString().slice(0, 10);
const scheduleOf = ({ frequency, day, startsOn, endsOn }: Schedule) => ({
  frequency: frequency as RecurringFrequency,
  day,
  startsOn,
  endsOn,
});

type Event =
  | { at: Stamped; kind: 'movement'; row: Data['transactions'][number] }
  | { at: Stamped; kind: 'skip'; row: Data['skips'][number] }
  | { at: Stamped; kind: 'correction'; row: Data['adjustments'][number] }
  | { at: Stamped; kind: 'valuation'; row: Data['valuations'][number] };

const byCreation = (a: Stamped, b: Stamped) =>
  a.createdAt < b.createdAt
    ? -1
    : a.createdAt > b.createdAt
      ? 1
      : a.id < b.id
        ? -1
        : a.id > b.id
          ? 1
          : 0;

// The changes that rebuild `data` on an empty server, in order. Refuses with
// "unbalanced" when a balance is not what the device's own history adds up
// to: replayed, it could not end where the device is. `today` dates the
// edit that sets a recurring's nextOn when that is still ahead. The photos
// in `lost` have no bytes to send and are left out.
export function planMove(
  data: Data,
  today: string,
  lost: ReadonlySet<string> = new Set(),
): Plan {
  const head: Step[] = [];
  const stream: Step[] = [];
  const tail: Step[] = [];
  const last: Step[] = [];
  // Bucket moves, placed before the stream step at their index.
  const before = new Map<number, Step[]>();
  const step = (call: WriteCall, ...args: unknown[]): Step => ({ call, args });

  const byId = new Map(data.transactions.map((row) => [row.id, row]));
  const goals = data.goals.filter((row) => !row.deleted);
  const goalIds = new Set(goals.map((row) => row.id));
  const photos = data.photos.filter((row) => goalIds.has(row.goalId));
  // The live goal each linked expense completed.
  const completedBy = new Map(
    goals.flatMap((row) =>
      row.spentTransactionId === null
        ? []
        : [[row.spentTransactionId, row] as const],
    ),
  );
  const withHistory = new Set(
    data.transactions.map((row) => row.recurringId).filter(Boolean),
  );
  const moved = data.recurrings.filter(
    (row) => !row.deleted || withHistory.has(row.id),
  );
  const movedIds = new Set(moved.map((row) => row.id));

  // Each bucket's first adjustment opened it; the later ones are corrections.
  const opening = new Map<string, Cents>();
  const corrections: Data['adjustments'] = [];
  for (const row of data.adjustments) {
    const target = (row.accountId ?? row.bucketId)!;
    if (row.bucketId !== null && opening.has(target)) corrections.push(row);
    else opening.set(target, (opening.get(target) ?? 0) + row.delta);
  }

  const events: Event[] = [
    ...data.transactions.map(
      (row) => ({ at: row, kind: 'movement', row }) as const,
    ),
    ...data.skips
      .filter((row) => movedIds.has(row.recurringId))
      .map((row) => ({ at: row, kind: 'skip', row }) as const),
    ...corrections.map(
      (row) => ({ at: row, kind: 'correction', row }) as const,
    ),
    ...data.valuations.map(
      (row) => ({ at: row, kind: 'valuation', row }) as const,
    ),
  ].sort((a, b) => byCreation(a.at, b.at));

  // A bucket starts in the account its first movement names.
  const firstAccount = new Map<string, string>();
  for (const event of events) {
    if (event.kind !== 'movement') continue;
    for (const leg of [event.row.from, event.row.to])
      if (leg?.bucketId && !firstAccount.has(leg.bucketId))
        firstAccount.set(leg.bucketId, leg.accountId);
  }

  const accountBalance = new Map<string, Cents>();
  for (const account of data.accounts) {
    const amount = opening.get(account.id) ?? 0;
    accountBalance.set(account.id, amount);
    head.push(
      step('createAccount', {
        id: account.id,
        name: account.name,
        type: account.type,
        currentAmount: euros(amount),
      }),
    );
  }

  for (const { id, name, assetClass } of data.assets)
    head.push(step('createAsset', { id, name, assetClass }));

  // Where each bucket is in the replay, what it holds, and the latest stream
  // index since its last movement at which it held nothing: where it can move.
  const buckets = new Map<
    string,
    { account: string; balance: Cents; emptyAt: number | null }
  >();
  for (const bucket of data.buckets) {
    const amount = opening.get(bucket.id) ?? 0;
    const account = firstAccount.get(bucket.id) ?? bucket.accountId;
    buckets.set(bucket.id, {
      account,
      balance: amount,
      emptyAt: amount === 0 ? 0 : null,
    });
    head.push(
      step('createBucket', {
        id: bucket.id,
        accountId: account,
        name: bucket.name,
        currentAmount: euros(amount),
      }),
    );
  }

  for (const goal of goals)
    head.push(
      step('createGoal', {
        id: goal.id,
        bucketId: goal.bucketId,
        goalAmount: euros(goal.amount),
        goalObjective: goal.objective,
      }),
    );

  // A side as the replay holds it: a bucket in the account it is in now.
  const resolved = (leg: Leg | null): Leg | null =>
    leg?.bucketId
      ? {
          accountId: buckets.get(leg.bucketId)!.account,
          bucketId: leg.bucketId,
        }
      : leg;

  // Each recurring as the replay holds it.
  const recurrings = new Map<
    string,
    {
      row: Data['recurrings'][number];
      name: string;
      category: Category;
      from: Leg | null;
      to: Leg | null;
      nextOn: string | null;
    }
  >();
  for (const row of moved) {
    const first = data.transactions.find(
      (item) => item.recurringId === row.id && item.reversalOf === null,
    );
    const shape = {
      name: first?.description ?? row.name,
      category: first?.category ?? row.category,
      from: first ? first.from : row.from,
      to: first ? first.to : row.to,
    };
    head.push(
      step('createRecurring', {
        id: row.id,
        name: shape.name,
        ...sideBody('from', shape.from),
        ...sideBody('to', shape.to),
        transactionAmount: euros(row.amount),
        category: shape.category,
        ...scheduleOf(row),
        mode: 'CONFIRM',
      }),
    );
    recurrings.set(row.id, {
      row,
      ...shape,
      from: resolved(shape.from),
      to: resolved(shape.to),
      nextOn: occurrenceOnOrAfter(row, row.startsOn),
    });
  }

  // Moves a bucket the movement names in another account there first, at
  // the latest point it was empty.
  const followBucket = (leg: Leg | null) => {
    if (!leg?.bucketId) return;
    const bucket = buckets.get(leg.bucketId)!;
    if (bucket.account === leg.accountId) return;
    const index = bucket.emptyAt ?? stream.length;
    before.set(index, [
      ...(before.get(index) ?? []),
      step('updateBucket', leg.bucketId, { accountId: leg.accountId }),
    ]);
    bucket.account = leg.accountId;
  };

  const post = (row: Data['transactions'][number]) => {
    const { from, to, amount } = row;
    if (from?.accountId !== to?.accountId) {
      if (from)
        accountBalance.set(
          from.accountId,
          accountBalance.get(from.accountId)! - amount,
        );
      if (to)
        accountBalance.set(
          to.accountId,
          accountBalance.get(to.accountId)! + amount,
        );
    }
    for (const [leg, sign] of [
      [from, -1],
      [to, 1],
    ] as const) {
      if (!leg?.bucketId || from?.bucketId === to?.bucketId) continue;
      const bucket = buckets.get(leg.bucketId)!;
      bucket.balance += sign * amount;
      bucket.emptyAt = bucket.balance === 0 ? stream.length : null;
    }
  };

  type Replayed = NonNullable<ReturnType<typeof recurrings.get>>;
  // The recurring named, sided and categorised as `want`, as it was when it
  // recorded the occurrence about to be confirmed.
  const reshape = (
    recurring: Replayed,
    want: Pick<Replayed, 'name' | 'category' | 'from' | 'to'>,
  ): Record<string, unknown> => {
    const body: Record<string, unknown> = {};
    if (recurring.name !== want.name) body.name = recurring.name = want.name;
    if (recurring.category !== want.category)
      body.category = recurring.category = want.category;
    if (!sameLeg(recurring.from, want.from)) {
      Object.assign(body, sideBody('from', want.from));
      recurring.from = resolved(want.from);
    }
    if (!sameLeg(recurring.to, want.to)) {
      Object.assign(body, sideBody('to', want.to));
      recurring.to = resolved(want.to);
    }
    return body;
  };

  // An edit of the schedule as it is, dated `asOf`: nextOn moves to the
  // first occurrence from then, as a reschedule on the device moved it.
  const rescheduled = (recurring: Replayed, asOf: string) => {
    const from =
      recurring.nextOn === null || asOf > recurring.nextOn
        ? asOf
        : recurring.nextOn;
    recurring.nextOn = occurrenceOnOrAfter(recurring.row, from);
    return { ...scheduleOf(recurring.row), asOf };
  };

  const reach = (recurring: Replayed, on: string) => {
    if (recurring.nextOn !== on)
      stream.push(
        step('updateRecurring', recurring.row.id, rescheduled(recurring, on)),
      );
  };
  const handled = (recurring: Replayed, on: string) => {
    recurring.nextOn = occurrenceOnOrAfter(recurring.row, nextDay(on));
  };

  for (const event of events) {
    if (event.kind === 'movement') {
      const { row } = event;
      followBucket(row.from);
      followBucket(row.to);
      const original = row.reversalOf ? byId.get(row.reversalOf) : undefined;
      const goal = completedBy.get(row.id);
      if (original) {
        const target: string | Occurrence =
          original.recurringId && original.occurrenceOn
            ? {
                recurringId: original.recurringId,
                occurrenceOn: original.occurrenceOn,
              }
            : original.id;
        stream.push(
          step('reverseTransaction', target, { occurredAt: row.occurredAt }),
        );
      } else if (row.recurringId && row.occurrenceOn) {
        const recurring = recurrings.get(row.recurringId)!;
        const body = reshape(recurring, {
          name: row.description ?? recurring.name,
          category: row.category,
          from: row.from,
          to: row.to,
        });
        if (Object.keys(body).length)
          stream.push(step('updateRecurring', row.recurringId, body));
        reach(recurring, row.occurrenceOn);
        stream.push(
          step('confirmOccurrence', row.recurringId, {
            occurrenceOn: row.occurrenceOn,
            occurredAt: row.occurredAt,
            transactionAmount: euros(row.amount),
          }),
        );
        handled(recurring, row.occurrenceOn);
      } else if (goal) {
        // The description always goes: left out, it would be the bucket's
        // name as it is now, not as it was.
        stream.push(
          step('completeGoal', goal.id, {
            completedOn: goal.completedOn,
            expense: {
              id: row.id,
              amount: euros(row.amount),
              category: row.category,
              description: row.description,
            },
          }),
        );
      } else {
        stream.push(
          step('createTransaction', {
            id: row.id,
            ...sideBody('from', row.from),
            ...sideBody('to', row.to),
            transactionAmount: euros(row.amount),
            category: row.category,
            occurredAt: row.occurredAt,
            description: row.description,
          }),
        );
      }
      post(row);
    } else if (event.kind === 'skip') {
      const recurring = recurrings.get(event.row.recurringId)!;
      reach(recurring, event.row.on);
      stream.push(
        step('skipOccurrence', recurring.row.id, {
          occurrenceOn: event.row.on,
        }),
      );
      handled(recurring, event.row.on);
    } else if (event.kind === 'correction') {
      const bucket = buckets.get(event.row.bucketId!)!;
      bucket.balance += event.row.delta;
      stream.push(
        step('updateBucket', event.row.bucketId, {
          currentAmount: euros(bucket.balance),
        }),
      );
      if (bucket.balance === 0) bucket.emptyAt = stream.length;
    } else {
      const { row } = event;
      stream.push(
        step('createValuation', row.accountId, {
          id: row.id,
          value: euros(row.value),
          valuedAt: row.valuedAt,
          lines: row.lines.map(({ assetId, value }) => ({
            assetId,
            value: euros(value),
          })),
        }),
      );
    }
  }

  // Each bucket ends in the account it is in now.
  for (const bucket of data.buckets)
    followBucket({ accountId: bucket.accountId, bucketId: bucket.id });

  const unbalanced = [
    ...data.accounts
      .filter((row) => accountBalance.get(row.id) !== row.balance)
      .map((row) => row.name),
    ...data.buckets
      .filter((row) => buckets.get(row.id)!.balance !== row.balance)
      .map((row) => row.name),
  ];
  if (unbalanced.length) throw new MoveRefused('unbalanced', unbalanced);

  for (const recurring of recurrings.values()) {
    const { row } = recurring;
    if (row.deleted) {
      last.push(step('deleteRecurring', row.id));
      continue;
    }
    const body = reshape(recurring, row);
    if (recurring.nextOn !== row.nextOn)
      Object.assign(
        body,
        rescheduled(
          recurring,
          row.nextOn !== null && row.nextOn <= today ? row.nextOn : today,
        ),
      );
    if (Object.keys(body).length)
      tail.push(step('updateRecurring', row.id, body));
    if (row.mode === 'AUTO')
      last.push(step('updateRecurring', row.id, { mode: 'AUTO' }));
  }
  for (const goal of goals)
    if (goal.completedOn !== null && goal.spentTransactionId === null)
      tail.push(
        step('completeGoal', goal.id, { completedOn: goal.completedOn }),
      );
  for (const photo of photos)
    if (!lost.has(photo.id))
      tail.push(step('createGoalPhoto', photo.goalId, { id: photo.id }));
  for (const bucket of data.buckets)
    if (bucket.archived) tail.push(step('archiveBucket', bucket.id));

  const steps = [
    ...head,
    ...stream.flatMap((item, index) => [...(before.get(index) ?? []), item]),
    ...(before.get(stream.length) ?? []),
    ...tail,
    ...last,
  ];
  const dates = data.transactions.map((row) => row.occurredAt).sort();
  return {
    steps,
    preview: {
      accounts: data.accounts.length,
      buckets: data.buckets.length,
      goals: goals.length,
      completed: goals.filter((row) => row.completedOn !== null).length,
      photos: photos.filter((row) => !lost.has(row.id)).length,
      photosMissing: photos.filter((row) => lost.has(row.id)).length,
      recurrings: data.recurrings.filter((row) => !row.deleted).length,
      movements: data.transactions.length,
      assets: data.assets.length,
      valuations: data.valuations.length,
      from: dates[0] ?? null,
      to: dates.at(-1) ?? null,
    },
  };
}

/*
 * Comparing two databases' data, as the screens would show it. Ids are the
 * device's throughout, except for what a confirm or a reversal recorded,
 * which only the server names: those are known by their occurrence or by
 * what they reversed. A deleted recurring is gone from the movements it
 * recorded, as on the server. The photos in `lost` are left out of both.
 */
function canonical(
  data: Data,
  lost: ReadonlySet<string>,
): Record<string, string[]> {
  const live = new Set(
    data.recurrings.filter((row) => !row.deleted).map((row) => row.id),
  );
  const goals = data.goals.filter((row) => !row.deleted);
  const goalIds = new Set(goals.map((row) => row.id));
  const byId = new Map(data.transactions.map((row) => [row.id, row]));
  const keyOf = (row: Data['transactions'][number]): string => {
    const original = row.reversalOf ? byId.get(row.reversalOf) : undefined;
    if (original) return `reversal of ${keyOf(original)}`;
    if (row.occurrenceOn !== null) {
      const recurring =
        row.recurringId && live.has(row.recurringId) ? row.recurringId : '-';
      return `occurrence ${recurring} ${row.occurrenceOn}`;
    }
    return row.id;
  };
  const all = <T>(rows: T[], shape: (row: T) => unknown) =>
    rows.map((row) => JSON.stringify(shape(row))).sort();
  return {
    accounts: all(data.accounts, ({ id, name, type, balance }) => ({
      id,
      name,
      type,
      balance,
    })),
    buckets: all(
      data.buckets,
      ({ id, accountId, name, balance, archived }) => ({
        id,
        accountId,
        name,
        balance,
        archived,
      }),
    ),
    goals: all(goals, ({ createdAt: _, deleted: __, ...row }) => row),
    photos: all(
      data.photos.filter((row) => goalIds.has(row.goalId) && !lost.has(row.id)),
      ({ id, goalId }) => ({ id, goalId }),
    ),
    recurrings: all(
      data.recurrings.filter((row) => !row.deleted),
      ({ createdAt: _, deleted: __, ...row }) => row,
    ),
    skips: all(
      data.skips.filter((row) => live.has(row.recurringId) && !row.deleted),
      ({ recurringId, on }) => ({ recurringId, on }),
    ),
    movements: all(data.transactions, (row) => {
      const original = row.reversalOf ? byId.get(row.reversalOf) : undefined;
      return {
        key: keyOf(row),
        from: row.from,
        to: row.to,
        amount: row.amount,
        type: row.type,
        // A reversal counts under its original's category. Its own is what
        // that was when it was made: here, or as the move replays it.
        category: original ? null : row.category,
        occurredAt: row.occurredAt,
        description:
          original && row.description === `Reversal of ${original.id}`
            ? `Reversal of ${keyOf(original)}`
            : row.description,
      };
    }),
    assets: all(data.assets, ({ id, name, assetClass }) => ({
      id,
      name,
      assetClass,
    })),
    valuations: all(
      data.valuations,
      ({ id, accountId, value, invested, valuedAt, lines }) => ({
        id,
        accountId,
        value,
        invested,
        valuedAt,
        lines,
      }),
    ),
  };
}

// What `actual` lacks of `expected` and holds beyond it, one line each.
export function differences(
  expected: Data,
  actual: Data,
  lost: ReadonlySet<string> = new Set(),
): string[] {
  const want = canonical(expected, lost);
  const have = canonical(actual, lost);
  const found: string[] = [];
  for (const table of Object.keys(want)) {
    const left = [...have[table]];
    for (const item of want[table]) {
      const index = left.indexOf(item);
      if (index === -1) found.push(`${table}: missing ${item}`);
      else left.splice(index, 1);
    }
    for (const item of left) found.push(`${table}: extra ${item}`);
  }
  return found;
}

const isEmpty = (data: Data) =>
  data.accounts.length +
    data.buckets.length +
    data.goals.filter((row) => !row.deleted).length +
    data.recurrings.length +
    data.transactions.length +
    data.assets.length +
    data.valuations.length ===
  0;

// A reversal of a recorded occurrence finds the server's id for it in the
// copy, which a sync has brought up to date.
const isLazy = (step: Step) =>
  step.call === 'reverseTransaction' && typeof step.args[0] !== 'string';
function toChange(step: Step): Change {
  if (!isLazy(step)) return step;
  const [occurrence, body] = step.args as [Occurrence, unknown];
  return {
    call: step.call,
    args: async (copy) => {
      const [row] = await copy.query<{ id: string }>(
        'SELECT id FROM transactions WHERE recurring_id = ? AND occurrence_on = ? AND reversal_of IS NULL',
        [occurrence.recurringId, occurrence.occurrenceOn],
      );
      return [row?.id ?? '', body];
    },
  };
}

// Where photo bytes are kept: this device's files and the server copy's.
export type MoveFiles = { device: PhotoFiles; server: PhotoFiles };

// The photo a step creates, if it creates one.
const photoOf = ({ call, args }: Step) =>
  call === 'createGoalPhoto' ? (args[1] as { id: string }).id : undefined;

// The photos of the device and of the plan, which may name one deleted since,
// whose bytes are in neither place. One is read at a time, so only one is in
// memory. With `copy`, those the server's files lack are put there from the
// device's. A move that stops before their changes are queued can lose the
// copies, since nothing names them when the files are next opened, so a
// resumed move copies again.
async function lostPhotos(
  data: Data,
  steps: Step[],
  files: MoveFiles,
  copy = false,
): Promise<Set<string>> {
  const ids = new Set(data.photos.map((row) => row.id));
  for (const step of steps) {
    const id = photoOf(step);
    if (id !== undefined) ids.add(id);
  }
  const lost = new Set<string>();
  for (const id of ids) {
    if ((await files.server.get(id)) !== null) continue;
    const data = await files.device.get(id);
    if (data === null) lost.add(id);
    else if (copy) await files.server.put(id, data);
  }
  return lost;
}

// The steps that can be taken: a lost photo's is passed over.
const takeable = (steps: Step[], lost: ReadonlySet<string>) =>
  steps.filter((step) => !lost.has(photoOf(step) ?? ''));

// A move's plan and how many of its steps are queued, kept in the server
// database beside the outbox, so a move that stops can go on where it was.
const PLAN = `${OUTBOX_META}move-plan`;
const DONE = `${OUTBOX_META}move-done`;

async function progress(
  copy: Db,
): Promise<{ steps: Step[]; done: number } | null> {
  const rows = await copy.query<{ key: string; value: string }>(
    'SELECT key, value FROM meta WHERE key IN (?, ?)',
    [PLAN, DONE],
  );
  const value = (key: string) => rows.find((row) => row.key === key)?.value;
  const plan = value(PLAN);
  if (plan === undefined) return null;
  return { steps: JSON.parse(plan) as Step[], done: Number(value(DONE) ?? 0) };
}

const keep = (tx: Db, key: string, value: string) =>
  tx.run('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', [
    key,
    value,
  ]);

export type Prepared = {
  preview: Preview;
  steps: Step[];
  // Steps queued by an earlier try; 0 for a move not started.
  done: number;
};

const describe = (step: Step) =>
  `${step.call} ${JSON.stringify(step.args).slice(0, 200)}`;

// Pulls what the server holds for `userId`, refuses an account that holds
// anything this move did not put there, and plans the move: a move started
// before goes on from where it stopped. Then rehearses what is left on the
// server's copy and refuses unless the result is the device's data.
export async function prepareMove(
  device: Db,
  server: ServerStore,
  userId: string,
  today: string,
  files: MoveFiles,
): Promise<Prepared> {
  await server.pull(userId);
  const data = await readData(device);
  const saved = await server.rehearse([], progress);
  if (!saved && !isEmpty(await server.rehearse([], readData)))
    throw new MoveRefused('notEmpty');
  const lost = await lostPhotos(data, saved?.steps ?? [], files);
  const plan = planMove(data, today, lost);
  const steps = saved?.steps ?? plan.steps;
  const done = saved?.done ?? 0;
  const left = takeable(steps.slice(done), lost);
  let found: string[];
  try {
    found = await server.rehearse(left.map(toChange), async (copy) =>
      differences(data, await readData(copy), lost),
    );
  } catch (error) {
    if (!(error instanceof ChangeRefused)) throw error;
    throw new MoveRefused('differs', [
      `${describe(left[error.index])}: ${error.message}`,
    ]);
  }
  // With every step queued, what differs is for runMove to report once it
  // has sent them: refusing here would leave no way to take the server.
  if (found.length && left.length) throw new MoveRefused('differs', found);
  return { preview: plan.preview, steps, done };
}

export type Progress = {
  // Copying into the server's copy and outbox, then sending.
  phase: 'copying' | 'sending';
  done: number;
  total: number;
};

// Batches of this many steps are queued in one transaction each.
const BATCH = 250;

// Sends what the outbox holds until nothing waits. Stops on no answer and
// on a refusal beyond the `before` refused already, which the server's
// account then lacks.
async function sendAll(server: ServerStore, before: number) {
  const result = await server.sync();
  if (result.offline) throw new MoveInterrupted();
  if (result.refused > before) {
    const reasons = await server.rehearse([], refused);
    throw new MoveRefused(
      'refused',
      reasons.slice(before).map((entry) => `${entry.call}: ${entry.reason}`),
    );
  }
  if (result.waiting > 0) await sendAll(server, before);
}

// Copies the photos' bytes to the server's files, queues the steps not yet
// queued, a batch per transaction with the count done, then sends them all.
// Resolves with what still differs between the server's data, pulled afresh,
// and the device's: nothing, when it went well, and then the plan is
// forgotten.
export async function runMove(
  device: Db,
  server: ServerStore,
  prepared: Prepared,
  files: MoveFiles,
  onProgress: (progress: Progress) => void = () => {},
  batch = BATCH,
): Promise<string[]> {
  const { steps } = prepared;
  const total = steps.length;
  let done = prepared.done;
  const before = (await server.outbox()).refused;
  onProgress({ phase: 'copying', done, total });
  const lost = await lostPhotos(await readData(device), steps, files, true);
  while (done < total) {
    // A step that needs the server's id goes after a sync, at a batch's head.
    let end = Math.min(done + batch, total);
    const lazy = steps.slice(done + 1, end).findIndex(isLazy);
    if (lazy !== -1) end = done + 1 + lazy;
    if (isLazy(steps[done])) await sendAll(server, before);
    const start = done;
    await server.writeAll(
      takeable(steps.slice(start, end), lost).map(toChange),
      async (tx) => {
        if (start === 0) await keep(tx, PLAN, JSON.stringify(steps));
        await keep(tx, DONE, String(end));
      },
    );
    done = end;
    onProgress({ phase: 'copying', done, total });
  }

  // What waits is this move's, but for any change made before it.
  const sent = async () => Math.max(0, total - (await server.outbox()).waiting);
  onProgress({ phase: 'sending', done: await sent(), total });
  let sending = true;
  const timer = setInterval(() => {
    void sent().then((done) => {
      // A count read as the sending ended must not follow its end.
      if (sending) onProgress({ phase: 'sending', done, total });
    });
  }, 300);
  try {
    await sendAll(server, before);
  } finally {
    sending = false;
    clearInterval(timer);
  }
  onProgress({ phase: 'sending', done: total, total });

  const found = await server.rehearse([], async (copy) =>
    differences(await readData(device), await readData(copy), lost),
  );
  if (!found.length) await finishMove(server);
  return found;
}

// Forgets the move's plan: the server's account is the person's now, so a
// later move into it is refused as not empty instead of resumed.
export const finishMove = (server: ServerStore) =>
  server.writeAll([], (tx) =>
    tx.run('DELETE FROM meta WHERE key IN (?, ?)', [PLAN, DONE]),
  );
