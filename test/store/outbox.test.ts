// @vitest-environment node
import '../local/node-page';
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '@/lib/local/db';
import { migrate } from '@/lib/local/migrate';
import { openNodeDb } from '@/lib/local/node-db';
import {
  counts,
  queue,
  refuse,
  refused,
  remove,
  waiting,
} from '@/lib/store/outbox';

let db: Db;
beforeEach(async () => {
  db = openNodeDb();
  await migrate(db);
});

it('queuesEntriesAndListsThemOldestFirst', async () => {
  const first = await queue(db, 'createAccount', [{ id: 'a', name: 'A' }]);
  const second = await queue(db, 'archiveBucket', ['b']);
  expect(first.id < second.id).toBe(true);
  expect(await waiting(db)).toEqual([
    {
      id: first.id,
      call: 'createAccount',
      args: [{ id: 'a', name: 'A' }],
      queuedAt: first.queuedAt,
    },
    {
      id: second.id,
      call: 'archiveBucket',
      args: ['b'],
      queuedAt: second.queuedAt,
    },
  ]);
});

it('removesAndRefusesEntries', async () => {
  const sent = await queue(db, 'archiveBucket', ['a']);
  const stale = await queue(db, 'updateBucket', ['b', { version: 1 }]);
  const plain = await queue(db, 'deleteGoal', ['g']);
  await remove(db, sent);
  await refuse(db, stale, 409, 'stale', { id: 'b', version: 2 });
  await refuse(db, plain, 404, 'Not found');
  expect(await waiting(db)).toEqual([]);
  expect(await counts(db)).toEqual({ waiting: 0, refused: 2 });
  expect(await refused(db)).toMatchObject([
    {
      id: stale.id,
      status: 409,
      reason: 'stale',
      current: { id: 'b', version: 2 },
    },
    { id: plain.id, status: 404, reason: 'Not found', current: null },
  ]);
});

it('countsAnEmptyOutbox', async () => {
  expect(await counts(db)).toEqual({ waiting: 0, refused: 0 });
});
