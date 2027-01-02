import { DatabaseSync } from 'node:sqlite';
import { pluginConnection } from '@/lib/local/capacitor-db';
import { serialize, type Db, type SqlValue } from '@/lib/local/db';

/*
 * A database as the plugin opens it, with foreign keys on, and a row of every
 * kind to take through a migration. `fill` writes to a database at version 5
 * or 6.
 */

export const AT = '2026-12-03T10:00:00.000Z';
const LATER = '2026-12-09T10:00:00.000Z';
export type Row = Record<string, SqlValue>;

export function open() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  const values = (sql: string, params: readonly SqlValue[] = []) =>
    sqlite.prepare(sql).all(...params);
  // One statement at a time, as the plugin takes them.
  const db = serialize(
    pluginConnection(
      {
        query: async (sql: string, params: SqlValue[] = []) => ({
          values: values(sql, params),
        }),
        run: async (sql: string, params: SqlValue[] = []) => {
          sqlite.prepare(sql).run(...params);
          return { changes: { changes: 0 } };
        },
      },
      async () => {},
    ),
  );
  return { db, values };
}

export async function insert(db: Db, table: string, row: Row) {
  const full: Row = { created_at: AT, updated_at: AT, ...row };
  const columns = Object.keys(full);
  await db.run(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    Object.values(full),
  );
}

// Inserted out of the order of their ids, so the order they are kept in shows.
export async function fill(db: Db) {
  for (const [id, type] of [
    ['main', 'SAVINGS'],
    ['broker', 'INVESTMENT'],
  ])
    await insert(db, 'accounts', {
      id,
      name: id,
      type,
      current_amount: 100_00,
      version: 3,
    });
  for (const id of ['rainy', 'trip'])
    await insert(db, 'buckets', {
      id,
      account_id: 'main',
      name: id,
      current_amount: 10_00,
      archived: id === 'rainy' ? 1 : 0,
    });
  const recurring = (row: Row) =>
    insert(db, 'recurring', {
      name: 'Rent',
      provider_account_id: 'main',
      transaction_amount: 800_00,
      category: 'HOUSE',
      frequency: 'MONTHLY',
      day: 31,
      starts_on: '2026-01-31',
      mode: 'CONFIRM',
      ...row,
    });
  await recurring({ id: 'rent', next_on: '2026-12-31', version: 7 });
  await recurring({
    id: 'gym',
    mode: 'AUTO',
    category: 'OTHER',
    source_bucket_id: 'trip',
    ends_on: '2027-06-30',
    next_on: '2026-12-05',
    pending_reason: 'The bucket is short',
  });
  await recurring({ id: 'ended', frequency: 'WEEKLY', day: 2, deleted_at: AT });
  await insert(db, 'recurring_skips', {
    id: 'skip',
    recurring_id: 'rent',
    occurrence_on: '2026-10-31',
  });
  await insert(db, 'recurring_skips', {
    id: 'old-skip',
    recurring_id: 'ended',
    occurrence_on: '2026-02-03',
    deleted_at: LATER,
  });
  const movement = (row: Row) =>
    insert(db, 'transactions', {
      transaction_amount: 12_34,
      occurred_at: '2026-12-01',
      ...row,
    });
  const out = { provider_account_id: 'main', type: 'EXPENSE' };
  await movement({ id: 'z', ...out, category: 'CAR', description: "O'Hara €" });
  // A reversal stored before, in the order of ids, what it reverses.
  await movement({
    id: 'a',
    destination_account_id: 'main',
    type: 'INCOME',
    category: 'CAR',
    reversal_of: 'z',
    updated_at: LATER,
  });
  await movement({
    id: 'rent-nov',
    ...out,
    category: 'HOUSE',
    recurring_id: 'rent',
    occurrence_on: '2026-11-30',
    device_id: 'phone',
  });
  await movement({
    id: 'invest',
    provider_account_id: 'main',
    destination_account_id: 'broker',
    type: 'TRANSFER',
    category: 'INVESTMENT',
  });
  await movement({
    id: 'fill',
    provider_account_id: 'main',
    destination_account_id: 'main',
    destination_bucket_id: 'trip',
    type: 'TRANSFER',
    category: 'EMERGENCY',
  });
  await movement({
    id: 'spent',
    ...out,
    source_bucket_id: 'trip',
    category: 'OTHER',
    deleted_at: LATER,
  });
  await insert(db, 'goals', {
    id: 'lisbon',
    bucket_id: 'trip',
    goal_amount: 12_34,
    completed_on: '2026-12-01',
    spent_transaction_id: 'spent',
  });
  await insert(db, 'goal_photos', { id: 'photo', goal_id: 'lisbon' });
  await insert(db, 'account_valuations', {
    id: 'value',
    account_id: 'broker',
    value: 120_00,
    invested_money: 100_00,
    valued_at: '2026-12-01',
  });
  await insert(db, 'balance_adjustments', {
    id: 'adjusted',
    account_id: 'main',
    amount: 100_00,
    previous_amount: 90_00,
  });
  for (const [id, state, reason] of [
    ['o1', 'waiting', null],
    ['o2', 'refused', 'The bucket is short'],
  ])
    await db.run(
      'INSERT INTO outbox (id, call, args, queued_at, state, reason) VALUES (?, ?, ?, ?, ?, ?)',
      [id, 'reverseTransaction', '["z",{"id":"a"}]', AT, state, reason],
    );
  await db.run("INSERT INTO meta VALUES ('user_id', 'u1')");
}

export type Values = ReturnType<typeof open>['values'];
const tables = (values: Values) =>
  values(
    "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
  ).map((row) => row.name as string);
// Each table's rows in the order they are stored, its columns, its indexes
// and what it refers to. Only the versions applied may differ.
export const contents = (values: Values) =>
  Object.fromEntries(
    tables(values)
      .filter((table) => table !== 'schema_version')
      .map((table) => [
        table,
        {
          rows: values(`SELECT rowid AS place, * FROM ${table} ORDER BY rowid`),
          columns: values(`PRAGMA table_info(${table})`),
          references: values(`PRAGMA foreign_key_list(${table})`),
          indexes: values(
            `SELECT i.name, i."unique", i.origin, i.partial, s.sql
             FROM pragma_index_list('${table}') i
             LEFT JOIN sqlite_master s ON s.name = i.name ORDER BY i.name`,
          ),
        },
      ]),
  );
