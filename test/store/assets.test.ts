// @vitest-environment node
import '../local/node-page';
import { beforeEach, expect, it } from 'vitest';
import { ApiError, isApiError, Unreachable, type request } from '@/lib/api';
import type { Db } from '@/lib/local/db';
import { uuidv7 } from '@/lib/local/schema';
import { openNodeDb } from '@/lib/local/node-db';
import { refused, waiting } from '@/lib/store/outbox';
import { openServerStore, type ServerStore } from '@/lib/store/server';
import type { ValuationInput } from '@/lib/types';
import { fakeServer, type Sent } from '../move/fake-server';

/*
 * Assets and corrected values in server mode: made offline, sent in the order
 * they depend on each other, and refused when another device came first.
 */

const TODAY = '2026-12-05';
const today = () => TODAY;
const [WORLD, CASH, VALUE] = [uuidv7(), uuidv7(), uuidv7()];

let fake: Awaited<ReturnType<typeof fakeServer>>;
let online: boolean;
let refuseWith: (call: Sent) => unknown;
let db: Db;
let store: ServerStore;
let broker: string;

const open = async () => {
  const send = (async (path: string, body?: object, method?: string) => {
    if (!online) throw new Unreachable('down');
    const failure = refuseWith({ method: method ?? 'GET', path, body });
    if (failure) throw failure;
    return fake.send(path, body, method);
  }) as typeof request;
  const opened = openNodeDb();
  const device = await openServerStore(opened, send, today);
  await device.pull('server-user');
  return { opened, device };
};

beforeEach(async () => {
  online = true;
  refuseWith = () => undefined;
  fake = await fakeServer(today);
  await fake.store.createAccount({
    name: 'Broker',
    type: 'INVESTMENT',
    currentAmount: '100',
  });
  broker = (await fake.store.dashboard()).accounts[0].id;
  ({ opened: db, device: store } = await open());
});

const value = (more: Partial<ValuationInput> = {}): ValuationInput => ({
  id: VALUE,
  value: '120.00',
  valuedAt: TODAY,
  ...more,
});
const worth = (amount: string, assetId = WORLD) => ({ assetId, value: amount });
const seen = async (of: Pick<ServerStore, 'valuations'>) =>
  (await of.valuations(broker)).map((item) => [
    item.value,
    item.lines.map((line) => [line.assetId, line.value]),
  ]);
const writes = () =>
  fake
    .writes()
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

// Two assets, a value made of one, and the value corrected to hold both.
async function offlineWork() {
  await store.createAsset({ id: WORLD, name: 'World', assetClass: 'FUND' });
  await store.createValuation(broker, value({ lines: [worth('100.10')] }));
  await store.createAsset({ id: CASH, name: 'Cash', assetClass: 'CASH' });
  await store.updateAsset(WORLD, { name: 'World index' });
  await store.updateValuation(broker, VALUE, {
    value: '130.00',
    lines: [worth('100.10'), worth('29.90', CASH)],
  });
}

it('showsItAllOfflineAndSendsItInOrder', async () => {
  online = false;
  await offlineWork();
  const expected = [
    [
      130,
      [
        [WORLD, 100.1],
        [CASH, 29.9],
      ],
    ],
  ];
  expect(await seen(store)).toEqual(expected);
  expect((await store.dashboard()).accounts[0].marketValue).toBe(130);
  expect(await store.sync()).toEqual({ waiting: 5, refused: 0, offline: true });

  await reconnect();
  expect(await store.sync()).toEqual(done);
  expect(writes()).toEqual([
    'POST /assets',
    'POST /accounts/:id/valuations',
    'POST /assets',
    'PATCH /assets/:id',
    'PATCH /accounts/:id/valuations/:id',
  ]);
  expect(await seen(fake.store)).toEqual(expected);
  expect(await seen(store)).toEqual(expected);
  expect((await fake.store.assets()).map((item) => item.name)).toEqual([
    'Cash',
    'World index',
  ]);
  // Another device sees the same after a pull.
  const { device } = await open();
  expect(await seen(device)).toEqual(expected);
  expect(await device.assets()).toEqual(await store.assets());
});

it('sendsTheVersionSeenAndTheOneItsOwnChangeMakes', async () => {
  await store.createValuation(broker, value());
  await store.sync();
  online = false;
  await store.updateValuation(broker, VALUE, { value: '121.00' });
  await store.updateValuation(broker, VALUE, { value: '122.00' });
  const bodies = (await waiting(db)).map((entry) => entry.args[2]);
  expect(bodies).toEqual([
    { value: '121.00', version: 0 },
    { value: '122.00', version: 1 },
  ]);
  await reconnect();
  expect(await store.sync()).toEqual(done);
  expect(await seen(fake.store)).toEqual([[122, []]]);
});

it('refusesWhatNamesAnAssetThatWasRefused', async () => {
  online = false;
  await offlineWork();
  await reconnect();
  refuseWith = ({ path, body }) =>
    path === '/assets' && (body as { id: string }).id === WORLD
      ? new ApiError(400, { detail: 'No' })
      : undefined;
  expect(await store.sync()).toMatchObject({ waiting: 0, refused: 4 });
  // Only the other asset, which names nothing refused, got through.
  expect(writes()).toEqual(['POST /assets']);
  const [asset, ...rest] = await refused(db);
  expect(asset).toMatchObject({ call: 'createAsset', reason: 'No' });
  expect(rest.map((entry) => entry.call)).toEqual([
    'createValuation',
    'updateAsset',
    'updateValuation',
  ]);
  for (const entry of rest) expect(entry.reason).toMatch(/^depends on /);
  // What nobody took is not shown as if it were recorded.
  expect(await seen(store)).toEqual([]);
});

it('listsACorrectionAnotherDeviceCameBefore', async () => {
  await store.createValuation(broker, value());
  await store.createAsset({ id: WORLD, name: 'World', assetClass: 'FUND' });
  await store.sync();
  online = false;
  await store.updateValuation(broker, VALUE, { value: '140.00' });
  await store.updateAsset(WORLD, { name: 'Mine' });
  await fake.store.updateValuation(broker, VALUE, {
    value: '150.00',
    lines: [worth('150.00')],
  });
  await fake.store.updateAsset(WORLD, { name: 'Theirs' });
  const [valuation] = await fake.store.valuations(broker);
  const [asset] = await fake.store.assets();
  // As the server answers a stale version: with the record.
  refuseWith = ({ method, path }) =>
    method !== 'PATCH'
      ? undefined
      : new ApiError(
          409,
          (path.startsWith('/assets') ? asset : valuation) as never,
        );
  await reconnect();
  expect(await store.sync()).toMatchObject({ waiting: 0, refused: 2 });
  expect(await refused(db)).toMatchObject([
    {
      call: 'updateValuation',
      reason: 'stale',
      current: { value: 150, lines: [{ assetId: WORLD, value: 150 }] },
    },
    { call: 'updateAsset', reason: 'stale', current: { name: 'Theirs' } },
  ]);
  // The screens go back to what the server holds.
  refuseWith = () => undefined;
  await store.pull('server-user');
  expect(await seen(store)).toEqual([[150, [[WORLD, 150]]]]);
  expect((await store.assets())[0].name).toBe('Theirs');
});

it('keepsACorrectionWaitingOverAPull', async () => {
  await store.createValuation(broker, value());
  await store.sync();
  refuseWith = ({ method }) =>
    method === 'PATCH' ? new Unreachable('down') : undefined;
  await store.updateValuation(broker, VALUE, { value: '125.00' });
  await store.sync();
  await store.pull('server-user');
  expect(await seen(store)).toEqual([[125, []]]);
  expect(await seen(fake.store)).toEqual([[120, []]]);
});

it('refusesAtOnceWhatTheServerWould', async () => {
  online = false;
  await store.createAsset({ id: WORLD, name: 'World', assetClass: 'FUND' });
  const status = (work: Promise<unknown>) =>
    work.then(
      () => 'taken',
      (error: unknown) => (isApiError(error) ? error.status : error),
    );
  const create = (more: Partial<ValuationInput>) =>
    status(store.createValuation(broker, value(more)));
  expect(await create({ lines: [worth('120.01')] })).toBe(400);
  expect(await create({ lines: [worth('1'), worth('2')] })).toBe(400);
  expect(await create({ lines: [worth('0')] })).toBe(400);
  expect(await create({ lines: [worth('1', CASH)] })).toBe(404);
  expect(await create({ lines: [worth('120.00')] })).toBe('taken');
  expect(
    await status(store.updateValuation(broker, VALUE, { value: '119.99' })),
  ).toBe(400);
  expect((await waiting(db)).map((entry) => entry.call)).toEqual([
    'createAsset',
    'createValuation',
  ]);
});
