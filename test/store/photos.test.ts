// @vitest-environment node
import '../local/node-page';
import { beforeEach, expect, it } from 'vitest';
import { ApiError, Unreachable, type request } from '@/lib/api';
import type { Db } from '@/lib/local/db';
import { openNodeDb } from '@/lib/local/node-db';
import { memoryPhotoFiles, type PhotoFiles } from '@/lib/local/photo-files';
import type { Snapshot } from '@/lib/local/snapshot';
import { refused, waiting } from '@/lib/store/outbox';
import { openServerStore, type ServerStore } from '@/lib/store/server';

// Spent goals and their photos through the outbox, against a fake server that
// keeps a photo by its id and answers a repeat as the first time.

const TODAY = '2026-12-05';
const ACCOUNT = '00000000-0000-4000-8000-000000000001';
const TRIP = '00000000-0000-4000-8000-000000000002';
const GOAL = '00000000-0000-4000-8000-000000000003';
const PHOTO = '00000000-0000-4000-8000-000000000004';

const base = () => ({
  accounts: [
    {
      id: ACCOUNT,
      version: 0,
      name: 'Main',
      type: 'SAVINGS',
      currentAmount: '100.00',
    },
  ],
  buckets: [
    {
      id: TRIP,
      version: 0,
      accountId: ACCOUNT,
      name: 'Trip',
      currentAmount: '60.00',
      archived: false,
    },
  ],
  goals: [
    {
      id: GOAL,
      version: 0,
      bucketId: TRIP,
      goalAmount: '50.00',
      goalObjective: null,
      completedOn: null as string | null,
      spentTransactionId: null as string | null,
    },
  ],
  goalPhotos: [] as { id: string; goalId: string; createdAt: string }[],
  transactions: [],
  valuations: [],
  recurring: [],
  skips: [],
});

type Sent = { path: string; body?: Record<string, unknown>; method?: string };
let sent: Sent[];
let snapshot: ReturnType<typeof base>;
let photos: Map<string, unknown>;
// down: no answer, nothing arrives. lost: it arrives, the answer does not.
let network: 'up' | 'down' | 'lost';
let refuseWith: (call: Sent) => unknown;
let db: Db;
let files: PhotoFiles;
let store: ServerStore;

const send = (async (path: string, body?: object, method?: string) => {
  const call = { path, body, method } as Sent;
  if (network === 'down') throw new Unreachable('down');
  sent.push(call);
  const failure = refuseWith(call);
  if (failure) throw failure;
  if (path === '/v1/snapshot') return structuredClone(snapshot) as Snapshot;
  if (path === `/goals/${GOAL}/photos` && method === 'POST') {
    const { id, data } = call.body as { id: string; data: string };
    if (!photos.has(id))
      snapshot.goalPhotos.push({
        id,
        goalId: GOAL,
        createdAt: '2026-12-05T10:00:00Z',
      });
    photos.set(id, data);
  }
  if (network === 'lost') throw new Unreachable('lost');
  return undefined;
}) as typeof request;

beforeEach(async () => {
  sent = [];
  snapshot = base();
  photos = new Map();
  network = 'up';
  refuseWith = () => undefined;
  db = openNodeDb();
  files = memoryPhotoFiles();
  store = await openServerStore(db, send, () => TODAY, files);
  await store.pull('u1');
  sent = [];
});

const writes = () =>
  sent.filter((call) => call.path !== '/v1/snapshot').map((call) => call.path);
const achieved = async () => (await store.completedGoals())[0];
const tripBalance = async () =>
  (await store.dashboard()).accounts[0].buckets[0].currentAmount;

it('queuesAPhotoOfflineWithoutItsBytesAndSendsItLater', async () => {
  network = 'down';
  await store.completeGoal(GOAL, { completedOn: TODAY });
  await files.put(PHOTO, 'BYTES');
  await store.createGoalPhoto(GOAL, { id: PHOTO });
  expect(await store.sync()).toEqual({ waiting: 2, refused: 0, offline: true });
  expect((await waiting(db))[1].args).toEqual([GOAL, { id: PHOTO }]);
  expect((await achieved()).photos).toEqual([PHOTO]);

  network = 'up';
  snapshot.goals[0].completedOn = TODAY;
  expect(await store.sync()).toEqual({
    waiting: 0,
    refused: 0,
    offline: false,
  });
  expect(photos.get(PHOTO)).toBe('BYTES');
  expect((await achieved()).photos).toEqual([PHOTO]);
});

it('sendsAPhotoAgainAfterALostAnswerAndKeepsItOnce', async () => {
  snapshot.goals[0].completedOn = TODAY;
  await store.pull('u1');
  sent = [];
  network = 'lost';
  await files.put(PHOTO, 'BYTES');
  await store.createGoalPhoto(GOAL, { id: PHOTO });
  expect(await store.sync()).toMatchObject({ waiting: 1, offline: true });

  // The snapshot already has the photo the outbox still holds.
  network = 'up';
  await store.pull('u1');
  expect(await store.outbox()).toEqual({ waiting: 1, refused: 0 });
  expect((await achieved()).photos).toEqual([PHOTO]);

  await store.sync();
  expect(await store.outbox()).toEqual({ waiting: 0, refused: 0 });
  expect(new Set(writes())).toEqual(new Set([`/goals/${GOAL}/photos`]));
  expect(writes().length).toBeGreaterThan(1);
  expect((await achieved()).photos).toEqual([PHOTO]);
});

it('refusesAPhotoWhoseBytesAreGoneAndSendsTheRest', async () => {
  network = 'down';
  await store.createGoalPhoto(GOAL, { id: PHOTO });
  await store.deleteGoalPhoto(GOAL, PHOTO);
  await store.updateBucket(TRIP, { name: 'Lisbon' });
  await store.sync();
  network = 'up';
  expect(await store.sync()).toEqual({
    waiting: 0,
    refused: 2,
    offline: false,
  });
  expect(writes()).toEqual([`/buckets/${TRIP}`]);
  const [create, remove] = await refused(db);
  expect(create).toMatchObject({ call: 'createGoalPhoto', status: 404 });
  expect(remove).toMatchObject({
    call: 'deleteGoalPhoto',
    status: null,
    reason: `depends on ${create.id}`,
  });
});

it('refusesWithACompletionWhatNamesItsExpense', async () => {
  network = 'down';
  await store.completeGoal(GOAL, {
    completedOn: TODAY,
    expense: { amount: '50.00', category: 'OTHER' },
  });
  expect(await tripBalance()).toBe(10);
  const [completion] = await waiting(db);
  const { expense } = completion.args[1] as { expense: { id: string } };
  await store.reverseTransaction(expense.id);
  await store.updateBucket(TRIP, { name: 'Lisbon' });
  await store.sync();

  network = 'up';
  refuseWith = (call) =>
    call.path.endsWith('/completion')
      ? new ApiError(409, { detail: 'Goal is already completed' })
      : undefined;
  await store.sync();
  expect(writes()).toEqual([`/goals/${GOAL}/completion`, `/buckets/${TRIP}`]);
  expect(await refused(db)).toMatchObject([
    { id: completion.id, status: 409 },
    { call: 'reverseTransaction', reason: `depends on ${completion.id}` },
  ]);
});

it('deletesThePhotoFilesOnSignOut', async () => {
  await files.put(PHOTO, 'BYTES');
  await store.clear();
  expect(await files.get(PHOTO)).toBeNull();
});

it('deletesThePhotoFilesWhenAnotherUserSignsInAndOnlyThen', async () => {
  await files.put(PHOTO, 'BYTES');
  await store.pull('u1');
  expect(await files.get(PHOTO)).toBe('BYTES');
  refuseWith = () => new Unreachable('down');
  await expect(store.pull('u2')).rejects.toBeInstanceOf(Unreachable);
  expect(await files.get(PHOTO)).toBe('BYTES');
  refuseWith = () => undefined;
  await store.pull('u2');
  expect(await files.get(PHOTO)).toBeNull();
});
