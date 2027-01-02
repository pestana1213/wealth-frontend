// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/lib/local/db';
import { MIGRATIONS, migrate, type Migration } from '@/lib/local/migrate';
import { openNodeDb } from '@/lib/local/node-db';

let db: Db;
beforeEach(() => {
  db = openNodeDb();
});

const tables = async () =>
  (
    await db.query<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
    )
  ).map((row) => row.name);

// Every object's definition and every row, to compare a database over time.
const snapshot = async () => {
  const contents: Record<string, unknown[]> = {};
  for (const table of await tables())
    contents[table] = await db.query(`SELECT * FROM ${table} ORDER BY 1`);
  return {
    objects: await db.query('SELECT type, name, sql FROM sqlite_master'),
    contents,
  };
};

const meta = async () =>
  Object.fromEntries(
    (await db.query<{ key: string; value: string }>('SELECT * FROM meta')).map(
      (row) => [row.key, row.value],
    ),
  );

// One past the app's latest migration.
const NEXT = MIGRATIONS.at(-1)!.version + 1;
const failing: Migration = {
  version: NEXT,
  up: async (tx) => {
    await tx.run('CREATE TABLE half_done (id TEXT)');
    throw new Error('the next migration failed');
  },
};

describe('migrate', () => {
  it('creates the schema and a device id on an empty database', async () => {
    await migrate(db);

    expect(await tables()).toEqual([
      'account_valuations',
      'accounts',
      'assets',
      'balance_adjustments',
      'buckets',
      'goal_photos',
      'goals',
      'meta',
      'outbox',
      'recurring',
      'recurring_skips',
      'schema_version',
      'transactions',
    ]);
    expect(
      await db.query('SELECT version FROM schema_version ORDER BY version'),
    ).toEqual(MIGRATIONS.map(({ version }) => ({ version })));
    expect(await meta()).toEqual({
      device_id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-7/),
      format_version: '3',
    });
  });

  it('changes nothing when run again', async () => {
    await migrate(db);
    const before = await snapshot();
    await migrate(db);
    expect(await snapshot()).toEqual(before);
  });

  it('leaves an empty database empty when a migration fails', async () => {
    await expect(migrate(db, [...MIGRATIONS, failing])).rejects.toThrow(
      'the next migration failed',
    );
    expect(await tables()).toEqual([]);
  });

  it('leaves a database at its version when a later migration fails', async () => {
    await migrate(db);
    const before = await snapshot();
    await expect(migrate(db, [...MIGRATIONS, failing])).rejects.toThrow(
      'the next migration failed',
    );
    expect(await snapshot()).toEqual(before);
  });

  it('refuses a database newer than the app and leaves it alone', async () => {
    await migrate(db, [...MIGRATIONS, { version: NEXT, up: async () => {} }]);
    const before = await snapshot();
    await expect(migrate(db)).rejects.toThrow(`version ${NEXT}`);
    expect(await snapshot()).toEqual(before);
  });

  it('adds the recording device to the movements of a database at version 2', async () => {
    await migrate(db, MIGRATIONS.slice(0, 2));
    await migrate(db);
    const columns = await db.query<{ name: string }>(
      'PRAGMA table_info(transactions)',
    );
    expect(columns.map((column) => column.name)).toContain('device_id');
  });

  it('keeps the goals of a database at version 4, all of them open', async () => {
    await migrate(db, MIGRATIONS.slice(0, 4));
    expect((await meta()).format_version).toBe('1');
    const at = "'2026-12-03T10:00:00Z', '2026-12-03T10:00:00Z'";
    await db.run(
      `INSERT INTO accounts (id, name, type, current_amount, created_at, updated_at) VALUES ('a', 'A', 'SAVINGS', 0, ${at})`,
    );
    await db.run(
      `INSERT INTO buckets (id, account_id, name, current_amount, created_at, updated_at) VALUES ('b', 'a', 'B', 0, ${at})`,
    );
    await db.run(
      `INSERT INTO goals (id, bucket_id, goal_amount, created_at, updated_at) VALUES ('g', 'b', 100, ${at})`,
    );
    await migrate(db);
    expect(
      await db.query(
        'SELECT id, goal_amount, completed_on, spent_transaction_id FROM goals',
      ),
    ).toEqual([
      {
        id: 'g',
        goal_amount: 100,
        completed_on: null,
        spent_transaction_id: null,
      },
    ]);
    expect((await meta()).format_version).toBe('3');
  });
});
