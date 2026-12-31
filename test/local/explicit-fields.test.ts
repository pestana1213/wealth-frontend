// @vitest-environment node
import './node-page';
import { beforeEach, describe, expect, it } from 'vitest';
import { ApiError, isApiError } from '@/lib/api';
import { setLanguage } from '@/lib/i18n';
import type { Db } from '@/lib/local/db';
import { openNodeDb } from '@/lib/local/node-db';
import { uuidv7 } from '@/lib/local/schema';
import { openLocalStore, type LocalStore } from '@/lib/local/store';
import type { Movement } from '@/lib/movement';

/*
 * The optional fields F2 sends (client ids, explicit dates, expected
 * versions), held to wealth-service's rules for them (plan 3, S1 to S3), and
 * versions raised as the server's @Version would raise them.
 */

const TODAY = '2026-12-03';

beforeEach(() => setLanguage('en'));

const none = {
  fromAccountId: null,
  fromBucketId: null,
  toAccountId: null,
  toBucketId: null,
};
const movement = (more: Partial<Movement>): Movement => ({
  ...none,
  transactionAmount: '10.00',
  category: 'OTHER',
  occurredAt: '2026-11-01',
  ...more,
});

type Opened = { db: Db; store: LocalStore };

// Local mode: a database no server copy was ever pulled into.
async function local(): Promise<Opened> {
  const db = openNodeDb();
  return { db, store: await openLocalStore(db, () => TODAY) };
}

// Server mode: the copy of user u1's data.
async function serverCopy(): Promise<Opened> {
  const opened = await local();
  await opened.db.run(
    "INSERT INTO meta (key, value) VALUES ('copy_user_id', 'u1')",
  );
  return opened;
}

const refusal = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error('expected a refusal');
    },
    (error: unknown) => {
      if (!isApiError(error)) throw error;
      return error;
    },
  );
const status = async (promise: Promise<unknown>) =>
  (await refusal(promise)).status;

const count = async (db: Db, table: string) =>
  (
    await db.query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM ${table} WHERE deleted_at IS NULL`,
    )
  )[0].n;

const versionOf = async (db: Db, table: string, id: string) =>
  (
    await db.query<{ version: number | null }>(
      `SELECT version FROM ${table} WHERE id = ?`,
      [id],
    )
  )[0].version;

const balanceOf = async (db: Db, table: string, id: string) =>
  (
    await db.query<{ amount: number }>(
      `SELECT current_amount AS amount FROM ${table} WHERE id = ?`,
      [id],
    )
  )[0].amount;

// Two accounts, Main with buckets House (100) and Car (0), and Other.
async function places({ store }: Opened) {
  const main = uuidv7();
  const other = uuidv7();
  await store.createAccount({
    id: main,
    name: 'Main',
    type: 'SAVINGS',
    currentAmount: '500',
  });
  await store.createAccount({
    id: other,
    name: 'Other',
    type: 'INVESTMENT',
    currentAmount: '0',
  });
  const { id: house } = await store.createBucket({
    accountId: main,
    name: 'House',
    currentAmount: '100',
  });
  const { id: car } = await store.createBucket({
    accountId: main,
    name: 'Car',
    currentAmount: '0',
  });
  return { main, other, house, car };
}

// Rent, monthly on the 1st from October: due on Oct 1, Nov 1 and Dec 1.
async function rent({ store }: Opened, main: string, mode = 'CONFIRM') {
  const id = uuidv7();
  await store.createRecurring({
    id,
    name: 'Rent',
    ...none,
    fromAccountId: main,
    transactionAmount: '50',
    category: 'HOUSE',
    frequency: 'MONTHLY',
    day: 1,
    startsOn: '2026-10-01',
    endsOn: null,
    mode: mode as 'CONFIRM' | 'AUTO',
  });
  return id;
}

const nextOn = async (store: LocalStore, id: string) =>
  (await store.recurring()).find((item) => item.id === id)!.nextOn;

describe('client ids', () => {
  it('creates an account under the id given, once', async () => {
    const opened = await local();
    const id = uuidv7();
    const input = {
      id,
      name: ' Main ',
      type: 'SAVINGS' as const,
      currentAmount: '5',
    };
    await opened.store.createAccount(input);
    await opened.store.createAccount({ ...input, currentAmount: '5.00' });
    expect(await count(opened.db, 'accounts')).toBe(1);
    expect(await count(opened.db, 'balance_adjustments')).toBe(1);
    expect((await opened.store.dashboard()).accounts[0].id).toBe(id);
    expect(
      await status(opened.store.createAccount({ ...input, name: 'Else' })),
    ).toBe(409);
  });

  it('compares a repeat with the record as it is now', async () => {
    const opened = await local();
    const { main } = await places(opened);
    // Main opened at 500; a movement since makes the same create different.
    await opened.store.createTransaction(movement({ toAccountId: main }));
    expect(
      await status(
        opened.store.createAccount({
          id: main,
          name: 'Main',
          type: 'SAVINGS',
          currentAmount: '500',
        }),
      ),
    ).toBe(409);
  });

  it('refuses an id that is not a uuid', async () => {
    const { store } = await local();
    expect(
      await status(
        store.createAccount({
          id: 'nope',
          name: 'Main',
          type: 'SAVINGS',
          currentAmount: '0',
        }),
      ),
    ).toBe(400);
  });

  it('creates a bucket once and answers its id each time', async () => {
    const opened = await local();
    const { main, other } = await places(opened);
    const id = uuidv7();
    const input = { id, accountId: main, name: 'Trip', currentAmount: '0' };
    expect(await opened.store.createBucket(input)).toEqual({ id });
    expect(await opened.store.createBucket(input)).toEqual({ id });
    expect(await count(opened.db, 'buckets')).toBe(3);
    expect(
      await status(opened.store.createBucket({ ...input, accountId: other })),
    ).toBe(409);
  });

  it('creates a goal once, and anew after it was deleted', async () => {
    const opened = await local();
    const { house } = await places(opened);
    const id = uuidv7();
    const input = {
      id,
      bucketId: house,
      goalAmount: '1000',
      goalObjective: null,
    };
    await opened.store.createGoal(input);
    await opened.store.createGoal(input);
    expect(await count(opened.db, 'goals')).toBe(1);
    expect(
      await status(opened.store.createGoal({ ...input, goalAmount: '999' })),
    ).toBe(409);
    await opened.store.deleteGoal(id);
    await opened.store.createGoal({ ...input, goalAmount: '999' });
    expect(
      (await opened.store.dashboard()).accounts[0].buckets.find(
        (bucket) => bucket.id === house,
      )!.goals,
    ).toEqual([{ id, goalAmount: 999, goalObjective: null }]);
  });

  it('records a movement once', async () => {
    const opened = await local();
    const { main, house } = await places(opened);
    const id = uuidv7();
    const input = { ...movement({ fromBucketId: house }), id };
    await opened.store.createTransaction(input);
    await opened.store.createTransaction(input);
    expect(await count(opened.db, 'transactions')).toBe(1);
    expect(await balanceOf(opened.db, 'accounts', main)).toBe(49_000);
    expect(await balanceOf(opened.db, 'buckets', house)).toBe(9_000);
    expect(
      await status(
        opened.store.createTransaction({ ...input, description: 'else' }),
      ),
    ).toBe(409);
    // A bucket side compares by bucket, though the row keeps its account.
    expect(
      await status(
        opened.store.createTransaction({
          ...input,
          fromBucketId: null,
          fromAccountId: main,
        }),
      ),
    ).toBe(409);
  });

  it('creates a recurring once', async () => {
    const opened = await local();
    const { main } = await places(opened);
    const id = await rent(opened, main);
    await opened.store.confirmOccurrence(id);
    // nextOn has moved, which a repeat does not compare.
    await opened.store.createRecurring({
      id,
      name: 'Rent',
      ...none,
      fromAccountId: main,
      transactionAmount: '50.00',
      category: 'HOUSE',
      frequency: 'MONTHLY',
      day: 1,
      startsOn: '2026-10-01',
      endsOn: null,
      mode: 'CONFIRM',
    });
    expect(await count(opened.db, 'recurring')).toBe(1);
    expect(
      await status(
        opened.store.createRecurring({
          id,
          name: 'Rent',
          ...none,
          fromAccountId: main,
          transactionAmount: '50',
          category: 'HOUSE',
          frequency: 'MONTHLY',
          day: 2,
          startsOn: '2026-10-01',
          endsOn: null,
          mode: 'CONFIRM',
        }),
      ),
    ).toBe(409);
  });

  it('records a valuation once, not refused as a second for its date', async () => {
    const opened = await local();
    const { other } = await places(opened);
    const id = uuidv7();
    const input = { id, value: '10', valuedAt: '2026-11-01' };
    const first = await opened.store.createValuation(other, input);
    expect(first.id).toBe(id);
    expect(await opened.store.createValuation(other, input)).toEqual(first);
    expect(
      await status(
        opened.store.createValuation(other, { ...input, value: '11' }),
      ),
    ).toBe(409);
  });
});

describe('reversal date', () => {
  it('dates the reversal on the day given, today when absent', async () => {
    const opened = await local();
    const { main } = await places(opened);
    const first = uuidv7();
    const second = uuidv7();
    await opened.store.createTransaction({
      ...movement({ toAccountId: main }),
      id: first,
    });
    await opened.store.createTransaction({
      ...movement({ toAccountId: main }),
      id: second,
    });
    await opened.store.reverseTransaction(first, { occurredAt: '2026-11-20' });
    await opened.store.reverseTransaction(second);
    const dates = await opened.db.query<{ of: string; on: string }>(
      'SELECT reversal_of AS of, occurred_at AS "on" FROM transactions WHERE reversal_of IS NOT NULL ORDER BY "on"',
    );
    expect(dates).toEqual([
      { of: first, on: '2026-11-20' },
      { of: second, on: TODAY },
    ]);
  });

  it('refuses a day in the future', async () => {
    const opened = await local();
    const { main } = await places(opened);
    const id = uuidv7();
    await opened.store.createTransaction({
      ...movement({ toAccountId: main }),
      id,
    });
    expect(
      await status(
        opened.store.reverseTransaction(id, { occurredAt: '2026-12-04' }),
      ),
    ).toBe(400);
    expect(await count(opened.db, 'transactions')).toBe(1);
  });
});

describe('naming the occurrence', () => {
  it('confirms the oldest pending one, and a repeat changes nothing', async () => {
    const opened = await local();
    const { main } = await places(opened);
    const id = await rent(opened, main);
    await opened.store.confirmOccurrence(id, { occurrenceOn: '2026-10-01' });
    await opened.store.confirmOccurrence(id, {
      occurrenceOn: '2026-10-01',
      transactionAmount: '99',
    });
    expect(await count(opened.db, 'transactions')).toBe(1);
    expect(await balanceOf(opened.db, 'accounts', main)).toBe(45_000);
    expect(await nextOn(opened.store, id)).toBe('2026-11-01');
  });

  it('skips the oldest pending one, and a repeat changes nothing', async () => {
    const opened = await local();
    const { main } = await places(opened);
    const id = await rent(opened, main);
    await opened.store.skipOccurrence(id, { occurrenceOn: '2026-10-01' });
    await opened.store.skipOccurrence(id, { occurrenceOn: '2026-10-01' });
    expect(await count(opened.db, 'recurring_skips')).toBe(1);
    expect(await nextOn(opened.store, id)).toBe('2026-11-01');
  });

  it('refuses a date off the schedule or after today with 400', async () => {
    const opened = await local();
    const { main } = await places(opened);
    const id = await rent(opened, main);
    for (const occurrenceOn of ['2026-10-02', '2026-09-01', '2027-01-01']) {
      expect(
        await status(opened.store.confirmOccurrence(id, { occurrenceOn })),
      ).toBe(400);
      expect(
        await status(opened.store.skipOccurrence(id, { occurrenceOn })),
      ).toBe(400);
    }
    expect(
      await status(
        opened.store.confirmOccurrence(id, { occurrenceOn: 'soon' }),
      ),
    ).toBe(400);
  });

  it('refuses one later than the oldest pending with 409', async () => {
    const opened = await local();
    const { main } = await places(opened);
    const id = await rent(opened, main);
    const later = { occurrenceOn: '2026-11-01' };
    expect(await status(opened.store.confirmOccurrence(id, later))).toBe(409);
    expect(await status(opened.store.skipOccurrence(id, later))).toBe(409);
  });

  it('refuses one a reschedule dropped with 409', async () => {
    const opened = await local();
    const { main } = await places(opened);
    const id = await rent(opened, main);
    // Pending from Oct 1; rescheduled as of Dec 2, it next falls on Jan 1.
    await opened.store.updateRecurring(id, { day: 1, asOf: '2026-12-02' });
    expect(await nextOn(opened.store, id)).toBe('2027-01-01');
    const dropped = { occurrenceOn: '2026-11-01' };
    expect(await status(opened.store.confirmOccurrence(id, dropped))).toBe(409);
    expect(await status(opened.store.skipOccurrence(id, dropped))).toBe(409);
  });

  it('refuses confirming a skipped one and skipping a confirmed one with 409', async () => {
    const opened = await local();
    const { main } = await places(opened);
    const id = await rent(opened, main);
    await opened.store.confirmOccurrence(id, { occurrenceOn: '2026-10-01' });
    await opened.store.skipOccurrence(id, { occurrenceOn: '2026-11-01' });
    expect(
      await status(
        opened.store.skipOccurrence(id, { occurrenceOn: '2026-10-01' }),
      ),
    ).toBe(409);
    expect(
      await status(
        opened.store.confirmOccurrence(id, { occurrenceOn: '2026-11-01' }),
      ),
    ).toBe(409);
  });

  it('refuses an automatic recurring with 409', async () => {
    const opened = await local();
    const { main } = await places(opened);
    const id = await rent(opened, main, 'AUTO');
    const named = { occurrenceOn: '2026-10-01' };
    expect(await status(opened.store.confirmOccurrence(id, named))).toBe(409);
    expect(await status(opened.store.skipOccurrence(id, named))).toBe(409);
  });
});

describe('rescheduling as of a day', () => {
  it('counts the new schedule from asOf', async () => {
    const opened = await local();
    const { main } = await places(opened);
    const id = await rent(opened, main);
    await opened.store.updateRecurring(id, { day: 15, asOf: '2026-10-10' });
    expect(await nextOn(opened.store, id)).toBe('2026-10-15');
  });

  it('counts from today when asOf is absent', async () => {
    const opened = await local();
    const { main } = await places(opened);
    const id = await rent(opened, main);
    await opened.store.updateRecurring(id, { day: 15 });
    expect(await nextOn(opened.store, id)).toBe('2026-12-15');
  });

  it('never counts from before the current nextOn', async () => {
    const opened = await local();
    const { main } = await places(opened);
    const id = await rent(opened, main);
    await opened.store.confirmOccurrence(id);
    await opened.store.confirmOccurrence(id);
    await opened.store.updateRecurring(id, { day: 15, asOf: '2026-10-10' });
    expect(await nextOn(opened.store, id)).toBe('2026-12-15');
  });

  it('refuses an asOf in the future', async () => {
    const opened = await local();
    const { main } = await places(opened);
    const id = await rent(opened, main);
    expect(
      await status(
        opened.store.updateRecurring(id, { day: 15, asOf: '2026-12-04' }),
      ),
    ).toBe(400);
  });
});

describe('versions', () => {
  it('leaves them null in local mode', async () => {
    const opened = await local();
    const { main, house } = await places(opened);
    await opened.store.updateAccount(main, { name: 'Renamed' });
    await opened.store.createTransaction(movement({ fromBucketId: house }));
    expect(await versionOf(opened.db, 'accounts', main)).toBeNull();
    expect(await versionOf(opened.db, 'buckets', house)).toBeNull();
  });

  it('starts a record made on the device at 0 in a server copy', async () => {
    const opened = await serverCopy();
    const { main, house } = await places(opened);
    const goal = uuidv7();
    await opened.store.createGoal({
      id: goal,
      bucketId: house,
      goalAmount: '1',
      goalObjective: null,
    });
    const recurring = await rent(opened, main);
    expect(await versionOf(opened.db, 'accounts', main)).toBe(0);
    expect(await versionOf(opened.db, 'buckets', house)).toBe(0);
    expect(await versionOf(opened.db, 'goals', goal)).toBe(0);
    expect(await versionOf(opened.db, 'recurring', recurring)).toBe(0);
  });

  it('raises a record once per edit that changes it', async () => {
    const opened = await serverCopy();
    const { main, other, car } = await places(opened);
    await opened.store.updateAccount(main, {
      name: 'Renamed',
      type: 'INVESTMENT',
    });
    expect(await versionOf(opened.db, 'accounts', main)).toBe(1);
    // Hibernate writes no UPDATE for an entity that did not change.
    await opened.store.updateAccount(main, { name: ' Renamed ' });
    expect(await versionOf(opened.db, 'accounts', main)).toBe(1);

    await opened.store.updateBucket(car, { name: 'Bike', currentAmount: '0' });
    expect(await versionOf(opened.db, 'buckets', car)).toBe(1);
    await opened.store.updateBucket(car, { accountId: other });
    expect(await versionOf(opened.db, 'buckets', car)).toBe(2);
    await opened.store.archiveBucket(car);
    expect(await versionOf(opened.db, 'buckets', car)).toBe(3);
    await opened.store.archiveBucket(car);
    expect(await versionOf(opened.db, 'buckets', car)).toBe(3);
    // Neither move nor archive touched the accounts.
    expect(await versionOf(opened.db, 'accounts', other)).toBe(0);
  });

  it('raises a goal on edit', async () => {
    const opened = await serverCopy();
    const { house } = await places(opened);
    const goal = uuidv7();
    await opened.store.createGoal({
      id: goal,
      bucketId: house,
      goalAmount: '1',
      goalObjective: null,
    });
    await opened.store.updateGoal(goal, { goalObjective: '2027-01-01' });
    await opened.store.updateGoal(goal, { goalAmount: '1.00' });
    expect(await versionOf(opened.db, 'goals', goal)).toBe(1);
  });

  it('raises each account and bucket a movement changes, once', async () => {
    const opened = await serverCopy();
    const { main, other, house, car } = await places(opened);
    // Between two buckets of one account: the buckets, not the account.
    await opened.store.createTransaction(
      movement({ fromBucketId: house, toBucketId: car }),
    );
    expect(await versionOf(opened.db, 'accounts', main)).toBe(0);
    expect(await versionOf(opened.db, 'buckets', house)).toBe(1);
    expect(await versionOf(opened.db, 'buckets', car)).toBe(1);
    // From a bucket of Main to Other: both accounts and the bucket.
    await opened.store.createTransaction(
      movement({ fromBucketId: house, toAccountId: other }),
    );
    expect(await versionOf(opened.db, 'accounts', main)).toBe(1);
    expect(await versionOf(opened.db, 'accounts', other)).toBe(1);
    expect(await versionOf(opened.db, 'buckets', house)).toBe(2);
    expect(await versionOf(opened.db, 'buckets', car)).toBe(1);
    // From Main itself into its bucket: only the bucket.
    await opened.store.createTransaction(
      movement({ fromAccountId: main, toBucketId: car }),
    );
    expect(await versionOf(opened.db, 'accounts', main)).toBe(1);
    expect(await versionOf(opened.db, 'buckets', car)).toBe(2);
  });

  it('raises what a reversal moves back', async () => {
    const opened = await serverCopy();
    const { main, house } = await places(opened);
    const id = uuidv7();
    await opened.store.createTransaction({
      ...movement({ fromBucketId: house }),
      id,
    });
    await opened.store.reverseTransaction(id);
    expect(await versionOf(opened.db, 'accounts', main)).toBe(2);
    expect(await versionOf(opened.db, 'buckets', house)).toBe(2);
  });

  it('raises a recurring on confirm, skip and edit', async () => {
    const opened = await serverCopy();
    const { main } = await places(opened);
    const id = await rent(opened, main);
    await opened.store.confirmOccurrence(id);
    expect(await versionOf(opened.db, 'recurring', id)).toBe(1);
    expect(await versionOf(opened.db, 'accounts', main)).toBe(1);
    await opened.store.skipOccurrence(id);
    expect(await versionOf(opened.db, 'recurring', id)).toBe(2);
    await opened.store.updateRecurring(id, { name: 'Rent' });
    expect(await versionOf(opened.db, 'recurring', id)).toBe(2);
    await opened.store.updateRecurring(id, { name: 'Flat' });
    expect(await versionOf(opened.db, 'recurring', id)).toBe(3);
    // A repeat changes nothing, so raises nothing.
    await opened.store.skipOccurrence(id, { occurrenceOn: '2026-11-01' });
    expect(await versionOf(opened.db, 'recurring', id)).toBe(3);
  });
});

describe('expected versions', () => {
  it('refuses a stale edit with 409 and the current record', async () => {
    const opened = await serverCopy();
    const { main } = await places(opened);
    await opened.store.updateAccount(main, { name: 'One', version: 0 });
    const stale = await refusal(
      opened.store.updateAccount(main, { name: 'Two', version: 0 }),
    );
    expect(stale).toBeInstanceOf(ApiError);
    expect(stale.status).toBe(409);
    expect(stale.problem).toEqual({
      id: main,
      userId: 'u1',
      name: 'One',
      currentAmount: 500,
      type: 'SAVINGS',
      version: 1,
    });
    expect(
      (await opened.store.dashboard()).accounts.find((a) => a.id === main)!
        .name,
    ).toBe('One');
  });

  it('skips the check without a version', async () => {
    const opened = await serverCopy();
    const { main } = await places(opened);
    await opened.store.updateAccount(main, { name: 'One' });
    await opened.store.updateAccount(main, {
      name: 'Two',
      version: null,
    } as never);
    expect(await versionOf(opened.db, 'accounts', main)).toBe(2);
  });

  it('checks buckets, goals and recurrings too', async () => {
    const opened = await serverCopy();
    const { main, house } = await places(opened);
    const goal = uuidv7();
    await opened.store.createGoal({
      id: goal,
      bucketId: house,
      goalAmount: '1',
      goalObjective: null,
    });
    const recurring = await rent(opened, main);

    const bucket = await refusal(
      opened.store.updateBucket(house, { name: 'X', version: 3 }),
    );
    expect(bucket.status).toBe(409);
    expect(bucket.problem).toMatchObject({
      id: house,
      accountId: main,
      name: 'House',
      currentAmount: 100,
      version: 0,
    });
    const goalStale = await refusal(
      opened.store.updateGoal(goal, { goalAmount: '2', version: 1 }),
    );
    expect(goalStale.problem).toEqual({
      id: goal,
      bucketId: house,
      goalAmount: 1,
      goalObjective: null,
      completedOn: null,
      spentTransactionId: null,
      version: 0,
    });
    const recurringStale = await refusal(
      opened.store.updateRecurring(recurring, { name: 'X', version: 5 }),
    );
    expect(recurringStale.status).toBe(409);
    expect(recurringStale.problem).toMatchObject({
      id: recurring,
      name: 'Rent',
      nextOn: '2026-10-01',
      version: 0,
    });
    await opened.store.updateRecurring(recurring, { name: 'Y', version: 0 });
  });

  it('answers 404 before a stale version', async () => {
    const opened = await serverCopy();
    expect(
      await status(
        opened.store.updateAccount(uuidv7(), { name: 'X', version: 9 }),
      ),
    ).toBe(404);
  });
});

describe('snapshot versions', () => {
  it('keeps the versions the server sent', async () => {
    const { importSnapshot } = await import('@/lib/local/snapshot');
    const db = openNodeDb();
    const store = await openLocalStore(db, () => TODAY);
    const account = uuidv7();
    const bucket = uuidv7();
    const goal = uuidv7();
    const recurring = uuidv7();
    await importSnapshot(
      db,
      {
        accounts: [
          {
            id: account,
            version: 4,
            name: 'Main',
            type: 'SAVINGS',
            currentAmount: '10.00',
          },
        ],
        buckets: [
          {
            id: bucket,
            version: 5,
            accountId: account,
            name: 'House',
            currentAmount: '0.00',
            archived: false,
          },
        ],
        goals: [
          {
            id: goal,
            version: 6,
            bucketId: bucket,
            goalAmount: '1.00',
            goalObjective: null,
          },
        ],
        transactions: [],
        valuations: [],
        recurring: [
          {
            id: recurring,
            version: 7,
            name: 'Rent',
            ...none,
            fromAccountId: account,
            transactionAmount: '1.00',
            type: 'EXPENSE',
            category: 'HOUSE',
            frequency: 'MONTHLY',
            day: 1,
            startsOn: '2026-10-01',
            endsOn: null,
            mode: 'CONFIRM',
            nextOn: '2026-10-01',
          },
        ],
        skips: [],
      },
      'u1',
      '2026-12-03T10:00:00.000Z',
    );
    expect(await versionOf(db, 'accounts', account)).toBe(4);
    expect(await versionOf(db, 'buckets', bucket)).toBe(5);
    expect(await versionOf(db, 'goals', goal)).toBe(6);
    expect(await versionOf(db, 'recurring', recurring)).toBe(7);
    await store.updateBucket(bucket, { name: 'Flat', version: 5 });
    expect(await versionOf(db, 'buckets', bucket)).toBe(6);
  });
});
