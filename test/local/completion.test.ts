// @vitest-environment node
import './node-page';
import { beforeEach, describe, expect, it } from 'vitest';
import { isApiError } from '@/lib/api';
import { setLanguage } from '@/lib/i18n';
import type { Db } from '@/lib/local/db';
import { openNodeDb } from '@/lib/local/node-db';
import { uuidv7 } from '@/lib/local/schema';
import { openLocalStore, type LocalStore } from '@/lib/local/store';
import type { Completion } from '@/lib/types';
import { drift } from './drift';

/*
 * What test/scenarios/goals-completion.json cannot say: versions raised as
 * the server raises them, the device that recorded the expense, photos, and
 * records deleted and made again.
 */

const TODAY = '2026-12-03';
const UNKNOWN = '0190a1b2-0000-7000-8000-000000000000';

let db: Db;
let store: LocalStore;
let main: string;
let car: string;
let goal: string;

const makeGoal = (id: string) =>
  store.createGoal({
    id,
    bucketId: car,
    goalAmount: '100',
    goalObjective: null,
  });

// A server copy, whose records start at version 0.
beforeEach(async () => {
  setLanguage('en');
  db = openNodeDb();
  store = await openLocalStore(db, () => TODAY);
  await db.run("INSERT INTO meta (key, value) VALUES ('copy_user_id', 'u1')");
  [main, car, goal] = [uuidv7(), uuidv7(), uuidv7()];
  await store.createAccount({
    id: main,
    name: 'Main',
    type: 'SAVINGS',
    currentAmount: '500',
  });
  await store.createBucket({
    id: car,
    accountId: main,
    name: 'Car',
    currentAmount: '100',
  });
  await makeGoal(goal);
});

const spend = (
  more: Partial<NonNullable<Completion['expense']>> = {},
): Completion => ({
  completedOn: '2026-12-01',
  expense: { amount: '40', category: 'CAR', ...more },
});

const refusal = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error('expected a refusal');
    },
    (error: unknown) => {
      if (!isApiError(error)) throw error;
      return [error.status, error.message];
    },
  );

// The versions of the account, the bucket and the goal.
const versions = async () => {
  const [row] = await db.query<Record<string, number>>(
    `SELECT (SELECT version FROM accounts WHERE id = ?) AS account,
       (SELECT version FROM buckets WHERE id = ?) AS bucket,
       (SELECT version FROM goals WHERE id = ?) AS goal`,
    [main, car, goal],
  );
  return [row.account, row.bucket, row.goal];
};

describe('completing and reopening', () => {
  it('raises the goal by one each time, with the balances it moves', async () => {
    const id = uuidv7();
    await store.completeGoal(goal, spend({ id }));
    expect(await versions()).toEqual([1, 1, 1]);
    await store.completeGoal(goal, spend({ id }));
    expect(await versions()).toEqual([1, 1, 1]);
    await store.reopenGoal(goal);
    expect(await versions()).toEqual([2, 2, 2]);
    await store.reopenGoal(goal);
    expect(await versions()).toEqual([2, 2, 2]);
    await store.completeGoal(goal, { completedOn: TODAY });
    expect(await versions()).toEqual([2, 2, 3]);
    expect((await store.completedGoals())[0].version).toBe(3);
    expect(await drift(db)).toEqual([]);
  });

  it('names no version in local mode', async () => {
    await db.run('UPDATE goals SET version = NULL');
    await store.completeGoal(goal, spend());
    expect((await store.completedGoals())[0]).not.toHaveProperty('version');
  });

  it('records the expense and its reversal on this device', async () => {
    await store.completeGoal(goal, spend());
    await store.reopenGoal(goal, { on: '2026-12-02' });
    const { id: device } = await store.register();
    const { content } = await store.transactions(0);
    expect(content).toMatchObject([
      { type: 'INCOME', occurredAt: '2026-12-02', deviceId: device },
      { type: 'EXPENSE', description: 'Car', deviceId: device },
    ]);
  });

  it('changes nothing when refused', async () => {
    const before = await store.dashboard();
    expect(
      await refusal(store.completeGoal(goal, spend({ amount: '101' }))),
    ).toEqual([400, 'A bucket cannot go below zero.']);
    expect(
      await refusal(
        store.completeGoal(goal, spend({ description: 'x'.repeat(256) })),
      ),
    ).toEqual([400, 'Keep it to 255 characters.']);
    expect(await store.dashboard()).toEqual(before);
    expect(await versions()).toEqual([0, 0, 0]);
    await store.completeGoal(goal, spend());
    expect(await refusal(store.completeGoal(goal, spend()))).toEqual([
      409,
      'This goal is already marked as spent.',
    ]);
  });

  it('answers a stale edit with the completion', async () => {
    const id = uuidv7();
    await store.completeGoal(goal, spend({ id }));
    const error = await store
      .updateGoal(goal, { goalAmount: '1', version: 0 })
      .catch((thrown: unknown) => thrown);
    expect(isApiError(error, 409) && error.problem).toMatchObject({
      completedOn: '2026-12-01',
      spentTransactionId: id,
      version: 1,
    });
  });
});

describe('photos', () => {
  it('are listed oldest first and raise no version', async () => {
    const [older, newer] = [uuidv7(), uuidv7()];
    await store.createGoalPhoto(goal, { id: newer });
    await store.createGoalPhoto(goal, { id: older });
    await db.run(
      "UPDATE goal_photos SET created_at = '2020-01-01T10:00:00Z' WHERE id = ?",
      [older],
    );
    expect(await versions()).toEqual([0, 0, 0]);
    await store.completeGoal(goal, { completedOn: TODAY });
    expect((await store.completedGoals())[0].photos).toEqual([older, newer]);
  });

  it('are ten at most, and the same one again changes nothing', async () => {
    const ids = Array.from({ length: 10 }, uuidv7);
    for (const id of ids) await store.createGoalPhoto(goal, { id });
    await store.createGoalPhoto(goal, { id: ids[0] });
    expect(await refusal(store.createGoalPhoto(goal, {}))).toEqual([
      409,
      'A goal can have at most 10 photos.',
    ]);
    await store.deleteGoalPhoto(goal, ids[0]);
    await store.createGoalPhoto(goal, { id: ids[0] });
    await store.completeGoal(goal, { completedOn: TODAY });
    const [{ photos }] = await store.completedGoals();
    expect([...photos].sort()).toEqual([...ids].sort());
  });

  it('are refused for a goal not there, and found only on their own', async () => {
    const photo = uuidv7();
    const other = uuidv7();
    await makeGoal(other);
    await store.createGoalPhoto(goal, { id: photo });
    expect(await refusal(store.createGoalPhoto(UNKNOWN, {}))).toEqual([
      404,
      'Goal not found.',
    ]);
    expect(
      (await refusal(store.createGoalPhoto(other, { id: photo })))[0],
    ).toBe(409);
    expect(await refusal(store.deleteGoalPhoto(other, photo))).toEqual([
      404,
      'Photo not found.',
    ]);
    expect(await refusal(store.deleteGoalPhoto(UNKNOWN, photo))).toEqual([
      404,
      'Goal not found.',
    ]);
    await store.deleteGoalPhoto(goal, photo);
    expect((await refusal(store.deleteGoalPhoto(goal, photo)))[0]).toBe(404);
  });
});

it('deletes a goal with its photos, keeps the expense, and can make it again', async () => {
  await store.createGoalPhoto(goal, {});
  await store.completeGoal(goal, spend());
  await store.deleteGoal(goal);
  expect(await store.completedGoals()).toEqual([]);
  expect(
    await db.query('SELECT id FROM goal_photos WHERE deleted_at IS NULL'),
  ).toEqual([]);
  expect((await store.transactions(0)).totalElements).toBe(1);

  await makeGoal(goal);
  const [{ buckets }] = (await store.dashboard()).accounts;
  expect(buckets[0].goals).toHaveLength(1);
  expect(await store.completedGoals()).toEqual([]);
  expect(await drift(db)).toEqual([]);
});
