import { t } from '@/lib/i18n';
import { insert, TABLES, type Row, type Table } from '@/lib/local/backup';
import type { Db, SqlValue } from '@/lib/local/db';
import { linesText } from '@/lib/local/lines';
import { parseCents, type Cents } from '@/lib/local/money';
import { uuidv7 } from '@/lib/local/schema';
import type {
  AccountType,
  AssetClass,
  Category,
  MovementType,
  RecurringFrequency,
  RecurringMode,
} from '@/lib/types';

/*
 * Server mode keeps a copy of the server's data in its own database, and the
 * screens read the copy. A pull replaces the whole copy with the answer to
 * GET /v1/snapshot, in one transaction.
 *
 * The server sets balances directly and keeps no adjustment history, while
 * the device's invariant is: cached balance = its balance_adjustments plus
 * its movements. So each account and bucket gets one adjustment for the part
 * of its balance the movements do not explain.
 *
 * Accounts, buckets, goals, recurrings, assets and valuations keep the
 * server's version, so an edit made on the copy can say which version it is
 * based on.
 *
 * meta keeps whose data the copy holds (the server's user id) and when it
 * was pulled: a copy is shown only to the user it was pulled for.
 */

// GET /v1/snapshot as it arrives (wealth-service's SnapshotResponse).
// Amounts are decimal text ("1100.00"), dates yyyy-mm-dd, createdAt an
// ISO instant.
export type Snapshot = {
  accounts: {
    id: string;
    version: number;
    name: string;
    type: AccountType;
    currentAmount: string;
  }[];
  buckets: {
    id: string;
    version: number;
    accountId: string;
    name: string;
    currentAmount: string;
    archived: boolean;
  }[];
  goals: {
    id: string;
    version: number;
    bucketId: string;
    goalAmount: string;
    goalObjective: string | null;
    // Absent from servers that cannot complete a goal, as goalPhotos is.
    completedOn?: string | null;
    spentTransactionId?: string | null;
  }[];
  // Never the bytes, which are asked for one photo at a time.
  goalPhotos?: { id: string; goalId: string; createdAt: string }[];
  transactions: (Sides & {
    id: string;
    transactionAmount: string;
    type: MovementType;
    category: Category;
    occurredAt: string;
    description: string | null;
    reversalOf: string | null;
    recurringId: string | null;
    occurrenceOn: string | null;
    deviceId: string | null;
    createdAt: string;
  })[];
  // Absent from servers that know nothing of assets, as a valuation's
  // version and lines are.
  assets?: {
    id: string;
    version: number;
    name: string;
    assetClass: AssetClass;
  }[];
  valuations: {
    id: string;
    version?: number;
    accountId: string;
    value: string;
    investedMoney: string | null;
    valuedAt: string;
    lines?: { assetId: string; value: string }[];
  }[];
  recurring: (Sides & {
    id: string;
    version: number;
    name: string;
    transactionAmount: string;
    type: MovementType;
    category: Category;
    frequency: RecurringFrequency;
    day: number;
    startsOn: string;
    endsOn: string | null;
    mode: RecurringMode;
    nextOn: string | null;
    // Why the AUTO job could not record the occurrence at nextOn (S5).
    // Absent from servers that do not send it.
    pendingReason?: string | null;
  })[];
  skips: { recurringId: string; occurrenceOn: string }[];
};
type Sides = {
  fromAccountId: string | null;
  fromBucketId: string | null;
  toAccountId: string | null;
  toBucketId: string | null;
};

// Whose data the copy holds and when it was pulled; null before any pull.
export type CopyState = { userId: string; syncedAt: string } | null;

const USER = 'copy_user_id';
const SYNCED = 'copy_synced_at';

class Damaged extends Error {
  constructor(where: string) {
    super(`${t().errors.badSnapshot} (${where})`);
  }
}

type Item = Record<string, unknown>;
const isItem = (value: unknown): value is Item =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function items(from: Item, key: keyof Snapshot | 'lines'): Item[] {
  const value = from[key];
  if (!Array.isArray(value) || !value.every(isItem)) throw new Damaged(key);
  return value;
}
const itemsIfAny = (from: Item, key: 'goalPhotos' | 'assets' | 'lines') =>
  from[key] == null ? [] : items(from, key);

// Field readers: each returns the column's value or throws. Enumerations are
// left to the schema's CHECK constraints.
const text = (item: Item, key: string): string => {
  const value = item[key];
  if (typeof value !== 'string') throw new Damaged(key);
  return value;
};
const textOrNull = (item: Item, key: string): string | null =>
  item[key] == null ? null : text(item, key);
const cents = (item: Item, key: string): Cents => {
  const value = parseCents(item[key]);
  if (value === null) throw new Damaged(key);
  return value;
};
const whole = (item: Item, key: string): number => {
  const value = item[key];
  if (!Number.isSafeInteger(value)) throw new Damaged(key);
  return value as number;
};
const flag = (item: Item, key: string): 0 | 1 => {
  const value = item[key];
  if (typeof value !== 'boolean') throw new Damaged(key);
  return value ? 1 : 0;
};
// Ordered as text: Java prints an instant with 0, 3, 6 or 9 decimals, so
// they are padded to nine ("…:05Z" would otherwise sort after "…:05.1Z").
const instant = (item: Item, key: string): string => {
  const match = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?Z$/.exec(
    text(item, key),
  );
  if (!match) throw new Damaged(key);
  return `${match[1]}.${(match[2] ?? '').padEnd(9, '0')}Z`;
};

const sides = (item: Item) => ({
  provider_account_id: textOrNull(item, 'fromAccountId'),
  source_bucket_id: textOrNull(item, 'fromBucketId'),
  destination_account_id: textOrNull(item, 'toAccountId'),
  destination_bucket_id: textOrNull(item, 'toBucketId'),
});

const currentAmount = (
  accounts: { id: string; current_amount: Cents }[],
  id: string,
): Cents => {
  const account = accounts.find((row) => row.id === id);
  if (!account) throw new Damaged('accountId');
  return account.current_amount;
};

// The snapshot as rows of this database's tables, money in cents. Throws on
// anything that is not a snapshot; changes nothing.
export function copyRows(value: unknown, at: string): Record<Table, Row[]> {
  if (!isItem(value)) throw new Damaged('snapshot');
  const stamps = { created_at: at, updated_at: at, deleted_at: null };
  const accounts = items(value, 'accounts').map((item) => ({
    id: text(item, 'id'),
    name: text(item, 'name'),
    type: text(item, 'type'),
    current_amount: cents(item, 'currentAmount'),
    version: whole(item, 'version'),
    ...stamps,
  }));
  const buckets = items(value, 'buckets').map((item) => ({
    id: text(item, 'id'),
    account_id: text(item, 'accountId'),
    name: text(item, 'name'),
    current_amount: cents(item, 'currentAmount'),
    archived: flag(item, 'archived'),
    version: whole(item, 'version'),
    ...stamps,
  }));
  const recurringIds = new Set(
    items(value, 'recurring').map((item) => text(item, 'id')),
  );
  // A deleted recurring's link, which a server without the database's
  // foreign keys keeps: the movements it recorded stay, unlinked, as the
  // migrations' ON DELETE SET NULL leaves them, and its skips go.
  const linked = (item: Item) => {
    const id = textOrNull(item, 'recurringId');
    return id !== null && recurringIds.has(id) ? id : null;
  };
  const transactions = items(value, 'transactions').map((item) => {
    const createdAt = instant(item, 'createdAt');
    return {
      id: text(item, 'id'),
      ...sides(item),
      transaction_amount: cents(item, 'transactionAmount'),
      type: text(item, 'type'),
      category: text(item, 'category'),
      occurred_at: text(item, 'occurredAt'),
      description: textOrNull(item, 'description'),
      reversal_of: textOrNull(item, 'reversalOf'),
      recurring_id: linked(item),
      occurrence_on: textOrNull(item, 'occurrenceOn'),
      device_id: textOrNull(item, 'deviceId'),
      created_at: createdAt,
      updated_at: createdAt,
      deleted_at: null,
    };
  });
  return {
    accounts,
    buckets,
    goals: items(value, 'goals').map((item) => ({
      id: text(item, 'id'),
      bucket_id: text(item, 'bucketId'),
      goal_amount: cents(item, 'goalAmount'),
      goal_objective: textOrNull(item, 'goalObjective'),
      completed_on: textOrNull(item, 'completedOn'),
      spent_transaction_id: textOrNull(item, 'spentTransactionId'),
      version: whole(item, 'version'),
      ...stamps,
    })),
    goal_photos: itemsIfAny(value, 'goalPhotos').map((item) => {
      const createdAt = instant(item, 'createdAt');
      return {
        id: text(item, 'id'),
        goal_id: text(item, 'goalId'),
        created_at: createdAt,
        updated_at: createdAt,
        deleted_at: null,
      };
    }),
    recurring: items(value, 'recurring').map((item) => ({
      id: text(item, 'id'),
      name: text(item, 'name'),
      ...sides(item),
      transaction_amount: cents(item, 'transactionAmount'),
      category: text(item, 'category'),
      frequency: text(item, 'frequency'),
      day: whole(item, 'day'),
      starts_on: text(item, 'startsOn'),
      ends_on: textOrNull(item, 'endsOn'),
      mode: text(item, 'mode'),
      next_on: textOrNull(item, 'nextOn'),
      pending_reason: textOrNull(item, 'pendingReason'),
      version: whole(item, 'version'),
      ...stamps,
    })),
    // The server's skips have no id of their own here.
    recurring_skips: items(value, 'skips')
      .filter((item) => recurringIds.has(text(item, 'recurringId')))
      .map((item) => ({
        id: uuidv7(),
        recurring_id: text(item, 'recurringId'),
        occurrence_on: text(item, 'occurrenceOn'),
        ...stamps,
      })),
    // A reversal references the movement it reverses, which a reversal never
    // is, so the movements it points at go in first.
    transactions: [
      ...transactions.filter((row) => row.reversal_of === null),
      ...transactions.filter((row) => row.reversal_of !== null),
    ],
    assets: itemsIfAny(value, 'assets').map((item) => ({
      id: text(item, 'id'),
      name: text(item, 'name'),
      asset_class: text(item, 'assetClass'),
      version: whole(item, 'version'),
      ...stamps,
    })),
    account_valuations: items(value, 'valuations').map((item) => {
      const accountId = text(item, 'accountId');
      return {
        id: text(item, 'id'),
        account_id: accountId,
        value: cents(item, 'value'),
        // The server stores no invested amount for a valuation made without
        // one, and its dashboard then counts the account's current amount as
        // invested. The copy is rebuilt on every pull, so taking that amount
        // now shows what the server's dashboard shows.
        invested_money:
          item.investedMoney == null
            ? currentAmount(accounts, accountId)
            : cents(item, 'investedMoney'),
        valued_at: text(item, 'valuedAt'),
        version: item.version == null ? null : whole(item, 'version'),
        lines: linesText(
          itemsIfAny(item, 'lines').map((line) => ({
            assetId: text(line, 'assetId'),
            value: cents(line, 'value'),
          })),
        ),
        ...stamps,
      };
    }),
    balance_adjustments: unexplained(accounts, buckets, transactions, at),
  };
}

// One adjustment per account and bucket: its balance minus what its
// movements add up to.
function unexplained(
  accounts: { id: string; current_amount: Cents }[],
  buckets: { id: string; current_amount: Cents }[],
  transactions: {
    provider_account_id: string | null;
    source_bucket_id: string | null;
    destination_account_id: string | null;
    destination_bucket_id: string | null;
    transaction_amount: Cents;
  }[],
  at: string,
): Row[] {
  const moved = new Map<string, number>();
  const add = (id: string | null, sign: 1 | -1, amount: number) => {
    if (id !== null) moved.set(id, (moved.get(id) ?? 0) + sign * amount);
  };
  for (const row of transactions) {
    add(row.provider_account_id, -1, row.transaction_amount);
    add(row.source_bucket_id, -1, row.transaction_amount);
    add(row.destination_account_id, 1, row.transaction_amount);
    add(row.destination_bucket_id, 1, row.transaction_amount);
  }
  const adjustment = (
    account: string | null,
    bucket: string | null,
    balance: Cents,
  ): Row => ({
    id: uuidv7(),
    account_id: account,
    bucket_id: bucket,
    amount: balance - (moved.get((account ?? bucket)!) ?? 0),
    previous_amount: 0,
    created_at: at,
    updated_at: at,
    deleted_at: null,
  });
  return [
    ...accounts.map((row) => adjustment(row.id, null, row.current_amount)),
    ...buckets.map((row) => adjustment(null, row.id, row.current_amount)),
  ];
}

async function setMeta(tx: Db, key: string, value: SqlValue) {
  if (value === null) await tx.run('DELETE FROM meta WHERE key = ?', [key]);
  else
    await tx.run('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', [
      key,
      value,
    ]);
}

async function replace(
  tx: Db,
  rows: Record<Table, Row[]> | null,
  state: CopyState,
) {
  for (const table of [...TABLES].reverse())
    await tx.run(`DELETE FROM ${table}`);
  if (rows) for (const table of TABLES) await insert(tx, table, rows[table]);
  await setMeta(tx, USER, state?.userId ?? null);
  await setMeta(tx, SYNCED, state?.syncedAt ?? null);
}

// Replaces the copy with the snapshot, pulled for `userId` at `at`, in one
// transaction: on any failure the old copy stays as it was.
export async function importSnapshot(
  db: Db,
  snapshot: unknown,
  userId: string,
  at: string,
): Promise<void> {
  const rows = copyRows(snapshot, at);
  await db.transaction((tx) => replace(tx, rows, { userId, syncedAt: at }));
}

// Empties the copy, as when its user signs out.
export const clearCopy = (db: Db) =>
  db.transaction((tx) => replace(tx, null, null));

export async function copyState(db: Db): Promise<CopyState> {
  const [state] = await db.query<{
    userId: string | null;
    syncedAt: string | null;
  }>(
    `SELECT (SELECT value FROM meta WHERE key = '${USER}') AS userId,
       (SELECT value FROM meta WHERE key = '${SYNCED}') AS syncedAt`,
  );
  return state.userId && state.syncedAt
    ? { userId: state.userId, syncedAt: state.syncedAt }
    : null;
}
