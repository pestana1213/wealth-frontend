// @vitest-environment node
import './node-page';
import { describe, expect, it } from 'vitest';
import { MIGRATIONS, migrate } from '@/lib/local/migrate';
import { openLocalStore } from '@/lib/local/store';
import { AT, contents, fill, insert, open, type Row } from './filled';

/*
 * Version 7 adds the assets and, to each valuation, what it is made of. Here
 * a database at version 6 that holds a row of every kind goes through it: the
 * history of values must come out as it went in, and so must all the rest.
 */

const atVersion6 = async () => {
  const { db, values } = open();
  await migrate(db, MIGRATIONS.slice(0, 6));
  await fill(db);
  // A longer history, out of the order of its dates and ids.
  for (const [id, value, invested, on] of [
    ['v9', 0, -5_00, '2026-10-01'],
    ['v1', 130_07, 100_00, '2026-12-02'],
    ['v5', 99_99, 80_00, '2026-11-01'],
  ])
    await insert(db, 'account_valuations', {
      id,
      account_id: 'broker',
      value,
      invested_money: invested,
      valued_at: on,
    });
  return { db, values };
};

describe('the migration that adds assets', () => {
  it('keeps every row, and only adds columns that start empty', async () => {
    const { db, values } = await atVersion6();
    const before = contents(values);
    for (const [table, { rows }] of Object.entries(before))
      expect(rows.length, table).toBeGreaterThan(0);

    await migrate(db);

    const { assets, ...after } = contents(values);
    expect(assets.rows).toEqual([]);
    const { account_valuations: valued, meta, ...rest } = after;
    const { account_valuations: old, meta: oldMeta, ...oldRest } = before;
    expect(rest).toEqual(oldRest);
    expect(valued.rows).toEqual(
      old.rows.map((row) => ({ ...row, version: null, lines: null })),
    );
    expect(valued.columns.slice(0, old.columns.length)).toEqual(old.columns);
    expect(valued.columns.slice(old.columns.length)).toMatchObject([
      { name: 'version', type: 'INTEGER', notnull: 0 },
      { name: 'lines', type: 'TEXT', notnull: 0 },
    ]);
    expect(valued.indexes).toEqual(old.indexes);
    expect(valued.references).toEqual(old.references);
    const format = (rows: object[]) =>
      rows.map((row) =>
        'key' in row && row.key === 'format_version'
          ? { ...row, value: 'x' }
          : row,
      );
    expect(format(meta.rows)).toEqual(format(oldMeta.rows));
    expect(values('PRAGMA foreign_key_check')).toEqual([]);
    expect(values('PRAGMA integrity_check')).toEqual([
      { integrity_check: 'ok' },
    ]);
  });

  it('leaves version 6 as it was when it stops at any statement', async () => {
    const { db, values } = await atVersion6();
    const before = contents(values);
    const last = MIGRATIONS[6];
    // Counts the statements, or stops after one of them.
    const until = (stop: number, counted: { run: number }) => [
      ...MIGRATIONS.slice(0, 6),
      {
        version: 7,
        up: (tx: Parameters<typeof last.up>[0]) =>
          last.up({
            ...tx,
            run: async (sql, params) => {
              await tx.run(sql, params);
              if (++counted.run === stop) throw new Error('stopped');
            },
          }),
      },
    ];
    const all = { run: 0 };
    await migrate(open().db, until(0, all));
    expect(all.run).toBeGreaterThanOrEqual(4);
    for (let stop = 1; stop <= all.run; stop++) {
      await expect(migrate(db, until(stop, { run: 0 }))).rejects.toThrow(
        'stopped',
      );
      expect(contents(values)).toEqual(before);
    }
    // And it goes through the next time the app opens.
    await migrate(db);
    expect(values('SELECT COUNT(*) AS n FROM account_valuations')).toEqual([
      { n: 4 },
    ]);
  });

  it('makes the tables a new database has', async () => {
    const [moved, fresh] = [await atVersion6(), open()];
    await migrate(moved.db);
    await migrate(fresh.db);
    const objects = 'SELECT type, name, sql FROM sqlite_master ORDER BY name';
    expect(moved.values(objects)).toEqual(fresh.values(objects));
  });

  it('reads the same history of values, which can now be corrected', async () => {
    const { db } = await atVersion6();
    await migrate(db);
    const store = await openLocalStore(db, () => '2026-12-10');
    // The ids made up above are not ids the store takes.
    const broker = '0190a1b2-0000-7000-8000-00000000000a';
    const value = '0190a1b2-0000-7000-8000-00000000000b';
    await db.run('PRAGMA defer_foreign_keys = ON');
    await db.transaction(async (tx) => {
      await tx.run('PRAGMA defer_foreign_keys = ON');
      for (const [table, column] of [
        ['accounts', 'id'],
        ['account_valuations', 'account_id'],
        ['transactions', 'destination_account_id'],
      ])
        await tx.run(
          `UPDATE ${table} SET ${column} = ? WHERE ${column} = 'broker'`,
          [broker],
        );
      await tx.run('UPDATE account_valuations SET id = ? WHERE id = ?', [
        value,
        'v5',
      ]);
    });
    const graph = async () =>
      (await store.valuations(broker)).map((item) => [
        item.valuedAt,
        item.value,
        item.invested,
        item.lines,
      ]);
    expect(await graph()).toEqual([
      ['2026-12-02', 130.07, 100, []],
      ['2026-12-01', 120, 100, []],
      ['2026-11-01', 99.99, 80, []],
      ['2026-10-01', 0, -5, []],
    ]);
    await store.updateValuation(broker, value, { value: '101.00' });
    expect((await graph())[2]).toEqual(['2026-11-01', 101, 80, []]);
    const rows = await db.query<Row>(
      'SELECT created_at FROM account_valuations WHERE id = ?',
      [value],
    );
    expect(rows).toEqual([{ created_at: AT }]);
  });
});
