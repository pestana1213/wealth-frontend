// @vitest-environment node
import '../local/node-page';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError, Unreachable, type request } from '@/lib/api';
import { SignedOut } from '@/lib/auth';
import type { Db } from '@/lib/local/db';
import { openNodeDb } from '@/lib/local/node-db';
import type { Snapshot } from '@/lib/local/snapshot';
import { queue, refused, waiting } from '@/lib/store/outbox';
import { openServerStore, type ServerStore } from '@/lib/store/server';

// The sender's tests. Entries are queued directly, with the ids the tests
// give them.

const MAIN = '00000000-0000-4000-8000-000000000001';
const snapshotWith = (amount: string): Snapshot => ({
  accounts: [
    {
      id: MAIN,
      version: 0,
      name: 'Main',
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

type Sent = { path: string; body?: object; method?: string };
let sent: Sent[];
// What the fake server holds by client id: a repeated create answers 200
// with the first record, as S1 does.
let records: Map<string, object>;
let snapshot: Snapshot;
let refuseWith: (call: Sent) => unknown;
let gate: Promise<void>;
let db: Db;
let crashOnRemove: boolean;
let store: ServerStore;

const send = (async (path: string, body?: object, method?: string) => {
  const call = { path, body, method };
  sent.push(call);
  await gate;
  const failure = refuseWith(call);
  if (failure) throw failure;
  if (path === '/v1/snapshot') return snapshot;
  const id = (body as { id?: string } | undefined)?.id;
  if (method === 'POST' && id) {
    if (!records.has(id)) records.set(id, body!);
    return records.get(id);
  }
  return undefined;
}) as typeof request;

beforeEach(async () => {
  sent = [];
  records = new Map();
  snapshot = snapshotWith('10.00');
  refuseWith = () => undefined;
  gate = Promise.resolve();
  crashOnRemove = false;
  const inner = openNodeDb();
  // Lets a test stop the device between a send and the entry's removal.
  db = {
    ...inner,
    run: async (sql, params) => {
      if (crashOnRemove && sql.startsWith('DELETE FROM outbox')) {
        crashOnRemove = false;
        throw new Error('crashed');
      }
      return inner.run(sql, params);
    },
  };
  store = await openServerStore(db, send, () => '2026-12-05');
});

const writes = () =>
  sent.filter((call) => call.path !== '/v1/snapshot').map((call) => call.path);
const total = async () => (await store.dashboard()).totalAmount;

it('sendsEntriesOldestFirst', async () => {
  await queue(db, 'createAccount', [
    { id: 'A', name: 'A', type: 'SAVINGS', currentAmount: '1' },
  ]);
  await queue(db, 'createBucket', [
    { id: 'B', accountId: 'A', name: 'B', currentAmount: '0' },
  ]);
  await queue(db, 'archiveBucket', ['B']);
  expect(await store.sync()).toEqual({
    waiting: 0,
    refused: 0,
    offline: false,
  });
  expect(writes()).toEqual(['/accounts', '/buckets', '/buckets/B']);
});

it('resendsAfterACrashBetweenSendAndRemovalAndConverges', async () => {
  await queue(db, 'createAccount', [
    { id: 'A', name: 'A', type: 'SAVINGS', currentAmount: '1' },
  ]);
  crashOnRemove = true;
  await expect(store.sync()).rejects.toThrow('crashed');
  expect(await waiting(db)).toHaveLength(1);
  expect(await store.sync()).toEqual({
    waiting: 0,
    refused: 0,
    offline: false,
  });
  expect(writes()).toEqual(['/accounts', '/accounts']);
  expect([...records.keys()]).toEqual(['A']);
});

it('stopsAtNoAnswerAndKeepsTheEntries', async () => {
  await queue(db, 'archiveBucket', ['a']);
  await queue(db, 'archiveBucket', ['b']);
  refuseWith = () => new Unreachable('down');
  expect(await store.sync()).toEqual({ waiting: 2, refused: 0, offline: true });
  expect(writes()).toEqual(['/buckets/a']);
});

it('stopsAtASignOutAndRethrows', async () => {
  await queue(db, 'archiveBucket', ['a']);
  refuseWith = () => new SignedOut();
  await expect(store.sync()).rejects.toBeInstanceOf(SignedOut);
  expect(await store.outbox()).toEqual({ waiting: 1, refused: 0 });
});

it('refusesAnEntryAndEveryEntryThatDependsOnIt', async () => {
  const account = await queue(db, 'createAccount', [
    { id: 'A', name: 'A', type: 'SAVINGS', currentAmount: '1' },
  ]);
  const bucket = await queue(db, 'createBucket', [
    { id: 'B', accountId: 'A', name: 'B', currentAmount: '0' },
  ]);
  const goal = await queue(db, 'createGoal', [
    { id: 'G', bucketId: 'B', goalAmount: '9', goalObjective: null },
  ]);
  await queue(db, 'archiveBucket', ['other']);
  refuseWith = (call) =>
    call.path === '/accounts'
      ? new ApiError(400, { detail: 'Name taken' })
      : undefined;
  expect(await store.sync()).toEqual({
    waiting: 0,
    refused: 3,
    offline: false,
  });
  expect(writes()).toEqual(['/accounts', '/buckets/other']);
  expect(await refused(db)).toMatchObject([
    { id: account.id, status: 400, reason: 'Name taken' },
    { id: bucket.id, status: null, reason: `depends on ${account.id}` },
    { id: goal.id, status: null, reason: `depends on ${bucket.id}` },
  ]);
});

it('keepsTheServersRecordForAStaleVersion', async () => {
  const stale = await queue(db, 'updateBucket', [
    'b',
    { name: 'X', version: 1 },
  ]);
  const busy = await queue(db, 'updateGoal', ['g', { goalAmount: '1' }]);
  const current = { id: 'b', version: 2, name: 'Y' };
  refuseWith = (call) =>
    call.path === '/buckets/b'
      ? new ApiError(409, current as never)
      : new ApiError(409, { title: 'Conflict', detail: 'Busy' });
  await store.sync();
  expect(await refused(db)).toMatchObject([
    { id: stale.id, status: 409, reason: 'stale', current },
    { id: busy.id, status: 409, reason: 'Busy', current: null },
  ]);
});

it('takesAlreadyReversedAsDone', async () => {
  await queue(db, 'reverseTransaction', ['t', { occurredAt: '2026-12-01' }]);
  refuseWith = () =>
    new ApiError(409, { detail: 'Transaction was already reversed' });
  expect(await store.sync()).toEqual({
    waiting: 0,
    refused: 0,
    offline: false,
  });
});

it('pullsAfterARoundThatLeavesNothingWaiting', async () => {
  await store.pull('u1');
  snapshot = snapshotWith('20.00');
  await queue(db, 'archiveBucket', ['a']);
  await store.sync();
  expect(sent.map((call) => call.path)).toEqual([
    '/v1/snapshot',
    '/buckets/a',
    '/v1/snapshot',
  ]);
  expect(await total()).toBe(20);
});

it('keepsWaitingChangesInTheCopyAfterAPull', async () => {
  await store.pull('u1');
  refuseWith = (call) =>
    call.path === '/accounts' ? new Unreachable('down') : undefined;
  await store.createAccount({
    name: 'Other',
    type: 'SAVINGS',
    currentAmount: '5',
  });
  expect(await store.sync()).toMatchObject({ waiting: 1, offline: true });
  snapshot = snapshotWith('20.00');
  await store.pull('u1');
  expect(await total()).toBe(25);
  expect(await store.outbox()).toEqual({ waiting: 1, refused: 0 });
});

it('refusesAWaitingChangeTheFreshCopyNoLongerTakes', async () => {
  await store.pull('u1');
  await queue(db, 'archiveBucket', ['gone']);
  await store.pull('u1');
  expect(await refused(db)).toMatchObject([{ call: 'archiveBucket' }]);
  expect(await total()).toBe(10);
});

it('runsOneRoundAtATime', async () => {
  await queue(db, 'archiveBucket', ['a']);
  await queue(db, 'archiveBucket', ['b']);
  let open!: () => void;
  gate = new Promise((resolve) => (open = resolve));
  const first = store.sync();
  const second = store.sync();
  const third = store.sync();
  open();
  await Promise.all([first, second, third]);
  expect(writes()).toEqual(['/buckets/a', '/buckets/b']);
});

it('sendsAChangeOnItsOwnWithoutBeingAsked', async () => {
  await store.pull('u1');
  await store.updateAccount(MAIN, { name: 'Renamed' });
  // The round the write started; this one waits for it.
  await store.sync();
  expect(writes()).toEqual([`/accounts/${MAIN}`]);
  expect(await store.outbox()).toEqual({ waiting: 0, refused: 0 });
});

it('dropsTheOutboxWithTheCopy', async () => {
  await store.pull('u1');
  await queue(db, 'archiveBucket', ['B']);
  await store.clear();
  expect(await store.outbox()).toEqual({ waiting: 0, refused: 0 });
});

it('neverSendsAnotherUsersChanges', async () => {
  await store.pull('u1');
  await queue(db, 'archiveBucket', ['B']);
  await store.pull('u2');
  expect(await store.sync()).toEqual({
    waiting: 0,
    refused: 0,
    offline: false,
  });
  expect(writes()).toEqual([]);
});

it('pullsOnceForCallsMadeDuringARound', async () => {
  await store.pull('u1');
  sent = [];
  await queue(db, 'archiveBucket', ['a']);
  let open!: () => void;
  gate = new Promise((resolve) => (open = resolve));
  const first = store.sync();
  const second = store.sync();
  open();
  await Promise.all([first, second]);
  expect(sent.filter((call) => call.path === '/v1/snapshot')).toHaveLength(1);
});

it('sendsAChangeQueuedWhileTheRoundPulls', async () => {
  await store.pull('u1');
  sent = [];
  let open!: () => void;
  refuseWith = (call) => {
    if (call.path === '/v1/snapshot' && !late) {
      late = true;
      void queue(db, 'updateAccount', [MAIN, { name: 'Late' }]).then(() =>
        store.sync(),
      );
    }
    return undefined;
  };
  let late = false;
  gate = new Promise((resolve) => (open = resolve));
  const round = store.sync();
  open();
  await round;
  await vi.waitFor(async () => expect(await waiting(db)).toHaveLength(0));
  expect(writes()).toEqual([`/accounts/${MAIN}`]);
  expect(await refused(db)).toEqual([]);
});
