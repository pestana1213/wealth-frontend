// @vitest-environment node
import '../local/node-page';
import { beforeEach, expect, it, vi } from 'vitest';
import { Unreachable, type request } from '@/lib/api';
import type { Db } from '@/lib/local/db';
import { openNodeDb } from '@/lib/local/node-db';
import type { Snapshot } from '@/lib/local/snapshot';
import { openServerStore, type ServerStore } from '@/lib/store/server';

const TODAY = '2026-12-05';

const snapshotWith = (name: string, amount: string): Snapshot => ({
  accounts: [
    {
      id: '00000000-0000-4000-8000-000000000001',
      version: 0,
      name,
      type: 'SAVINGS',
      currentAmount: amount,
    },
  ],
  buckets: [],
  goals: [],
  transactions: [],
  valuations: [],
  recurring: [],
  skips: [],
});

type Call = {
  path: string;
  body?: object;
  method?: string;
  headers?: Record<string, string>;
};
let calls: Call[];
let answer: (path: string) => Promise<unknown>;
let db: Db;
let store: ServerStore;

beforeEach(async () => {
  calls = [];
  answer = async () => snapshotWith('Main', '10.00');
  const send = vi.fn(async (path, body, method, headers) => {
    calls.push({ path, body, method, headers });
    return answer(path);
  }) as typeof request;
  db = openNodeDb();
  store = await openServerStore(db, send, () => TODAY);
});

const total = async () => (await store.dashboard()).totalAmount;

it('showsNothingBeforeTheFirstPull', async () => {
  const dashboard = await store.dashboard();
  expect(dashboard.userId).toBe('');
  expect(dashboard.accounts).toEqual([]);
});

it('readsTheCopyAndWritesToTheServer', async () => {
  await store.pull('u1');
  expect(calls.map((call) => call.path)).toEqual(['/v1/snapshot']);
  expect(await store.dashboard()).toMatchObject({
    userId: 'u1',
    totalAmount: 10,
  });
  await store.transactions(0);
  await store.recurring();
  await store.dueOccurrences();
  expect(calls).toHaveLength(1);

  answer = async () => undefined;
  await store.createAccount({
    name: 'Other',
    type: 'SAVINGS',
    currentAmount: '5',
  });
  expect(calls[1]).toMatchObject({ path: '/accounts', method: 'POST' });
  // The copy changes with the next pull, not before.
  expect(await total()).toBe(10);
});

it('namesThisDevicesIdOnEveryRequest', async () => {
  answer = async (path) =>
    path === '/v1/snapshot' ? snapshotWith('Main', '1') : undefined;
  await store.pull('u1');
  await store.archiveBucket('b1');
  await store.register();
  const [{ value }] = await db.query<{ value: string }>(
    "SELECT value FROM meta WHERE key = 'device_id'",
  );
  expect(calls).toHaveLength(3);
  for (const call of calls)
    expect(call.headers).toEqual({ 'X-Device-Id': value });
});

it('keepsTheCopyWhenThePullFails', async () => {
  await store.pull('u1');
  answer = async () => {
    throw new Unreachable('down');
  };
  await expect(store.pull('u1')).rejects.toBeInstanceOf(Unreachable);
  expect(await total()).toBe(10);
  expect((await store.copy())?.userId).toBe('u1');
});

it('landsPullsInTheOrderTheyStarted', async () => {
  // The first answer is slow and older than the second.
  let release!: () => void;
  const slow = new Promise<void>((resolve) => (release = resolve));
  answer = async () => {
    await slow;
    return snapshotWith('Main', '1.00');
  };
  const first = store.pull('u1');
  await Promise.resolve();
  answer = async () => snapshotWith('Main', '2.00');
  const second = store.pull('u1');
  release();
  await Promise.all([first, second]);
  expect(await total()).toBe(2);
});

it('forgetsTheCopyOnClear', async () => {
  await store.pull('u1');
  await store.clear();
  expect(await store.copy()).toBeNull();
  expect((await store.dashboard()).accounts).toEqual([]);
});
