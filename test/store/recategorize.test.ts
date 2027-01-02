// @vitest-environment node
import '../local/node-page';
import { beforeEach, expect, it } from 'vitest';
import { ApiError, Unreachable, type request } from '@/lib/api';
import type { Db } from '@/lib/local/db';
import { openNodeDb } from '@/lib/local/node-db';
import type { Snapshot } from '@/lib/local/snapshot';
import { openLocalStore, type LocalStore } from '@/lib/local/store';
import { refused, waiting } from '@/lib/store/outbox';
import { openServerStore, type ServerStore } from '@/lib/store/server';
import { snapshotOf } from '../local/snapshot-of';

/*
 * Changing a movement's category in server mode, over a server that is a
 * LocalStore. Like wealth-service, it gives what a confirm records an id of
 * its own and answers with it, and a repeated create keeps the category the
 * movement has by then.
 */

const TODAY = '2026-12-05';
const today = () => TODAY;
type Sent = { path: string; body?: object; method?: string };
let sent: Sent[];
let online: boolean;
// The server takes the next write but its answer is lost.
let loseAnswer: boolean;
let refuseWith: (call: Sent) => unknown;
let remote: LocalStore;
let db: Db;
let store: ServerStore;
let main: string;
let rent: string;

const spend = (category = 'OTHER') => ({
  fromAccountId: main,
  fromBucketId: null,
  toAccountId: null,
  toBucketId: null,
  transactionAmount: '12.50',
  category,
  occurredAt: TODAY,
});

beforeEach(async () => {
  sent = [];
  online = true;
  loseAnswer = false;
  refuseWith = () => undefined;
  const remoteDb = openNodeDb();
  remote = await openLocalStore(remoteDb, today);
  const route = async (path: string, body: never, method?: string) => {
    if (path === '/v1/snapshot')
      return (await snapshotOf(remoteDb)) as Snapshot;
    const [, head, id, tail] = path.replace('/v1', '').split('/');
    if (head === 'transactions' && method === 'PATCH')
      return remote.updateTransaction(id, body);
    if (tail === 'reversal') return remote.reverseTransaction(id, body);
    if (head === 'transactions') return remote.createTransaction(body);
    await remote.confirmOccurrence(id, body);
    return { id: (await remote.transactions(0)).content[0].transactionId };
  };
  const send = (async (path: string, body?: object, method?: string) => {
    if (!online) throw new Unreachable('down');
    const call = { path, body, method };
    sent.push(call);
    const failure = refuseWith(call);
    if (failure) throw failure;
    const answer = await route(path, body as never, method);
    if (loseAnswer && path !== '/v1/snapshot') {
      loseAnswer = false;
      throw new Unreachable('lost');
    }
    return answer;
  }) as typeof request;
  await remote.createAccount({
    name: 'Main',
    type: 'SAVINGS',
    currentAmount: '100',
  });
  main = (await remote.dashboard()).accounts[0].id;
  const { category: _, occurredAt: __, ...sides } = spend();
  await remote.createRecurring({
    ...sides,
    name: 'Rent',
    category: 'HOUSE',
    frequency: 'MONTHLY',
    day: 1,
    startsOn: '2026-12-01',
    endsOn: null,
    mode: 'CONFIRM',
  });
  rent = (await remote.recurring())[0].id;
  db = openNodeDb();
  store = await openServerStore(db, send, today);
  await store.pull('u1');
  sent = [];
});

const history = async (of: Pick<ServerStore, 'transactions'>) =>
  (await of.transactions(0)).content;
const writes = () =>
  sent
    .filter((call) => call.path !== '/v1/snapshot')
    .map(
      (call) => `${call.method} ${call.path.replace(/[0-9a-f-]{36}/g, ':id')}`,
    );
// Each change starts a round of its own; the one that found no server ends
// before the server is back.
const reconnect = async () => {
  await store.sync();
  online = true;
};
const done = { waiting: 0, refused: 0, offline: false };

it('showsTheChangeOfflineAndSendsItAfterTheCreateItFollows', async () => {
  online = false;
  await store.createTransaction(spend());
  const [{ transactionId: id }] = await history(store);
  await store.updateTransaction(id, { category: 'FUEL' });
  await store.updateTransaction(id, { category: 'GROCERIES' });
  expect((await history(store))[0].category).toBe('GROCERIES');
  expect(await store.sync()).toEqual({ waiting: 3, refused: 0, offline: true });

  await reconnect();
  expect(await store.sync()).toEqual(done);
  expect(writes()).toEqual([
    'POST /transactions',
    'PATCH /transactions/:id',
    'PATCH /transactions/:id',
  ]);
  expect(await history(remote)).toMatchObject([
    { transactionId: id, category: 'GROCERIES' },
  ]);
  expect((await history(store))[0].category).toBe('GROCERIES');
});

it('landsTheChangeWhenTheCreatesAnswerWasLost', async () => {
  online = false;
  await store.createTransaction(spend());
  const [{ transactionId: id }] = await history(store);
  await reconnect();
  loseAnswer = true;
  expect(await store.sync()).toMatchObject({ waiting: 1, offline: true });
  await store.updateTransaction(id, { category: 'FUEL' });
  expect(await store.sync()).toEqual(done);
  expect(await history(remote)).toMatchObject([{ category: 'FUEL' }]);
  expect(await history(remote)).toHaveLength(1);
});

it('refusesTheChangeWithTheCreateItFollows', async () => {
  online = false;
  await store.createTransaction(spend());
  const [{ transactionId: id }] = await history(store);
  await store.updateTransaction(id, { category: 'FUEL' });
  await reconnect();
  refuseWith = ({ method }) =>
    method === 'POST' ? new ApiError(409, { detail: 'No' }) : undefined;
  expect(await store.sync()).toMatchObject({ waiting: 0, refused: 2 });
  expect(writes()).toEqual(['POST /transactions']);
  const [create, change] = await refused(db);
  expect(change).toMatchObject({
    call: 'updateTransaction',
    reason: `depends on ${create.id}`,
  });
  expect(await history(store)).toEqual([]);
});

it('keepsTheChangeWaitingOverAPull', async () => {
  await store.createTransaction(spend());
  await store.sync();
  const [{ transactionId: id }] = await history(store);
  refuseWith = ({ method }) =>
    method === 'PATCH' ? new Unreachable('down') : undefined;
  await store.updateTransaction(id, { category: 'FUEL' });
  await store.sync();
  await store.pull('u1');
  expect((await history(store))[0].category).toBe('FUEL');
  expect((await history(remote))[0].category).toBe('OTHER');
});

it('takesTheLastChangeAndNeverCallsItStale', async () => {
  await store.createTransaction(spend());
  await store.sync();
  const [{ transactionId: id }] = await history(store);
  online = false;
  await store.updateTransaction(id, { category: 'FUEL' });
  // Another device changed it meanwhile.
  await remote.updateTransaction(id, { category: 'TRAVEL' });
  await reconnect();
  expect(await store.sync()).toEqual(done);
  expect((await history(remote))[0].category).toBe('FUEL');
});

it('reachesWhatAConfirmStillWaitingRecorded', async () => {
  online = false;
  await store.confirmOccurrence(rent);
  const [{ transactionId: ours }] = await history(store);
  await store.updateTransaction(ours, { category: 'UTILITIES' });
  await store.reverseTransaction(ours);
  await reconnect();
  expect(await store.sync()).toEqual(done);
  expect(writes()).toEqual([
    'POST /v1/recurring/:id/confirm',
    'PATCH /transactions/:id',
    'POST /transactions/:id/reversal',
  ]);
  const there = await history(remote);
  const original = there.find((item) => !item.reversalOf)!;
  expect(original).toMatchObject({ category: 'UTILITIES' });
  expect(original.transactionId).not.toBe(ours);
  expect(there).toHaveLength(2);
  expect(await history(store)).toHaveLength(2);
});

it('reachesItTooWhenTheConfirmsAnswerWasLost', async () => {
  online = false;
  await store.confirmOccurrence(rent);
  const [{ transactionId: ours }] = await history(store);
  await store.updateTransaction(ours, { category: 'UTILITIES' });
  await reconnect();
  loseAnswer = true;
  expect(await store.sync()).toMatchObject({ waiting: 2, offline: true });
  // The fresh copy already holds the occurrence, under the server's id.
  await store.pull('u1');
  const [theirs] = await history(remote);
  expect(await history(store)).toMatchObject([
    { transactionId: theirs.transactionId, category: 'UTILITIES' },
  ]);
  expect((await waiting(db))[1].args[0]).toBe(theirs.transactionId);
  expect(await store.sync()).toEqual(done);
  expect(await history(remote)).toMatchObject([{ category: 'UTILITIES' }]);
});
