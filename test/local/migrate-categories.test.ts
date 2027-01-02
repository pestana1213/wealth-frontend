// @vitest-environment node
import './node-page';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { pluginConnection } from '@/lib/local/capacitor-db';
import { serialize, type Db, type SqlValue } from '@/lib/local/db';
import { MIGRATIONS, migrate } from '@/lib/local/migrate';
import { openLocalStore } from '@/lib/local/store';
import { CATEGORIES } from '@/lib/types';

/*
 * Version 6 makes `transactions` and `recurring` again to take the new
 * categories. Here a database at version 5 that holds a row of every kind
 * goes through it, and every row must come out as it went in. Foreign keys
 * are on, as the plugin has them on Android and on the web.
 */

const AT = '2026-12-03T10:00:00.000Z';
const LATER = '2026-12-09T10:00:00.000Z';
type Row = Record<string, SqlValue>;

function open() {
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

async function insert(db: Db, table: string, row: Row) {
  const full: Row = { created_at: AT, updated_at: AT, ...row };
  const columns = Object.keys(full);
  await db.run(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    Object.values(full),
  );
}

// Inserted out of the order of their ids, so the order they are kept in shows.
async function fill(db: Db) {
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

type Values = ReturnType<typeof open>['values'];
const tables = (values: Values) =>
  values(
    "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
  ).map((row) => row.name as string);
// Each table's rows in the order they are stored, its columns, its indexes
// and what it refers to. Only the versions applied may differ.
const contents = (values: Values) =>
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

const atVersion5 = async () => {
  const { db, values } = open();
  await migrate(db, MIGRATIONS.slice(0, 5));
  await fill(db);
  return { db, values };
};

describe('the migration that adds categories', () => {
  it('keeps every row, column, index and reference as they were', async () => {
    const { db, values } = await atVersion5();
    const before = contents(values);
    // Every table that exists is in the comparison with a row in it.
    for (const [table, { rows }] of Object.entries(before))
      expect(rows.length, table).toBeGreaterThan(0);
    expect(before.transactions.rows).toHaveLength(6);

    await migrate(db);

    expect(contents(values)).toEqual(before);
    expect(values('PRAGMA foreign_key_check')).toEqual([]);
    expect(values('PRAGMA integrity_check')).toEqual([
      { integrity_check: 'ok' },
    ]);
  });

  it('takes every category the app knows, and no other', async () => {
    const { db } = await atVersion5();
    const change = (table: string, category: string) =>
      db.run(`UPDATE ${table} SET category = ?`, [category]);
    await expect(change('transactions', 'GROCERIES')).rejects.toThrow('CHECK');
    await migrate(db);
    for (const table of ['transactions', 'recurring']) {
      for (const category of CATEGORIES) await change(table, category);
      await expect(change(table, 'FOOD')).rejects.toThrow('CHECK');
    }
  });

  it('still enforces every other rule of the two tables', async () => {
    const { db } = await atVersion5();
    await migrate(db);
    await expect(
      db.run("DELETE FROM transactions WHERE id = 'z'"),
    ).rejects.toThrow('FOREIGN KEY');
    await expect(
      db.run("DELETE FROM recurring WHERE id = 'rent'"),
    ).rejects.toThrow('FOREIGN KEY');
    await expect(
      db.run("UPDATE transactions SET reversal_of = 'z' WHERE id = 'spent'"),
    ).rejects.toThrow('UNIQUE');
    await expect(
      db.run("UPDATE transactions SET type = 'INCOME' WHERE id = 'z'"),
    ).rejects.toThrow('CHECK');
    await expect(
      db.run("UPDATE recurring SET day = 32 WHERE id = 'rent'"),
    ).rejects.toThrow('CHECK');
  });

  it('leaves version 5 as it was when it stops at any statement', async () => {
    const { db, values } = await atVersion5();
    const before = contents(values);
    const last = MIGRATIONS[5];
    let statements = 0;
    await migrate(open().db, [
      ...MIGRATIONS.slice(0, 5),
      {
        version: 6,
        up: (tx) =>
          last.up({
            ...tx,
            run: async (sql, params) => {
              statements++;
              await tx.run(sql, params);
            },
          }),
      },
    ]);
    expect(statements).toBeGreaterThan(10);
    for (let stop = 1; stop <= statements; stop++) {
      let run = 0;
      await expect(
        migrate(db, [
          ...MIGRATIONS.slice(0, 5),
          {
            version: 6,
            up: (tx) =>
              last.up({
                ...tx,
                run: async (sql, params) => {
                  await tx.run(sql, params);
                  if (++run === stop) throw new Error('stopped');
                },
              }),
          },
        ]),
      ).rejects.toThrow('stopped');
      expect(contents(values)).toEqual(before);
    }
  });

  it('makes the tables a new database has', async () => {
    const [moved, fresh] = [await atVersion5(), open()];
    await migrate(moved.db);
    await migrate(fresh.db);
    const objects = 'SELECT type, name, sql FROM sqlite_master ORDER BY name';
    expect(moved.values(objects)).toEqual(fresh.values(objects));
  });

  it('leaves the history the store reads as it was', async () => {
    const { db } = await atVersion5();
    await migrate(db);
    const store = await openLocalStore(db, () => '2026-12-10');
    const { content, totalElements } = await store.transactions(0);
    expect(totalElements).toBe(5); // all but the deleted one
    expect(content.find((item) => item.transactionId === 'z')).toMatchObject({
      category: 'CAR',
      transactionAmount: 12.34,
      description: "O'Hara €",
    });
    expect(content.find((item) => item.transactionId === 'a')).toMatchObject({
      reversalOf: 'z',
    });
  });
});
