// @vitest-environment node
import './node-page';
import { describe, expect, it } from 'vitest';
import { MIGRATIONS, migrate } from '@/lib/local/migrate';
import { openLocalStore } from '@/lib/local/store';
import { CATEGORIES } from '@/lib/types';
import { contents, fill, open } from './filled';

/*
 * Version 6 makes `transactions` and `recurring` again to take the new
 * categories. Here a database at version 5 that holds a row of every kind
 * goes through it, and every row must come out as it went in. Foreign keys
 * are on, as the plugin has them on Android and on the web.
 */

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

    await migrate(db, MIGRATIONS.slice(0, 6));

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
