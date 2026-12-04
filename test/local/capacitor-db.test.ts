// @vitest-environment node
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { pluginConnection } from '@/lib/local/capacitor-db';
import { serialize, type Db, type SqlValue } from '@/lib/local/db';
import { migrate } from '@/lib/local/migrate';

// The plugin's connection, as far as the adapter uses it, over node:sqlite.
// `log` records each statement's first word and each save to the store.
let log: string[];
let db: Db;

beforeEach(() => {
  log = [];
  const sqlite = new DatabaseSync(':memory:');
  const plugin = {
    query: async (sql: string, values: SqlValue[] = []) => ({
      values: sqlite.prepare(sql).all(...values),
    }),
    run: async (sql: string, values: SqlValue[] = [], transaction = true) => {
      if (transaction) throw new Error('the plugin would wrap this statement');
      log.push(sql.split(' ')[0]);
      const { changes } = sqlite.prepare(sql).run(...values);
      return { changes: { changes: Number(changes) } };
    },
  };
  db = serialize(
    pluginConnection(plugin, async () => {
      log.push('save');
    }),
  );
});

describe('pluginConnection', () => {
  it('migrates a new database to schema v1', async () => {
    await migrate(db);
    const [meta] = await db.query<{ value: string }>(
      "SELECT value FROM meta WHERE key = 'device_id'",
    );
    expect(meta.value).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('saves once each transaction commits, not in the middle', async () => {
    await db.run('CREATE TABLE t (n INTEGER)');
    log = [];
    await db.transaction(async (tx) => {
      await tx.run('INSERT INTO t VALUES (?)', [1]);
      await tx.run('INSERT INTO t VALUES (?)', [2]);
    });
    expect(log).toEqual(['BEGIN', 'INSERT', 'INSERT', 'COMMIT', 'save']);
  });

  it('saves after a write outside a transaction', async () => {
    await db.run('CREATE TABLE t (n INTEGER)');
    await db.run('INSERT INTO t VALUES (?)', [1]);
    expect(log).toEqual(['CREATE', 'save', 'INSERT', 'save']);
  });

  it('does not save a transaction that rolled back', async () => {
    await db.run('CREATE TABLE t (n INTEGER)');
    log = [];
    await expect(
      db.transaction(async (tx) => {
        await tx.run('INSERT INTO t VALUES (?)', [1]);
        throw new Error('no');
      }),
    ).rejects.toThrow('no');
    expect(log).toEqual(['BEGIN', 'INSERT', 'ROLLBACK']);
    expect(await db.query('SELECT n FROM t')).toEqual([]);
  });
});
