// @vitest-environment node
import '../local/node-page';
import { describe, expect, it } from 'vitest';
import type { Db } from '@/lib/local/db';
import { openNodeDb } from '@/lib/local/node-db';
import { uuidv7 } from '@/lib/local/schema';
import { openLocalStore } from '@/lib/local/store';
import {
  differences,
  finishMove,
  MoveInterrupted,
  MoveRefused,
  planMove,
  prepareMove,
  readData,
  runMove,
} from '@/lib/move';
import { openServerStore } from '@/lib/store/server';
import { buildHistory, daysFrom } from './device';
import { fakeServer } from './fake-server';

const TODAY = '2026-12-10';
const day = daysFrom(TODAY);
const today = () => TODAY;
const none: {
  fromAccountId: string | null;
  fromBucketId: string | null;
  toAccountId: string | null;
  toBucketId: string | null;
} = {
  fromAccountId: null,
  fromBucketId: null,
  toAccountId: null,
  toBucketId: null,
};

async function device() {
  const db = openNodeDb();
  const store = await openLocalStore(db, today);
  return { db, store };
}

async function withHistory() {
  const local = await device();
  const ids = await buildHistory(local.store, local.db, TODAY);
  return { ...local, ids };
}

// A server store as a device opens one for the fake server, signed in.
async function serverFor(send: Parameters<typeof openServerStore>[1], db?: Db) {
  return openServerStore(db ?? openNodeDb(), send, today);
}

describe('planMove', () => {
  it('replaysInDependencyOrderThenAsTheDeviceAcceptedIt', async () => {
    const { db, store } = await device();
    const main = uuidv7();
    await store.createAccount({
      id: main,
      name: 'Main',
      type: 'SAVINGS',
      currentAmount: '100',
    });
    const car = (
      await store.createBucket({
        accountId: main,
        name: 'Car',
        currentAmount: '0',
      })
    ).id;
    const funded = uuidv7();
    await store.createTransaction({
      id: funded,
      ...none,
      toBucketId: car,
      transactionAmount: '50',
      category: 'CAR',
      occurredAt: day(-1),
    });
    // Recorded after the money came in, dated before it.
    const spent = uuidv7();
    await store.createTransaction({
      id: spent,
      ...none,
      fromBucketId: car,
      transactionAmount: '50',
      category: 'CAR',
      occurredAt: day(-30),
    });
    const rent = uuidv7();
    await store.createRecurring({
      id: rent,
      name: 'Rent',
      ...none,
      fromAccountId: main,
      transactionAmount: '30',
      category: 'HOUSE',
      frequency: 'MONTHLY',
      day: 1,
      startsOn: '2026-10-01',
      endsOn: null,
      mode: 'AUTO',
    });
    await store.catchUpAuto();
    await store.archiveBucket(car);

    const { steps, preview } = planMove(await readData(db), TODAY);
    expect(steps.map((step) => step.call)).toEqual([
      'createAccount',
      'createBucket',
      'createRecurring',
      'createTransaction',
      'createTransaction',
      'confirmOccurrence',
      'confirmOccurrence',
      'confirmOccurrence',
      'archiveBucket',
      'updateRecurring',
    ]);
    expect(steps[0].args).toEqual([
      { id: main, name: 'Main', type: 'SAVINGS', currentAmount: '100.00' },
    ]);
    expect(steps[2].args[0]).toMatchObject({ id: rent, mode: 'CONFIRM' });
    expect(steps.slice(3, 5).map((step) => step.args[0])).toMatchObject([
      { id: funded, occurredAt: day(-1) },
      { id: spent, occurredAt: day(-30) },
    ]);
    expect(steps.slice(5, 8).map((step) => step.args)).toEqual(
      ['2026-10-01', '2026-11-01', '2026-12-01'].map((on) => [
        rent,
        { occurrenceOn: on, occurredAt: on, transactionAmount: '30.00' },
      ]),
    );
    expect(steps.at(-1)!.args).toEqual([rent, { mode: 'AUTO' }]);
    expect(preview).toEqual({
      accounts: 1,
      buckets: 1,
      goals: 0,
      recurrings: 1,
      movements: 5,
      valuations: 0,
      from: '2026-10-01',
      to: day(-1),
    });
  });

  it('movesABucketBetweenItsMovementsWhileItIsEmpty', async () => {
    const { db, store } = await device();
    const [a, b] = [uuidv7(), uuidv7()];
    for (const id of [a, b])
      await store.createAccount({
        id,
        name: id === a ? 'A' : 'B',
        type: 'SAVINGS',
        currentAmount: '0',
      });
    const bucket = (
      await store.createBucket({ accountId: a, name: 'X', currentAmount: '0' })
    ).id;
    const income = (amount: string) =>
      store.createTransaction({
        id: uuidv7(),
        ...none,
        toBucketId: bucket,
        transactionAmount: amount,
        category: 'OTHER',
        occurredAt: day(-5),
      });
    await income('10');
    await store.createTransaction({
      id: uuidv7(),
      ...none,
      fromBucketId: bucket,
      transactionAmount: '10',
      category: 'OTHER',
      occurredAt: day(-4),
    });
    await store.updateBucket(bucket, { accountId: b });
    await income('7');

    const { steps } = planMove(await readData(db), TODAY);
    expect(steps.map((step) => [step.call, ...step.args])).toMatchObject([
      ['createAccount', { id: a }],
      ['createAccount', { id: b }],
      ['createBucket', { id: bucket, accountId: a }],
      ['createTransaction', { toBucketId: bucket }],
      ['createTransaction', { fromBucketId: bucket }],
      ['updateBucket', bucket, { accountId: b }],
      ['createTransaction', { toBucketId: bucket }],
    ]);
  });

  it('refusesWhenABalanceIsNotWhatItsHistoryAddsUpTo', async () => {
    const { db } = await withHistory();
    const data = await readData(db);
    expect(() => planMove(data, TODAY)).not.toThrow();
    await db.run(
      "UPDATE accounts SET current_amount = current_amount + 1 WHERE name = 'Broker'",
    );
    let refusal: unknown;
    try {
      planMove(await readData(db), TODAY);
    } catch (error) {
      refusal = error;
    }
    expect(refusal).toBeInstanceOf(MoveRefused);
    expect(refusal).toMatchObject({
      reason: 'unbalanced',
      details: ['Broker'],
    });
  });
});

describe('a move into the fake server', () => {
  it('leavesTheServerHoldingWhatTheDeviceHolds', async () => {
    const local = await withHistory();
    const fake = await fakeServer(today);
    const server = await serverFor(fake.send);
    const prepared = await prepareMove(local.db, server, 'server-user', TODAY);
    expect(prepared.done).toBe(0);
    expect(prepared.preview).toMatchObject({
      accounts: 2,
      buckets: 3,
      goals: 1,
      recurrings: 2,
      valuations: 1,
    });

    expect(await runMove(local.db, server, prepared)).toEqual([]);
    const device = await readData(local.db);
    expect(differences(device, await readData(fake.db))).toEqual([]);
    // Ids are the device's, but for what a confirm or a reversal recorded.
    const kept = new Set(
      device.transactions
        .filter((row) => !row.reversalOf && !row.occurrenceOn)
        .map((row) => row.id),
    );
    const onServer = new Set(
      (await readData(fake.db)).transactions.map((row) => row.id),
    );
    for (const id of kept) expect(onServer.has(id)).toBe(true);

    // Another device sees the same.
    const other = await serverFor(fake.send);
    await other.pull('server-user');
    expect(
      await other.rehearse([], async (copy) =>
        differences(device, await readData(copy)),
      ),
    ).toEqual([]);
    expect(await other.dueOccurrences()).toEqual(
      await local.store.dueOccurrences(),
    );
    expect(await other.recurring()).toEqual(await local.store.recurring());
  });

  it('resumedAfterStoppingTwiceSendsNothingTwice', async () => {
    const local = await withHistory();
    const fake = await fakeServer(today);
    const inner = openNodeDb();
    // The app dies while it copies the third batch.
    let batches = 0;
    let dieAt = 3;
    const db: Db = {
      ...inner,
      transaction: (fn) =>
        inner.transaction(async (tx) => {
          const result = await fn(tx);
          const [{ queued }] = await tx.query<{ queued: number }>(
            'SELECT COUNT(*) AS queued FROM outbox',
          );
          if (queued > 0 && ++batches === dieAt) throw new Error('app died');
          return result;
        }),
    };
    const first = await serverFor(fake.send, db);
    const prepared = await prepareMove(local.db, first, 'server-user', TODAY);
    const total = prepared.steps.length;
    await expect(
      runMove(local.db, first, prepared, undefined, 10),
    ).rejects.toThrow('app died');
    expect(fake.writes()).toEqual([]);

    // Opened again, it goes on from the batch that died, and the server
    // stops answering halfway through the sending.
    dieAt = Infinity;
    fake.state.failAfter = Math.floor(total / 2);
    const second = await serverFor(fake.send, db);
    const resumed = await prepareMove(local.db, second, 'server-user', TODAY);
    expect(resumed.done).toBe(20);
    await expect(runMove(local.db, second, resumed)).rejects.toBeInstanceOf(
      MoveInterrupted,
    );
    expect(fake.writes()).toHaveLength(Math.floor(total / 2));

    fake.state.failAfter = Infinity;
    const third = await serverFor(fake.send, db);
    const last = await prepareMove(local.db, third, 'server-user', TODAY);
    expect(await runMove(local.db, third, last)).toEqual([]);

    const sent = fake.writes().map((item) => JSON.stringify(item));
    expect(sent).toHaveLength(total);
    expect(new Set(sent).size).toBe(total);
    expect(
      differences(await readData(local.db), await readData(fake.db)),
    ).toEqual([]);
    // Done: a later look at the server finds no move under way, and data.
    await expect(
      prepareMove(local.db, third, 'server-user', TODAY),
    ).rejects.toMatchObject({ reason: 'notEmpty' });
  });

  // Everything is queued, then the device changes before the sending ends.
  // Opened again, the move goes on and reports the change instead of
  // refusing at the preview, so the person can still take the server.
  it('aMoveQueuedInFullFinishesAndReportsWhatDiffers', async () => {
    const local = await withHistory();
    const fake = await fakeServer(today);
    const db = openNodeDb();
    const first = await serverFor(fake.send, db);
    const prepared = await prepareMove(local.db, first, 'server-user', TODAY);
    // The last change is not sent; the ones that wait for an id from the
    // server went before it.
    fake.state.failAfter = prepared.steps.length - 1;
    await expect(runMove(local.db, first, prepared)).rejects.toBeInstanceOf(
      MoveInterrupted,
    );
    await local.store.createTransaction({
      ...none,
      fromAccountId: local.ids.main,
      transactionAmount: '1.00',
      category: 'OTHER',
      occurredAt: TODAY,
      description: 'After the plan',
    });

    fake.state.failAfter = Infinity;
    const second = await serverFor(fake.send, db);
    const resumed = await prepareMove(local.db, second, 'server-user', TODAY);
    expect(resumed.done).toBe(resumed.steps.length);
    const left = await runMove(local.db, second, resumed);
    expect(left).toContainEqual(expect.stringContaining('After the plan'));

    // Taken as it is: the plan is forgotten, and the account holds data.
    await finishMove(second);
    await expect(
      prepareMove(local.db, second, 'server-user', TODAY),
    ).rejects.toMatchObject({ reason: 'notEmpty' });
  });

  it('refusesAServerAccountThatHoldsDataAndSendsNothing', async () => {
    const local = await withHistory();
    const fake = await fakeServer(today);
    await fake.store.createAccount({
      name: 'Elsewhere',
      type: 'SAVINGS',
      currentAmount: '1',
    });
    const server = await serverFor(fake.send);
    await expect(
      prepareMove(local.db, server, 'server-user', TODAY),
    ).rejects.toMatchObject({ reason: 'notEmpty' });
    expect(fake.writes()).toEqual([]);
    expect(await server.outbox()).toEqual({ waiting: 0, refused: 0 });
  });

  it('refusesBeforeSendingWhatTheServerWouldRefuse', async () => {
    const local = await device();
    const main = uuidv7();
    await local.store.createAccount({
      id: main,
      name: 'Main',
      type: 'SAVINGS',
      currentAmount: '0',
    });
    const rent = uuidv7();
    await local.store.createRecurring({
      id: rent,
      name: 'Rent',
      ...none,
      fromAccountId: main,
      transactionAmount: '30',
      category: 'HOUSE',
      frequency: 'MONTHLY',
      day: 1,
      startsOn: '2026-11-01',
      endsOn: null,
      mode: 'CONFIRM',
    });
    await local.store.confirmOccurrence(rent);
    // Its day changed after it recorded the 1st: the 1st is no longer on
    // its schedule.
    await local.store.updateRecurring(rent, { day: 15 });
    const fake = await fakeServer(today);
    const server = await serverFor(fake.send);
    await expect(
      prepareMove(local.db, server, 'server-user', TODAY),
    ).rejects.toMatchObject({ reason: 'differs' });
    expect(fake.writes()).toEqual([]);
  });
});
