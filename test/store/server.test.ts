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

it('readsTheCopyAndWritesToItAndTheOutbox', async () => {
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

  answer = async () => {
    throw new Unreachable('down');
  };
  await store.createAccount({
    name: 'Other',
    type: 'SAVINGS',
    currentAmount: '5',
  });
  // The copy shows the change before the server has it.
  expect(await total()).toBe(15);
  expect(await store.sync()).toEqual({
    waiting: 1,
    refused: 0,
    offline: true,
  });
  expect(calls.at(-1)).toMatchObject({ path: '/accounts', method: 'POST' });
});

it('refusesAtOnceWhatTheCopyRefuses', async () => {
  await store.pull('u1');
  await expect(store.archiveBucket('missing')).rejects.toThrow();
  expect(await store.outbox()).toEqual({ waiting: 0, refused: 0 });
});

it('namesThisDevicesIdOnEveryRequest', async () => {
  answer = async (path) =>
    path === '/v1/snapshot' ? snapshotWith('Main', '1') : undefined;
  await store.pull('u1');
  await store.updateAccount('00000000-0000-4000-8000-000000000001', {
    name: 'Renamed',
  });
  await store.sync();
  await store.register();
  const [{ value }] = await db.query<{ value: string }>(
    "SELECT value FROM meta WHERE key = 'device_id'",
  );
  expect(calls.map((call) => call.path)).toContain(
    '/accounts/00000000-0000-4000-8000-000000000001',
  );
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

it('keepsWhichDeviceRecordedEachMovement', async () => {
  const main = '00000000-0000-4000-8000-000000000001';
  const movement = (id: string, deviceId: string | null) => ({
    id,
    fromAccountId: null,
    fromBucketId: null,
    toAccountId: main,
    toBucketId: null,
    transactionAmount: '1.00',
    type: 'INCOME' as const,
    category: 'OTHER' as const,
    occurredAt: '2026-12-01',
    description: null,
    reversalOf: null,
    recurringId: null,
    occurrenceOn: null,
    deviceId,
    createdAt: `2026-12-01T10:00:0${id.at(-1)}Z`,
  });
  const [{ value: device }] = await db.query<{ value: string }>(
    "SELECT value FROM meta WHERE key = 'device_id'",
  );
  expect(store.device).toBe(device);
  answer = async () => ({
    ...snapshotWith('Main', '3.00'),
    transactions: [
      movement('00000000-0000-4000-8000-000000000011', device),
      movement('00000000-0000-4000-8000-000000000012', 'other-device'),
      movement('00000000-0000-4000-8000-000000000013', null),
    ],
  });
  await store.pull('u1');
  const pulled = (await store.transactions(0)).content;
  expect(
    Object.fromEntries(pulled.map((t) => [t.transactionId.at(-1), t.deviceId])),
  ).toEqual({ '1': device, '2': 'other-device', '3': null });

  // Recorded here: this device's id at once, before the server has it.
  answer = async () => {
    throw new Unreachable('down');
  };
  await store.createTransaction({
    fromAccountId: main,
    fromBucketId: null,
    toAccountId: null,
    toBucketId: null,
    transactionAmount: '1',
    category: 'OTHER',
    occurredAt: '2026-12-05',
    description: 'here',
  });
  await store.reverseTransaction('00000000-0000-4000-8000-000000000012');
  const mine = (await store.transactions(0)).content.filter(
    (t) => t.description === 'here' || t.reversalOf,
  );
  expect(mine.map((t) => t.deviceId)).toEqual([device, device]);
});

it('readsTheYearFromTheCopy', async () => {
  const main = '00000000-0000-4000-8000-000000000001';
  const broker = '00000000-0000-4000-8000-000000000002';
  const snapshot = snapshotWith('Main', '70.00');
  answer = async () => ({
    ...snapshot,
    accounts: [
      ...snapshot.accounts,
      {
        id: broker,
        version: 0,
        name: 'Broker',
        type: 'INVESTMENT',
        currentAmount: '30.00',
      },
    ],
    transactions: [
      {
        id: '00000000-0000-4000-8000-000000000011',
        fromAccountId: main,
        fromBucketId: null,
        toAccountId: broker,
        toBucketId: null,
        transactionAmount: '30.00',
        type: 'TRANSFER',
        category: 'INVESTMENT',
        occurredAt: '2026-11-01',
        description: null,
        reversalOf: null,
        recurringId: null,
        occurrenceOn: null,
        createdAt: '2026-11-01T10:00:00Z',
      },
    ],
    valuations: [
      {
        id: '00000000-0000-4000-8000-000000000021',
        accountId: broker,
        value: '33.50',
        investedMoney: '30.00',
        valuedAt: '2026-12-01',
      },
    ],
  });
  expect(await store.years()).toEqual([]);
  await store.pull('u1');
  answer = async () => {
    throw new Unreachable('down');
  };
  // Not at the server yet, and in the year already.
  await store.createTransaction({
    fromAccountId: null,
    fromBucketId: null,
    toAccountId: main,
    toBucketId: null,
    transactionAmount: '12',
    category: 'OTHER',
    occurredAt: '2026-12-05',
  });
  await store.sync();
  const before = calls.length;
  expect(await store.years()).toEqual([2026]);
  expect(await store.yearFlow(2025)).toBeNull();
  expect(await store.yearFlow(2026)).toEqual({
    year: 2026,
    from: '2026-11-01',
    to: TODAY,
    income: [{ category: 'OTHER', amount: 12 }],
    expenses: [],
    invested: [{ accountId: broker, amount: 30 }],
    saved: -18,
    marketGain: 3.5,
    firstValuedHere: [broker],
  });
  expect(calls).toHaveLength(before);
});
