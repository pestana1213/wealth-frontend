/*
 * The local database mirrors wealth-service's tables, shaped so a later sync
 * can exchange history with a server:
 *
 * - Ids are UUIDv7s made on the device (uuidv7 below), so rows made on two
 *   devices never collide and still sort by creation.
 * - Every row has created_at, updated_at and deleted_at (ISO 8601, UTC).
 *   Nothing is deleted outright: goals, their photos and recurrings, which the
 *   server deletes, get a deleted_at, so a sync can pass the deletion on.
 * - Money is integer cents. The service keeps NUMERIC(19,2), so cents are
 *   exact, and JavaScript numbers hold whole cents exactly far past any
 *   personal balance.
 * - Balances can be rebuilt from history. The service sets a balance directly
 *   when an account or bucket is opened and when a bucket's amount is edited.
 *   Each of those is also a balance_adjustments row, so a cached
 *   current_amount always equals the sum of (amount - previous_amount) over
 *   its adjustments plus its transactions.
 * - One person per device and one writer at a time, so the service's users
 *   table and user_id columns have no counterpart here. Its version columns
 *   arrive in SCHEMA_V2, for a server copy.
 */

// The data format's version: what a backup file says it is, and what meta
// keeps beside the device id. A migration that raises it writes meta too.
export const FORMAT_VERSION = 3;

const timestamps =
  'created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT';
const FIRST_CATEGORIES = "'HOUSE', 'EMERGENCY', 'CAR', 'INVESTMENT', 'OTHER'";
const sides = `
  provider_account_id TEXT REFERENCES accounts(id),
  destination_account_id TEXT REFERENCES accounts(id),
  source_bucket_id TEXT REFERENCES buckets(id),
  destination_bucket_id TEXT REFERENCES buckets(id),
  transaction_amount INTEGER NOT NULL CHECK (transaction_amount > 0)`;
const meaningfulTransfer = `
  provider_account_id IS NULL OR destination_account_id IS NULL
  OR provider_account_id <> destination_account_id
  OR source_bucket_id IS NOT destination_bucket_id`;

// The two tables with a category. SQLite cannot change a CHECK, so a new
// category makes them again (SCHEMA_V6). `later`: the columns migrations
// have added since version 1.
const recurringTable = (categories: string, later = '') =>
  `CREATE TABLE recurring (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    ${sides},
    category TEXT NOT NULL CHECK (category IN (${categories})),
    frequency TEXT NOT NULL CHECK (frequency IN ('WEEKLY', 'MONTHLY', 'YEARLY')),
    day INTEGER NOT NULL,
    starts_on TEXT NOT NULL,
    ends_on TEXT,
    mode TEXT NOT NULL CHECK (mode IN ('CONFIRM', 'AUTO')),
    next_on TEXT,
    ${timestamps},${later}
    CHECK (
      (frequency = 'WEEKLY' AND day BETWEEN 1 AND 7)
      OR (frequency IN ('MONTHLY', 'YEARLY') AND day BETWEEN 1 AND 31)
    ),
    CHECK (ends_on IS NULL OR ends_on >= starts_on),
    CHECK (
      (provider_account_id IS NOT NULL OR destination_account_id IS NOT NULL)
      AND (source_bucket_id IS NULL OR provider_account_id IS NOT NULL)
      AND (destination_bucket_id IS NULL OR destination_account_id IS NOT NULL)
    ),
    CHECK (${meaningfulTransfer})
  )`;
const RECURRING_INDEX =
  'CREATE INDEX recurring_next_on_idx ON recurring(next_on) WHERE next_on IS NOT NULL';
const transactionsTable = (categories: string, later = '') =>
  `CREATE TABLE transactions (
    id TEXT PRIMARY KEY,
    ${sides},
    type TEXT NOT NULL CHECK (type IN ('INCOME', 'EXPENSE', 'TRANSFER')),
    category TEXT NOT NULL CHECK (category IN (${categories})),
    occurred_at TEXT NOT NULL,
    description TEXT,
    reversal_of TEXT UNIQUE REFERENCES transactions(id),
    recurring_id TEXT REFERENCES recurring(id),
    occurrence_on TEXT,
    ${timestamps},${later}
    CHECK (
      (type = 'INCOME' AND provider_account_id IS NULL
        AND destination_account_id IS NOT NULL AND source_bucket_id IS NULL)
      OR (type = 'EXPENSE' AND provider_account_id IS NOT NULL
        AND destination_account_id IS NULL AND destination_bucket_id IS NULL)
      OR (type = 'TRANSFER' AND provider_account_id IS NOT NULL
        AND destination_account_id IS NOT NULL)
    ),
    CHECK (${meaningfulTransfer}),
    UNIQUE (recurring_id, occurrence_on),
    CHECK (recurring_id IS NULL OR occurrence_on IS NOT NULL)
  )`;
const TRANSACTIONS_INDEX =
  'CREATE INDEX transactions_date_idx ON transactions(occurred_at)';

export const SCHEMA_V1: readonly string[] = [
  `CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE accounts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('SAVINGS', 'INVESTMENT')),
    current_amount INTEGER NOT NULL,
    ${timestamps}
  )`,
  `CREATE TABLE buckets (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id),
    name TEXT NOT NULL,
    current_amount INTEGER NOT NULL CHECK (current_amount >= 0),
    archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
    ${timestamps}
  )`,
  `CREATE INDEX buckets_account_idx ON buckets(account_id)`,
  `CREATE TABLE goals (
    id TEXT PRIMARY KEY,
    bucket_id TEXT NOT NULL REFERENCES buckets(id),
    goal_amount INTEGER NOT NULL CHECK (goal_amount > 0),
    goal_objective TEXT,
    ${timestamps}
  )`,
  `CREATE INDEX goals_bucket_idx ON goals(bucket_id)`,
  recurringTable(FIRST_CATEGORIES),
  RECURRING_INDEX,
  `CREATE TABLE recurring_skips (
    id TEXT PRIMARY KEY,
    recurring_id TEXT NOT NULL REFERENCES recurring(id),
    occurrence_on TEXT NOT NULL,
    ${timestamps},
    UNIQUE (recurring_id, occurrence_on)
  )`,
  transactionsTable(FIRST_CATEGORIES),
  TRANSACTIONS_INDEX,
  `CREATE TABLE account_valuations (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id),
    value INTEGER NOT NULL CHECK (value >= 0),
    invested_money INTEGER NOT NULL,
    valued_at TEXT NOT NULL,
    ${timestamps},
    UNIQUE (account_id, valued_at)
  )`,
  `CREATE TABLE balance_adjustments (
    id TEXT PRIMARY KEY,
    account_id TEXT REFERENCES accounts(id),
    bucket_id TEXT REFERENCES buckets(id),
    amount INTEGER NOT NULL,
    previous_amount INTEGER NOT NULL,
    ${timestamps},
    CHECK ((account_id IS NULL) <> (bucket_id IS NULL))
  )`,
];

// Offline sync, plan 3 F2. `version` mirrors the server's optimistic-locking
// version: set by a snapshot, raised by every local change the server would
// raise it for, null in local mode. The outbox holds the changes made in
// server mode that the server has not accepted yet, oldest first.
export const SCHEMA_V2: readonly string[] = [
  `ALTER TABLE accounts ADD COLUMN version INTEGER`,
  `ALTER TABLE buckets ADD COLUMN version INTEGER`,
  `ALTER TABLE goals ADD COLUMN version INTEGER`,
  `ALTER TABLE recurring ADD COLUMN version INTEGER`,
  `CREATE TABLE outbox (
    id TEXT PRIMARY KEY,
    call TEXT NOT NULL,
    args TEXT NOT NULL,
    queued_at TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'refused')),
    status INTEGER,
    reason TEXT,
    current TEXT
  )`,
];

// Plan 3 F3. Why the server's AUTO job could not record a recurring's
// occurrence at next_on (S5's pending_reason), so the copy can list it as
// due with its reason. Null in local mode, which records AUTO itself.
export const SCHEMA_V4: readonly string[] = [
  `ALTER TABLE recurring ADD COLUMN pending_reason TEXT`,
];

// Spent goals. spent_transaction_id has no foreign key: goals are inserted
// before transactions. A photo's row holds no bytes, which are in files
// (lib/local/photo-files.ts) named by its id.
export const SCHEMA_V5: readonly string[] = [
  `ALTER TABLE goals ADD COLUMN completed_on TEXT`,
  `ALTER TABLE goals ADD COLUMN spent_transaction_id TEXT
    CHECK (spent_transaction_id IS NULL OR completed_on IS NOT NULL)`,
  `CREATE TABLE goal_photos (
    id TEXT PRIMARY KEY,
    goal_id TEXT NOT NULL REFERENCES goals(id),
    ${timestamps}
  )`,
  `CREATE INDEX goal_photos_goal_idx ON goal_photos(goal_id)`,
  `UPDATE meta SET value = '2' WHERE key = 'format_version'`,
];

// More categories (wealth-service's migration 021). Foreign keys are on and
// cannot be turned off inside a transaction, and dropping a table deletes its
// rows first, which fails while others refer to them. So the rows of both
// tables, and the skips that refer to one, are set aside; the tables are
// emptied from the referring side up and made again; and the rows go back
// from the referred side down. rowid keeps their order.
const MOVED = {
  recurring: `id, name, provider_account_id, destination_account_id,
    source_bucket_id, destination_bucket_id, transaction_amount, category,
    frequency, day, starts_on, ends_on, mode, next_on, created_at, updated_at,
    deleted_at, version, pending_reason`,
  recurring_skips:
    'id, recurring_id, occurrence_on, created_at, updated_at, deleted_at',
  transactions: `id, provider_account_id, destination_account_id,
    source_bucket_id, destination_bucket_id, transaction_amount, type, category,
    occurred_at, description, reversal_of, recurring_id, occurrence_on,
    created_at, updated_at, deleted_at, device_id`,
};
const MOVED_TABLES = Object.entries(MOVED);
const CATEGORIES_V6 = `${FIRST_CATEGORIES}, 'SALARY', 'REFUND', 'SIDE_INCOME',
  'UTILITIES', 'HOUSEWARE', 'GROCERIES', 'RESTAURANTS', 'FUEL', 'TRANSIT',
  'LEISURE', 'SUBSCRIPTIONS', 'TRAVEL', 'CLOTHES', 'HEALTH', 'GIFTS'`;
export const SCHEMA_V6: readonly string[] = [
  ...MOVED_TABLES.map(
    ([table, columns]) =>
      `CREATE TABLE old_${table} AS SELECT ${columns} FROM ${table} ORDER BY rowid`,
  ),
  `DELETE FROM transactions`,
  `DELETE FROM recurring_skips`,
  `DELETE FROM recurring`,
  `DROP TABLE transactions`,
  `DROP TABLE recurring`,
  recurringTable(CATEGORIES_V6, ' version INTEGER, pending_reason TEXT,'),
  RECURRING_INDEX,
  transactionsTable(CATEGORIES_V6, ' device_id TEXT,'),
  TRANSACTIONS_INDEX,
  ...MOVED_TABLES.flatMap(([table, columns]) => [
    `INSERT INTO ${table} (${columns}) SELECT ${columns} FROM old_${table} ORDER BY rowid`,
    `DROP TABLE old_${table}`,
  ]),
];

// What investment accounts are invested in. `lines` is what a valuation is
// made of, as JSON text (lib/local/lines.ts), read and replaced as a whole;
// null when nothing is broken down, as on every valuation from before.
export const SCHEMA_V7: readonly string[] = [
  `CREATE TABLE assets (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    asset_class TEXT NOT NULL CHECK (asset_class IN (
      'STOCK', 'FUND', 'BOND', 'CRYPTO', 'CASH', 'RETIREMENT', 'OTHER')),
    version INTEGER,
    ${timestamps}
  )`,
  `ALTER TABLE account_valuations ADD COLUMN version INTEGER`,
  `ALTER TABLE account_valuations ADD COLUMN lines TEXT`,
  `UPDATE meta SET value = '3' WHERE key = 'format_version'`,
];

let lastMs = 0;
let counter = 0;

// A UUIDv7 (RFC 9562): 48 bits of Unix milliseconds, then a 12-bit counter
// that restarts at a random value each millisecond, then 62 random bits. The
// counter keeps ids made in the same millisecond in the order they were made;
// when it runs out, the id borrows the next millisecond.
export function uuidv7(): string {
  const now = Date.now();
  if (now > lastMs) {
    lastMs = now;
    counter = Math.floor(Math.random() * 0x800);
  } else if (++counter > 0xfff) {
    lastMs += 1;
    counter = 0;
  }

  const bytes = crypto.getRandomValues(new Uint8Array(16));
  for (let i = 5, ms = lastMs; i >= 0; i--, ms = Math.floor(ms / 256))
    bytes[i] = ms % 256;
  bytes[6] = 0x70 | (counter >> 8);
  bytes[7] = counter & 0xff;
  bytes[8] = 0x80 | (bytes[8] & 0x3f);

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(
    '',
  );
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
