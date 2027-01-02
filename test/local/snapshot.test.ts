// @vitest-environment node
import './node-page';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/lib/local/db';
import { openNodeDb } from '@/lib/local/node-db';
import {
  clearCopy,
  copyState,
  importSnapshot,
  type Snapshot,
} from '@/lib/local/snapshot';
import { openLocalStore, type LocalStore } from '@/lib/local/store';
import type { Movement } from '@/lib/movement';
import { drift } from './drift';
import { snapshotOf } from './snapshot-of';

const TODAY = '2026-12-05';
const AT = '2026-12-05T10:00:00.000Z';
const WORLD = '0190a1b2-0000-7000-8000-000000000001';
const CASH = '0190a1b2-0000-7000-8000-000000000002';

const none = {
  fromAccountId: null,
  fromBucketId: null,
  toAccountId: null,
  toBucketId: null,
};
const movement = (more: Partial<Movement>): Movement => ({
  ...none,
  transactionAmount: '1.00',
  category: 'OTHER',
  occurredAt: '2026-11-01',
  ...more,
});

// Data a server could hold: balances set by hand (openings, a bucket's
// amount edited), every kind of movement, a reversal, a valuation, a
// recurring with one occurrence confirmed and one skipped, an archived
// bucket.
async function serverData(): Promise<{ db: Db; store: LocalStore }> {
  const db = openNodeDb();
  const store = await openLocalStore(db, () => TODAY);
  await store.createAccount({
    name: 'Main',
    type: 'SAVINGS',
    currentAmount: '1000.00',
  });
  await store.createAccount({
    name: 'Broker',
    type: 'INVESTMENT',
    currentAmount: '-20.50',
  });
  const { accounts } = await store.dashboard();
  const main = accounts.find((item) => item.name === 'Main')!.id;
  const broker = accounts.find((item) => item.name === 'Broker')!.id;
  const { id: house } = await store.createBucket({
    accountId: main,
    name: 'House',
    currentAmount: '300.00',
  });
  const { id: car } = await store.createBucket({
    accountId: main,
    name: 'Car',
    currentAmount: '0',
  });
  await store.updateBucket(house, { currentAmount: '350.25' });
  await store.createGoal({
    bucketId: house,
    goalAmount: '5000',
    goalObjective: '2027-06-01',
  });
  await store.createTransaction(
    movement({
      toAccountId: main,
      transactionAmount: '1200.10',
      description: 'Salary',
    }),
  );
  await store.createTransaction(
    movement({ fromBucketId: house, transactionAmount: '50.05' }),
  );
  await store.createTransaction(
    movement({
      fromAccountId: main,
      toAccountId: broker,
      transactionAmount: '100',
      occurredAt: '2026-11-02',
    }),
  );
  const { content } = await store.transactions(0);
  const expense = content.find((item) => item.type === 'EXPENSE')!;
  await store.reverseTransaction(expense.transactionId);
  await store.createValuation(broker, {
    value: '90.00',
    valuedAt: '2026-11-20',
  });
  await store.createAsset({ id: WORLD, name: 'World', assetClass: 'FUND' });
  await store.createAsset({ id: CASH, name: 'Cash', assetClass: 'CASH' });
  await store.createValuation(broker, {
    value: '95.00',
    valuedAt: '2026-11-25',
    lines: [
      { assetId: WORLD, value: '80.05' },
      { assetId: CASH, value: '4.95' },
    ],
  });
  await store.createRecurring({
    name: 'Rent',
    ...none,
    fromAccountId: main,
    transactionAmount: '700',
    category: 'HOUSE',
    frequency: 'MONTHLY',
    day: 1,
    startsOn: '2026-10-01',
    endsOn: null,
    mode: 'CONFIRM',
  });
  const [rent] = await store.recurring();
  await store.confirmOccurrence(rent.id);
  await store.skipOccurrence(rent.id);
  await store.archiveBucket(car);
  return { db, store };
}

let source: { db: Db; store: LocalStore };
let snapshot: Snapshot;
let copy: Db;
let reader: LocalStore;

beforeEach(async () => {
  source = await serverData();
  snapshot = await snapshotOf(source.db);
  copy = openNodeDb();
  reader = await openLocalStore(copy, () => TODAY);
});

// Everything the screens read, as a store answers it.
async function screens(store: LocalStore, accountId: string) {
  const { userId: _, ...dashboard } = await store.dashboard();
  return {
    dashboard,
    history: await store.transactions(0),
    recurring: await store.recurring(),
    due: await store.dueOccurrences(),
    // A record pulled has the server's version; one made here has none.
    assets: (await store.assets()).map(({ version: _v, ...item }) => item),
    valuations: (await store.valuations(accountId)).map(
      ({ version: _v, ...item }) => item,
    ),
  };
}

describe('importSnapshot', () => {
  it('bringsCompletedGoalsAndTheirPhotos', async () => {
    const goal = snapshot.goals[0].id;
    await source.store.completeGoal(goal, {
      completedOn: '2026-11-30',
      expense: { amount: '10.00', category: 'HOUSE' },
    });
    await source.store.createGoalPhoto(goal, {});
    await source.store.createGoalPhoto(goal, {});
    await importSnapshot(copy, await snapshotOf(source.db), 'u1', AT);
    const [original] = await source.store.completedGoals();
    expect(original.photos).toHaveLength(2);
    expect(await reader.completedGoals()).toEqual([
      { ...original, version: 0 },
    ]);
    expect(await drift(copy)).toEqual([]);
    // The next pull replaces the photos with the goals they are of.
    await importSnapshot(copy, snapshot, 'u1', AT);
    expect(await reader.completedGoals()).toEqual([]);
  });

  it('readsAServerThatCannotCompleteGoals', async () => {
    const { goalPhotos: _, ...older } = snapshot;
    const goals = older.goals.map(
      ({ completedOn: _on, spentTransactionId: _id, ...goal }) => goal,
    );
    await importSnapshot(copy, { ...older, goals }, 'u1', AT);
    expect((await reader.dashboard()).accounts).toEqual(
      (await source.store.dashboard()).accounts,
    );
    expect(await reader.completedGoals()).toEqual([]);
  });

  it('readsAsTheDataItWasPulledFrom', async () => {
    await importSnapshot(copy, snapshot, 'u1', AT);
    const broker = snapshot.accounts.find((a) => a.name === 'Broker')!.id;
    expect(await screens(reader, broker)).toEqual(
      await screens(source.store, broker),
    );
  });

  it('bringsTheAssetsAndWhatEachValueIsMadeOf', async () => {
    await importSnapshot(copy, snapshot, 'u1', AT);
    expect(await reader.assets()).toEqual([
      { id: CASH, name: 'Cash', assetClass: 'CASH', version: 0 },
      { id: WORLD, name: 'World', assetClass: 'FUND', version: 0 },
    ]);
    const broker = snapshot.accounts.find((a) => a.name === 'Broker')!.id;
    expect(await reader.valuations(broker)).toMatchObject([
      {
        value: 95,
        version: 0,
        lines: [
          { assetId: WORLD, value: 80.05 },
          { assetId: CASH, value: 4.95 },
        ],
      },
      { value: 90, version: 0, lines: [] },
    ]);
  });

  it('readsAServerThatHasNoAssetsAndLosesNoValuation', async () => {
    const { assets: _, ...older } = snapshot;
    const valuations = older.valuations.map(
      ({ lines: _lines, version: _version, ...valuation }) => valuation,
    );
    await importSnapshot(copy, { ...older, valuations }, 'u1', AT);
    const broker = snapshot.accounts.find((a) => a.name === 'Broker')!.id;
    expect(await reader.assets()).toEqual([]);
    expect(await reader.valuations(broker)).toMatchObject([
      { value: 95, valuedAt: '2026-11-25', lines: [] },
      { value: 90, valuedAt: '2026-11-20', lines: [] },
    ]);
  });

  it('takesTheAccountsAmountAsInvestedWhenTheServerHasNone', async () => {
    // A valuation saved without an invested amount: the server's dashboard
    // then counts the account's current amount as invested.
    const broker = snapshot.accounts.find((a) => a.name === 'Broker')!;
    const withoutInvested: Snapshot = {
      ...snapshot,
      valuations: snapshot.valuations.map((valuation) => ({
        ...valuation,
        investedMoney: null,
      })),
    };
    await importSnapshot(copy, withoutInvested, 'u1', AT);
    const valuations = await reader.valuations(broker.id);
    expect(valuations.length).toBeGreaterThan(0);
    for (const valuation of valuations)
      expect(valuation).toMatchObject({
        invested: Number(broker.currentAmount),
      });
  });

  it('keepsTheBalanceInvariant', async () => {
    await importSnapshot(copy, snapshot, 'u1', AT);
    expect(await drift(copy)).toEqual([]);
    // One adjustment per account and bucket, for what history leaves out.
    const [{ count }] = await copy.query<{ count: number }>(
      'SELECT COUNT(*) AS count FROM balance_adjustments',
    );
    expect(count).toBe(snapshot.accounts.length + snapshot.buckets.length);
  });

  it('replacesThePreviousCopy', async () => {
    await importSnapshot(copy, snapshot, 'u1', AT);
    await importSnapshot(
      copy,
      {
        ...snapshot,
        transactions: [],
        valuations: [],
        recurring: [],
        skips: [],
      },
      'u1',
      AT,
    );
    expect((await reader.transactions(0)).totalElements).toBe(0);
    expect(await reader.recurring()).toEqual([]);
    expect(await drift(copy)).toEqual([]);
  });

  it('keepsTheOldCopyWhenAnImportFails', async () => {
    await importSnapshot(copy, snapshot, 'u1', AT);
    const before = await reader.dashboard();
    const damaged = [
      // Not a snapshot at all.
      null,
      { ...snapshot, transactions: undefined },
      // An amount that is not one.
      {
        ...snapshot,
        accounts: [{ ...snapshot.accounts[0], currentAmount: '1e3' }],
      },
      // A movement from a bucket the snapshot lacks: refused by SQLite
      // halfway through the transaction.
      {
        ...snapshot,
        transactions: [
          ...snapshot.transactions,
          {
            ...snapshot.transactions[0],
            id: '00000000-0000-4000-8000-000000000001',
            fromBucketId: '00000000-0000-4000-8000-000000000002',
          },
        ],
      },
    ];
    for (const value of damaged)
      await expect(
        importSnapshot(copy, value, 'u2', '2026-12-06T00:00:00.000Z'),
      ).rejects.toThrow();
    expect(await reader.dashboard()).toEqual(before);
    expect(await copyState(copy)).toEqual({ userId: 'u1', syncedAt: AT });
  });

  it('dropsLinksToADeletedRecurring', async () => {
    // A server without the database's foreign keys keeps the link of what a
    // deleted recurring recorded, and its skips, after the recurring is gone.
    const [rent] = snapshot.recurring;
    await importSnapshot(copy, { ...snapshot, recurring: [] }, 'u1', AT);
    const recorded = await copy.query<{
      recurring: string | null;
      occurrence: string | null;
    }>(
      'SELECT recurring_id AS recurring, occurrence_on AS occurrence FROM transactions WHERE occurrence_on IS NOT NULL',
    );
    expect(recorded).toEqual([{ recurring: null, occurrence: '2026-10-01' }]);
    expect(await copy.query('SELECT * FROM recurring_skips')).toEqual([]);
    expect(rent).toBeDefined();
  });

  it('ordersADaysMovementsByWhenTheServerRecordedThem', async () => {
    await importSnapshot(copy, snapshot, 'u1', AT);
    const main = snapshot.accounts.find((a) => a.name === 'Main')!.id;
    const recorded = (id: string, createdAt: string) => ({
      ...snapshot.transactions[0],
      ...none,
      id,
      toAccountId: main,
      reversalOf: null,
      recurringId: null,
      occurrenceOn: null,
      occurredAt: '2026-12-01',
      createdAt,
    });
    await importSnapshot(
      copy,
      {
        ...snapshot,
        // Java leaves out a zero fraction: .1 seconds is the later one.
        transactions: [
          recorded(
            '00000000-0000-4000-8000-00000000000b',
            '2026-12-01T09:00:05.1Z',
          ),
          recorded(
            '00000000-0000-4000-8000-00000000000a',
            '2026-12-01T09:00:05Z',
          ),
        ],
        recurring: [],
        skips: [],
      },
      'u1',
      AT,
    );
    const { content } = await reader.transactions(0);
    expect(content.map((item) => item.transactionId)).toEqual([
      '00000000-0000-4000-8000-00000000000b',
      '00000000-0000-4000-8000-00000000000a',
    ]);
  });
});

describe('the copy', () => {
  it('remembersWhoseDataItHoldsAndWhen', async () => {
    expect(await copyState(copy)).toBeNull();
    await importSnapshot(copy, snapshot, 'u1', AT);
    expect(await copyState(copy)).toEqual({ userId: 'u1', syncedAt: AT });
  });

  it('isEmptiedWhenItsUserSignsOut', async () => {
    await importSnapshot(copy, snapshot, 'u1', AT);
    await clearCopy(copy);
    expect(await copyState(copy)).toBeNull();
    expect((await reader.dashboard()).accounts).toEqual([]);
  });
});
