// @vitest-environment node
import '../local/node-page';
import { describe, expect, it } from 'vitest';
import type { Db } from '@/lib/local/db';
import { openNodeDb } from '@/lib/local/node-db';
import { memoryPhotoFiles, type PhotoFiles } from '@/lib/local/photo-files';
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
import { OUTBOX_META } from '@/lib/store/outbox';
import { openServerStore } from '@/lib/store/server';
import type { WealthStore } from '@/lib/store/types';
import { buildHistory, daysFrom, jpeg, spendGoals } from './device';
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
  // Where a move finds the photos' bytes, and where it copies them.
  const files = { device: memoryPhotoFiles(), server: memoryPhotoFiles() };
  return { db, store, files };
}

async function withHistory() {
  const local = await device();
  const ids = await buildHistory(
    local.store,
    local.db,
    local.files.device,
    TODAY,
  );
  return { ...local, ids };
}

// A server store as a device opens one for the fake server, signed in.
async function serverFor(
  send: Parameters<typeof openServerStore>[1],
  files: PhotoFiles,
  db?: Db,
) {
  return openServerStore(db ?? openNodeDb(), send, today, files);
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
      assets: 0,
      buckets: 1,
      goals: 0,
      completed: 0,
      photos: 0,
      photosMissing: 0,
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

  it('replaysAGoalsExpenseAsItsCompletionWhereItHappened', async () => {
    const { db, store, files } = await device();
    const [a, b] = [uuidv7(), uuidv7()];
    for (const id of [a, b])
      await store.createAccount({
        id,
        name: id === a ? 'A' : 'B',
        type: 'SAVINGS',
        currentAmount: '0',
      });
    const { camera, concert, bike, phone, lamp, sofa } = await spendGoals(
      store,
      files.device,
      TODAY,
      a,
      b,
    );
    const { steps } = planMove(await readData(db), TODAY);
    const at = (call: string, ...args: unknown[]) => {
      const index = steps.findIndex(
        (step) =>
          step.call === call &&
          args.every(
            (arg, i) =>
              step.args[i] === arg ||
              (step.args[i] as { id?: string })?.id === arg,
          ),
      );
      expect(index, `${call} ${args.join(' ')}`).not.toBe(-1);
      return index;
    };

    // Under the name its bucket had then, before the bucket moved, and
    // archived after everything.
    const spent = at('completeGoal', camera.goal);
    expect(steps[spent].args[1]).toEqual({
      completedOn: day(-35),
      expense: {
        id: camera.spent,
        amount: '750.00',
        category: 'HOUSE',
        description: 'Camera',
      },
    });
    expect(spent).toBeLessThan(at('updateBucket', camera.bucket));
    expect(at('updateBucket', camera.bucket)).toBeLessThan(
      at('archiveBucket', camera.bucket),
    );
    // Without an expense: only the date, and before archiving.
    const recorded = at('completeGoal', concert.goal);
    expect(steps[recorded].args[1]).toEqual({ completedOn: day(-33) });
    expect(recorded).toBeLessThan(at('archiveBucket', concert.bucket));
    // A reversal from History follows the completion it reversed.
    expect(at('reverseTransaction', bike.spent)).toBeGreaterThan(
      at('completeGoal', bike.goal),
    );
    // Spent, reopened and spent again: the first expense is a plain one.
    expect(at('createTransaction', phone.returned)).toBeLessThan(
      at('reverseTransaction', phone.returned),
    );
    expect(at('reverseTransaction', phone.returned)).toBeLessThan(
      at('completeGoal', phone.goal),
    );
    // A deleted goal leaves its expense, and nothing else of it.
    at('createTransaction', lamp.spent);
    expect(JSON.stringify(steps)).not.toContain(lamp.goal);
    expect(JSON.stringify(steps)).not.toContain(lamp.photo);

    expect(
      steps
        .filter((step) => step.call === 'createGoalPhoto')
        .map((step) => step.args),
    ).toEqual([
      ...camera.photos.map((id) => [camera.goal, { id }]),
      [sofa.goal, { id: sofa.photo }],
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
    const server = await serverFor(fake.send, local.files.server);
    const prepared = await prepareMove(
      local.db,
      server,
      'server-user',
      TODAY,
      local.files,
    );
    expect(prepared.done).toBe(0);
    expect(prepared.preview).toMatchObject({
      accounts: 2,
      buckets: 9,
      goals: 6,
      completed: 4,
      photos: 3,
      photosMissing: 0,
      recurrings: 2,
      assets: 2,
      valuations: 2,
    });

    expect(await runMove(local.db, server, prepared, local.files)).toEqual([]);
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

    // Achieved as on the device; only the versions are the server's own.
    const achieved = async (store: WealthStore) =>
      (await store.completedGoals()).map(
        ({ version: _version, ...goal }) => goal,
      );
    expect(await achieved(fake.store)).toEqual(await achieved(local.store));
    // The photos of live goals, byte for byte.
    const { camera, sofa } = local.ids.spent;
    expect(fake.photos).toEqual(
      new Map([...camera.photos, sofa.photo].map((id) => [id, jpeg(id)])),
    );

    // Another device sees the same.
    const other = await serverFor(fake.send, local.files.server);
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
    const { userId: _, ...dashboard } = await other.dashboard();
    const { userId: __, ...expected } = await local.store.dashboard();
    expect(dashboard).toEqual(expected);
    expect(await achieved(other)).toEqual(await achieved(local.store));
    // What each value is made of too, with the server's own versions.
    const invested = async (store: WealthStore) => ({
      assets: (await store.assets()).map(({ version: _v, ...item }) => item),
      valuations: (await store.valuations(local.ids.broker)).map(
        ({ version: _v, ...item }) => item,
      ),
    });
    const before = await invested(local.store);
    expect(before.valuations).toMatchObject([
      { value: 560.4, lines: [{ value: 450.2 }, { value: 60.15 }] },
      { value: 520, lines: [] },
    ]);
    expect(await invested(fake.store)).toEqual(before);
    expect(await invested(other)).toEqual(before);
  });

  it('sendsAssetsAfterAccountsAndBeforeTheValuationsThatNameThem', async () => {
    const local = await withHistory();
    const { steps } = planMove(await readData(local.db), TODAY);
    const calls = steps.map((step) => step.call);
    expect(calls.lastIndexOf('createAccount')).toBeLessThan(
      calls.indexOf('createAsset'),
    );
    expect(calls.lastIndexOf('createAsset')).toBeLessThan(
      calls.indexOf('createValuation'),
    );
  });

  it('movesCategoriesChangedAfterwards', async () => {
    const local = await withHistory();
    const { transactions } = await readData(local.db);
    // Every kind: a reversed movement, its reversal, what a recurring
    // recorded and what a spent goal did.
    const category = ['FUEL', 'GROCERIES', 'TRAVEL', 'GIFTS'];
    for (const [index, row] of transactions.entries())
      if (!row.reversalOf)
        await local.store.updateTransaction(row.id, {
          category: category[index % category.length],
        });
    const fake = await fakeServer(today);
    const server = await serverFor(fake.send, local.files.server);
    const prepared = await prepareMove(
      local.db,
      server,
      'server-user',
      TODAY,
      local.files,
    );
    expect(await runMove(local.db, server, prepared, local.files)).toEqual([]);
    const byPlace = async (db: Db) =>
      (await readData(db)).transactions
        .filter((row) => !row.reversalOf)
        .map((row) => `${row.occurredAt} ${row.amount} ${row.category}`)
        .sort();
    expect(await byPlace(fake.db)).toEqual(await byPlace(local.db));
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
    const first = await serverFor(fake.send, local.files.server, db);
    const prepared = await prepareMove(
      local.db,
      first,
      'server-user',
      TODAY,
      local.files,
    );
    const total = prepared.steps.length;
    await expect(
      runMove(local.db, first, prepared, local.files, undefined, 10),
    ).rejects.toThrow('app died');
    expect(fake.writes()).toEqual([]);

    // Opened again, it goes on from the batch that died, and the server
    // stops answering halfway through the sending.
    dieAt = Infinity;
    fake.state.failAfter = Math.floor(total / 2);
    const second = await serverFor(fake.send, local.files.server, db);
    const resumed = await prepareMove(
      local.db,
      second,
      'server-user',
      TODAY,
      local.files,
    );
    expect(resumed.done).toBe(20);
    await expect(
      runMove(local.db, second, resumed, local.files),
    ).rejects.toBeInstanceOf(MoveInterrupted);
    expect(fake.writes()).toHaveLength(Math.floor(total / 2));

    fake.state.failAfter = Infinity;
    const third = await serverFor(fake.send, local.files.server, db);
    const last = await prepareMove(
      local.db,
      third,
      'server-user',
      TODAY,
      local.files,
    );
    expect(await runMove(local.db, third, last, local.files)).toEqual([]);

    const sent = fake.writes().map((item) => JSON.stringify(item));
    expect(sent).toHaveLength(total);
    expect(new Set(sent).size).toBe(total);
    expect(
      differences(await readData(local.db), await readData(fake.db)),
    ).toEqual([]);
    // Done: a later look at the server finds no move under way, and data.
    await expect(
      prepareMove(local.db, third, 'server-user', TODAY, local.files),
    ).rejects.toMatchObject({ reason: 'notEmpty' });
  });

  it('leavesOutAPhotoWhoseBytesAreGone', async () => {
    const local = await withHistory();
    const { camera, sofa } = local.ids.spent;
    const [gone, kept] = camera.photos;
    await local.files.device.keep([kept, sofa.photo]);
    const fake = await fakeServer(today);
    const server = await serverFor(fake.send, local.files.server);
    const prepared = await prepareMove(
      local.db,
      server,
      'server-user',
      TODAY,
      local.files,
    );
    expect(prepared.preview).toMatchObject({ photos: 2, photosMissing: 1 });
    expect(await runMove(local.db, server, prepared, local.files)).toEqual([]);
    expect([...fake.photos.keys()].sort()).toEqual([kept, sofa.photo].sort());
    // The device still names it: a move changes nothing there.
    expect((await readData(local.db)).photos.map((row) => row.id)).toContain(
      gone,
    );
  });

  // The app dies once the plan is stored, and the copied bytes no change
  // names yet are deleted when it opens. One photo has since lost its file.
  it('copiesTheBytesAgainWhenResumed', async () => {
    const local = await withHistory();
    const { camera, sofa } = local.ids.spent;
    const [lost, kept] = camera.photos;
    const fake = await fakeServer(today);
    const inner = openNodeDb();
    let batches = 0;
    const db: Db = {
      ...inner,
      transaction: (fn) =>
        inner.transaction(async (tx) => {
          const result = await fn(tx);
          const [{ queued }] = await tx.query<{ queued: number }>(
            'SELECT COUNT(*) AS queued FROM outbox',
          );
          if (queued > 0 && ++batches === 2) throw new Error('app died');
          return result;
        }),
    };
    const first = await serverFor(fake.send, local.files.server, db);
    const prepared = await prepareMove(
      local.db,
      first,
      'server-user',
      TODAY,
      local.files,
    );
    await expect(
      runMove(local.db, first, prepared, local.files, undefined, 10),
    ).rejects.toThrow('app died');
    expect(await local.files.server.get(kept)).toBe(jpeg(kept));

    await local.files.server.keep([]);
    await local.files.device.keep([kept, sofa.photo]);
    const second = await serverFor(fake.send, local.files.server, db);
    const resumed = await prepareMove(
      local.db,
      second,
      'server-user',
      TODAY,
      local.files,
    );
    expect(resumed.done).toBe(10);
    // The stored plan still names the photo that is gone.
    expect(JSON.stringify(resumed.steps)).toContain(lost);
    expect(await runMove(local.db, second, resumed, local.files)).toEqual([]);
    expect([...fake.photos.keys()].sort()).toEqual([kept, sofa.photo].sort());
  });

  // As the version before goal completions stored it: the plan and the count
  // under meta, and no step it did not know.
  it('resumesAPlanStoredByThePreviousVersion', async () => {
    const local = await device();
    const main = uuidv7();
    await local.store.createAccount({
      id: main,
      name: 'Main',
      type: 'SAVINGS',
      currentAmount: '100',
    });
    const { id: car } = await local.store.createBucket({
      accountId: main,
      name: 'Car',
      currentAmount: '0',
    });
    const goal = uuidv7();
    await local.store.createGoal({
      id: goal,
      bucketId: car,
      goalAmount: '50',
      goalObjective: null,
    });
    const steps = [
      {
        call: 'createAccount',
        args: [
          { id: main, name: 'Main', type: 'SAVINGS', currentAmount: '100.00' },
        ],
      },
      {
        call: 'createBucket',
        args: [
          { id: car, accountId: main, name: 'Car', currentAmount: '0.00' },
        ],
      },
      {
        call: 'createGoal',
        args: [
          { id: goal, bucketId: car, goalAmount: '50.00', goalObjective: null },
        ],
      },
    ] as const;
    const fake = await fakeServer(today);
    const server = await serverFor(fake.send, local.files.server);
    await server.pull('server-user');
    await server.writeAll(
      [{ call: 'createAccount', args: [...steps[0].args] }],
      async (tx) => {
        for (const [key, value] of [
          [`${OUTBOX_META}move-plan`, JSON.stringify(steps)],
          [`${OUTBOX_META}move-done`, '1'],
        ])
          await tx.run('INSERT INTO meta (key, value) VALUES (?, ?)', [
            key,
            value,
          ]);
      },
    );

    const resumed = await prepareMove(
      local.db,
      server,
      'server-user',
      TODAY,
      local.files,
    );
    expect(resumed).toMatchObject({ done: 1, steps });
    expect(await runMove(local.db, server, resumed, local.files)).toEqual([]);
    expect(fake.writes()).toHaveLength(3);
  });

  // Everything is queued, then the device changes before the sending ends.
  // Opened again, the move goes on and reports the change instead of
  // refusing at the preview, so the person can still take the server.
  it('aMoveQueuedInFullFinishesAndReportsWhatDiffers', async () => {
    const local = await withHistory();
    const fake = await fakeServer(today);
    const db = openNodeDb();
    const first = await serverFor(fake.send, local.files.server, db);
    const prepared = await prepareMove(
      local.db,
      first,
      'server-user',
      TODAY,
      local.files,
    );
    // The last change is not sent; the ones that wait for an id from the
    // server went before it.
    fake.state.failAfter = prepared.steps.length - 1;
    await expect(
      runMove(local.db, first, prepared, local.files),
    ).rejects.toBeInstanceOf(MoveInterrupted);
    await local.store.createTransaction({
      ...none,
      fromAccountId: local.ids.main,
      transactionAmount: '1.00',
      category: 'OTHER',
      occurredAt: TODAY,
      description: 'After the plan',
    });

    fake.state.failAfter = Infinity;
    const second = await serverFor(fake.send, local.files.server, db);
    const resumed = await prepareMove(
      local.db,
      second,
      'server-user',
      TODAY,
      local.files,
    );
    expect(resumed.done).toBe(resumed.steps.length);
    const left = await runMove(local.db, second, resumed, local.files);
    expect(left).toContainEqual(expect.stringContaining('After the plan'));

    // Taken as it is: the plan is forgotten, and the account holds data.
    await finishMove(second);
    await expect(
      prepareMove(local.db, second, 'server-user', TODAY, local.files),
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
    const server = await serverFor(fake.send, local.files.server);
    await expect(
      prepareMove(local.db, server, 'server-user', TODAY, local.files),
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
    const server = await serverFor(fake.send, local.files.server);
    await expect(
      prepareMove(local.db, server, 'server-user', TODAY, local.files),
    ).rejects.toMatchObject({ reason: 'differs' });
    expect(fake.writes()).toEqual([]);
  });
});
