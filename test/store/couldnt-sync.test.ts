// @vitest-environment node
import '../local/node-page';
import { beforeEach, expect, it } from 'vitest';
import { ApiError, Unreachable, type request } from '@/lib/api';
import type { Db } from '@/lib/local/db';
import { openNodeDb } from '@/lib/local/node-db';
import type { Snapshot } from '@/lib/local/snapshot';
import { queue, refuse, refused, waiting } from '@/lib/store/outbox';
import { openServerStore, type ServerStore } from '@/lib/store/server';

// F3: what the server refused, listed for the person to redo or discard.

const TODAY = '2026-12-05';
const MAIN = '00000000-0000-4000-8000-000000000001';
const CAR = '00000000-0000-4000-8000-000000000002';
const RENT = '00000000-0000-4000-8000-000000000003';

const base = (): Snapshot => ({
  accounts: [
    {
      id: MAIN,
      version: 0,
      name: 'Main',
      type: 'SAVINGS',
      currentAmount: '100.00',
    },
  ],
  buckets: [
    {
      id: CAR,
      version: 0,
      accountId: MAIN,
      name: 'Car',
      currentAmount: '50.00',
      archived: false,
    },
  ],
  goals: [],
  transactions: [],
  valuations: [],
  recurring: [],
  skips: [],
});

const autoRent = {
  id: RENT,
  version: 0,
  name: 'Rent',
  fromAccountId: MAIN,
  fromBucketId: CAR,
  toAccountId: null,
  toBucketId: null,
  transactionAmount: '80.00',
  type: 'EXPENSE' as const,
  category: 'HOUSE' as const,
  frequency: 'MONTHLY' as const,
  day: 1,
  startsOn: '2026-12-01',
  endsOn: null,
  mode: 'AUTO' as const,
  nextOn: '2026-12-01',
};

type Sent = { path: string; body?: object; method?: string };
let sent: Sent[];
let snapshot: unknown;
let due: unknown[];
let refuseWith: (call: Sent) => unknown;
let db: Db;
let store: ServerStore;

const send = (async (path: string, body?: object, method?: string) => {
  const call = { path, body, method };
  sent.push(call);
  const failure = refuseWith(call);
  if (failure) throw failure;
  if (path === '/v1/snapshot') return snapshot;
  if (path === '/v1/recurring/due') return due;
  return undefined;
}) as typeof request;

beforeEach(async () => {
  sent = [];
  snapshot = base();
  due = [];
  refuseWith = () => undefined;
  db = openNodeDb();
  store = await openServerStore(db, send, () => TODAY);
});

const spend = (amount: string) => ({
  fromAccountId: null,
  fromBucketId: CAR,
  toAccountId: null,
  toBucketId: null,
  transactionAmount: amount,
  category: 'CAR',
  occurredAt: TODAY,
});
const carBalance = async () =>
  (await store.dashboard()).accounts[0].buckets[0].currentAmount;
const tooLow = () =>
  new ApiError(409, { detail: 'Bucket balance cannot go below zero' });

it('listsWhatTheServerRefusedWithWhy', async () => {
  await store.pull('u1');
  refuseWith = (call) => (call.path === '/transactions' ? tooLow() : undefined);
  await store.createTransaction(spend('40'));
  expect(await store.sync()).toMatchObject({ waiting: 0, refused: 1 });
  expect(await store.refusedChanges()).toMatchObject([
    {
      call: 'createTransaction',
      args: [{ transactionAmount: '40', fromBucketId: CAR }],
      status: 409,
      reason: 'Bucket balance cannot go below zero',
    },
  ]);
});

it('keepsARefusedChangeOutOfTheCopyAfterThePull', async () => {
  await store.pull('u1');
  refuseWith = (call) => (call.path === '/transactions' ? tooLow() : undefined);
  await store.createTransaction(spend('40'));
  expect(await carBalance()).toBe(10);
  await store.sync();
  expect(await carBalance()).toBe(50);
  // And it stays out on every later pull.
  await store.pull('u1');
  expect(await carBalance()).toBe(50);
});

it('discardsARefusedChangeAndEveryChangeThatDependsOnIt', async () => {
  const bucket = await queue(db, 'createBucket', [
    { id: 'B', accountId: MAIN, name: 'Boat', currentAmount: '0' },
  ]);
  const goal = await queue(db, 'createGoal', [
    { id: 'G', bucketId: 'B', goalAmount: '9', goalObjective: null },
  ]);
  const edit = await queue(db, 'updateGoal', ['G', { goalAmount: '10' }]);
  const other = await queue(db, 'archiveBucket', ['X']);
  refuseWith = (call) =>
    call.path === '/buckets' || call.path === '/buckets/X'
      ? new ApiError(404, { detail: 'Account not found' })
      : undefined;
  await store.sync();
  expect((await refused(db)).map((entry) => entry.id)).toEqual([
    bucket.id,
    goal.id,
    edit.id,
    other.id,
  ]);
  await store.discard(bucket.id);
  expect((await refused(db)).map((entry) => entry.id)).toEqual([other.id]);
  expect(await store.outbox()).toEqual({ waiting: 0, refused: 1 });
});

it('neverDiscardsAChangeStillWaiting', async () => {
  const entry = await queue(db, 'archiveBucket', ['X']);
  await store.discard(entry.id);
  expect(await waiting(db)).toHaveLength(1);
});

it('redoesARefusedChangeAsANewOneAndDropsTheRefusedOne', async () => {
  await store.pull('u1');
  refuseWith = (call) => (call.path === '/transactions' ? tooLow() : undefined);
  await store.createTransaction(spend('40'));
  await store.sync();
  const [entry] = await store.refusedChanges();

  // The round the redo starts finds no server, so the redo stays waiting.
  refuseWith = () => new Unreachable('down');
  await store.redo(entry.id).createTransaction(spend('30'));
  expect(await store.refusedChanges()).toEqual([]);
  expect(await waiting(db)).toMatchObject([
    { call: 'createTransaction', args: [{ transactionAmount: '30' }] },
  ]);
  expect(await carBalance()).toBe(20);
});

it('keepsTheRefusedChangeWhenTheRedoIsRefusedToo', async () => {
  await store.pull('u1');
  const entry = await queue(db, 'createTransaction', [spend('60')]);
  await refuse(db, entry, 409, 'Bucket balance cannot go below zero');
  await expect(
    store.redo(entry.id).createTransaction(spend('70')),
  ).rejects.toThrow();
  expect(await store.refusedChanges()).toHaveLength(1);
  expect(await waiting(db)).toEqual([]);
});

it('refusesAsDependantsTheChangesThatNameOneTheFreshCopyRefuses', async () => {
  await store.pull('u1');
  const bucket = await queue(db, 'createBucket', [
    { id: 'B', accountId: 'gone', name: 'Boat', currentAmount: '0' },
  ]);
  const goal = await queue(db, 'createGoal', [
    { id: 'G', bucketId: 'B', goalAmount: '9', goalObjective: null },
  ]);
  await store.pull('u1');
  expect(await refused(db)).toMatchObject([
    { id: bucket.id },
    { id: goal.id, status: null, reason: `depends on ${bucket.id}` },
  ]);
});

it('showsWhyAnAutomaticOccurrenceIsStillDue', async () => {
  snapshot = {
    ...base(),
    recurring: [{ ...autoRent, pendingReason: 'Bucket balance too low' }],
  };
  await store.pull('u1');
  expect(await store.dueOccurrences()).toMatchObject([
    {
      recurringId: RENT,
      dueOn: '2026-12-01',
      reason: 'Bucket balance too low',
    },
  ]);
  // The snapshot said it all.
  expect(sent.map((call) => call.path)).toEqual(['/v1/snapshot']);
});

it('asksTheDueListWhyWhenTheSnapshotDoesNotSay', async () => {
  snapshot = { ...base(), recurring: [autoRent] };
  due = [
    {
      recurringId: RENT,
      name: 'Rent',
      dueOn: '2026-12-01',
      reason: 'Bucket balance too low',
    },
  ];
  await store.pull('u1');
  expect(await store.dueOccurrences()).toMatchObject([
    { recurringId: RENT, reason: 'Bucket balance too low' },
  ]);
});

it('listsNoAutomaticOccurrenceTheServerHasNotRefused', async () => {
  snapshot = { ...base(), recurring: [autoRent] };
  await store.pull('u1');
  expect(await store.dueOccurrences()).toEqual([]);
  // Nothing due is AUTO and late, so there is nothing to ask.
  snapshot = { ...base(), recurring: [{ ...autoRent, nextOn: '2027-01-01' }] };
  sent = [];
  await store.pull('u1');
  expect(sent.map((call) => call.path)).toEqual(['/v1/snapshot']);
});
