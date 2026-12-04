// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/lib/local/db';
import { openNodeDb } from '@/lib/local/node-db';

let db: Db;
const names = async (on: Db = db) =>
  (await on.query<{ name: string }>('SELECT name FROM t ORDER BY name')).map(
    (row) => row.name,
  );

beforeEach(async () => {
  db = openNodeDb();
  await db.run('CREATE TABLE t (name TEXT NOT NULL, n INTEGER)');
});

describe('Db', () => {
  it('binds parameters and reads rows back', async () => {
    await db.run('INSERT INTO t (name, n) VALUES (?, ?)', ['a', 1]);
    await db.run('INSERT INTO t (name, n) VALUES (?, ?)', ['b', null]);
    expect(
      await db.query('SELECT name, n FROM t WHERE name = ?', ['b']),
    ).toEqual([{ name: 'b', n: null }]);
  });

  it('commits a transaction and returns what it returns', async () => {
    const result = await db.transaction(async (tx) => {
      await tx.run("INSERT INTO t (name) VALUES ('a')");
      return 42;
    });
    expect(result).toBe(42);
    expect(await names()).toEqual(['a']);
  });

  it('rolls a failed transaction back and rethrows', async () => {
    const failure = new Error('no');
    await expect(
      db.transaction(async (tx) => {
        await tx.run("INSERT INTO t (name) VALUES ('a')");
        throw failure;
      }),
    ).rejects.toBe(failure);
    expect(await names()).toEqual([]);
  });

  it('joins a nested transaction to the open one', async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.run("INSERT INTO t (name) VALUES ('outer')");
        await tx.transaction((inner) =>
          inner.run("INSERT INTO t (name) VALUES ('inner')"),
        );
        expect(await names(tx)).toEqual(['inner', 'outer']);
        throw new Error('undo both');
      }),
    ).rejects.toThrow('undo both');
    expect(await names()).toEqual([]);
  });

  it('keeps other callers out until a transaction ends', async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const writing = db.transaction(async (tx) => {
      await tx.run("INSERT INTO t (name) VALUES ('uncommitted')");
      await gate;
      throw new Error('rolled back');
    });
    const reading = names();
    const alsoWriting = db.run("INSERT INTO t (name) VALUES ('later')");
    release();

    await expect(writing).rejects.toThrow('rolled back');
    expect(await reading).toEqual([]);
    await alsoWriting;
    expect(await names()).toEqual(['later']);
  });

  it('enforces foreign keys', async () => {
    await db.run('CREATE TABLE parent (id TEXT PRIMARY KEY)');
    await db.run('CREATE TABLE child (parent_id TEXT REFERENCES parent(id))');
    await expect(
      db.run("INSERT INTO child (parent_id) VALUES ('missing')"),
    ).rejects.toThrow(/FOREIGN KEY/);
  });
});
