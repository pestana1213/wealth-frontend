// @vitest-environment node
import './node-page';
import { beforeEach, describe, expect, it } from 'vitest';
import { isApiError } from '@/lib/api';
import { setLanguage } from '@/lib/i18n';
import type { Db } from '@/lib/local/db';
import {
  makeExplicit,
  WRITE_CALLS,
  type WriteCall,
} from '@/lib/local/explicit';
import { openNodeDb } from '@/lib/local/node-db';
import { uuidv7 } from '@/lib/local/schema';
import { openLocalStore, type LocalStore } from '@/lib/local/store';
import type { WealthStore } from '@/lib/store/types';

const TODAY = '2026-12-03';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/;

beforeEach(() => setLanguage('en'));

const none = {
  fromAccountId: null,
  fromBucketId: null,
  toAccountId: null,
  toBucketId: null,
};

let db: Db;
let store: LocalStore;
let main: string;
let house: string;
let goal: string;
let rent: string;
let movement: string;

// A server copy with an account, a bucket with a goal, a movement and a
// recurring due since October, each edited once so its version is 1. The
// movement raises the account to 2.
beforeEach(async () => {
  db = openNodeDb();
  store = await openLocalStore(db, () => TODAY);
  await db.run("INSERT INTO meta (key, value) VALUES ('copy_user_id', 'u1')");
  [main, house, goal, rent, movement] = [1, 2, 3, 4, 5].map(() => uuidv7());
  await store.createAccount({
    id: main,
    name: 'Main',
    type: 'SAVINGS',
    currentAmount: '500',
  });
  await store.updateAccount(main, { name: 'Main account' });
  await store.createBucket({
    id: house,
    accountId: main,
    name: 'House',
    currentAmount: '100',
  });
  await store.updateBucket(house, { name: 'Home' });
  await store.createGoal({
    id: goal,
    bucketId: house,
    goalAmount: '1000',
    goalObjective: null,
  });
  await store.updateGoal(goal, { goalAmount: '2000' });
  await store.createRecurring({
    id: rent,
    name: 'Rent',
    ...none,
    fromAccountId: main,
    transactionAmount: '50',
    category: 'HOUSE',
    frequency: 'MONTHLY',
    day: 1,
    startsOn: '2026-10-01',
    endsOn: null,
    mode: 'CONFIRM',
  });
  await store.updateRecurring(rent, { name: 'Flat' });
  await store.createTransaction({
    id: movement,
    ...none,
    toAccountId: main,
    transactionAmount: '1',
    category: 'OTHER',
    occurredAt: '2026-11-01',
  });
});

const explicit = (call: WriteCall, args: unknown[]) =>
  db.transaction((tx) => makeExplicit(tx, call, args, TODAY));

describe('makeExplicit', () => {
  it('lists every write of the store and no read', () => {
    const reads = [
      'register',
      'dashboard',
      'transactions',
      'valuations',
      'assets',
      'completedGoals',
      'recurring',
      'dueOccurrences',
      'years',
      'yearFlow',
    ];
    const methods = Object.keys(store).filter((name) => name !== 'catchUpAuto');
    expect([...WRITE_CALLS].sort()).toEqual(
      methods.filter((name) => !reads.includes(name)).sort(),
    );
  });

  it('gives each create a new id, and keeps one given', async () => {
    const creates: [WriteCall, unknown[], number][] = [
      ['createTransaction', [{ ...none, transactionAmount: '1' }], 0],
      ['createAccount', [{ name: 'A' }], 0],
      ['createValuation', [main, { value: '1', valuedAt: TODAY }], 1],
      ['createAsset', [{ name: 'World', assetClass: 'STOCK' }], 0],
      ['createBucket', [{ accountId: main, name: 'B' }], 0],
      ['createGoal', [{ bucketId: house, goalAmount: '1' }], 0],
      ['createRecurring', [{ name: 'R' }], 0],
      ['createGoalPhoto', [goal, {}], 1],
    ];
    for (const [call, args, at] of creates) {
      const made = await explicit(call, args);
      const body = made[at] as { id: string };
      expect(body.id, call).toMatch(UUID);
      expect(made, call).toEqual(
        args.map((arg, i) =>
          i === at ? { ...(arg as object), id: body.id } : arg,
        ),
      );
      const id = uuidv7();
      const given = args.map((arg, i) =>
        i === at ? { ...(arg as object), id } : arg,
      );
      expect(await explicit(call, given), call).toEqual(given);
    }
    const twice = await explicit('createAccount', [{ name: 'A' }]);
    const again = await explicit('createAccount', [{ name: 'A' }]);
    expect(twice).not.toEqual(again);
  });

  it('dates a reversal today unless the call dates it', async () => {
    expect(await explicit('reverseTransaction', [movement])).toEqual([
      movement,
      { occurredAt: TODAY },
    ]);
    expect(
      await explicit('reverseTransaction', [
        movement,
        { occurredAt: '2026-11-02' },
      ]),
    ).toEqual([movement, { occurredAt: '2026-11-02' }]);
  });

  it('gives a completion’s expense an id and the bucket’s name', async () => {
    const expense = { amount: '9', category: 'OTHER' };
    const [, made] = await explicit('completeGoal', [
      goal,
      { completedOn: TODAY, expense },
    ]);
    expect(made).toEqual({
      completedOn: TODAY,
      expense: {
        ...expense,
        id: expect.stringMatching(UUID),
        description: 'Home',
      },
    });
    const given = [
      goal,
      {
        completedOn: TODAY,
        expense: { ...expense, id: uuidv7(), description: 'Sofa' },
      },
    ];
    expect(await explicit('completeGoal', given)).toEqual(given);
  });

  it('dates a reopening today unless the call dates it', async () => {
    expect(await explicit('reopenGoal', [goal])).toEqual([goal, { on: TODAY }]);
    expect(await explicit('reopenGoal', [goal, { on: '2026-11-02' }])).toEqual([
      goal,
      { on: '2026-11-02' },
    ]);
  });

  it('names the oldest due occurrence for confirm and skip', async () => {
    expect(
      await explicit('confirmOccurrence', [rent, { transactionAmount: '9' }]),
    ).toEqual([
      rent,
      {
        id: expect.stringMatching(UUID),
        transactionAmount: '9',
        occurrenceOn: '2026-10-01',
      },
    ]);
    expect(await explicit('confirmOccurrence', [rent])).toEqual([
      rent,
      { id: expect.stringMatching(UUID), occurrenceOn: '2026-10-01' },
    ]);
    expect(await explicit('skipOccurrence', [rent])).toEqual([
      rent,
      { occurrenceOn: '2026-10-01' },
    ]);
    expect(
      await explicit('skipOccurrence', [rent, { occurrenceOn: '2026-11-01' }]),
    ).toEqual([rent, { occurrenceOn: '2026-11-01' }]);
  });

  it('names nothing when no occurrence is due, so the call refuses as the server would', async () => {
    const unknown = uuidv7();
    expect(await explicit('confirmOccurrence', [unknown])).toEqual([
      unknown,
      { id: expect.stringMatching(UUID) },
    ]);
    await store.updateRecurring(rent, { mode: 'AUTO' });
    expect(await explicit('skipOccurrence', [rent])).toEqual([rent, {}]);
  });

  it('gives each update the version on the copy', async () => {
    expect(await explicit('updateAccount', [main, { name: 'X' }])).toEqual([
      main,
      { name: 'X', version: 2 },
    ]);
    expect(await explicit('updateBucket', [house, { name: 'X' }])).toEqual([
      house,
      { name: 'X', version: 1 },
    ]);
    expect(await explicit('updateGoal', [goal, { goalAmount: '3' }])).toEqual([
      goal,
      { goalAmount: '3', version: 1 },
    ]);
    expect(await explicit('updateRecurring', [rent, { name: 'X' }])).toEqual([
      rent,
      { name: 'X', asOf: TODAY, version: 1 },
    ]);
  });

  it('keeps a version and an asOf the call gives', async () => {
    expect(
      await explicit('updateRecurring', [
        rent,
        { name: 'X', asOf: '2026-11-01', version: 0 },
      ]),
    ).toEqual([rent, { name: 'X', asOf: '2026-11-01', version: 0 }]);
    expect(
      await explicit('updateAccount', [main, { name: 'X', version: 7 }]),
    ).toEqual([main, { name: 'X', version: 7 }]);
  });

  it('gives no version for a record that is not there, or in local mode', async () => {
    const unknown = uuidv7();
    expect(await explicit('updateAccount', [unknown, { name: 'X' }])).toEqual([
      unknown,
      { name: 'X' },
    ]);
    await db.run("DELETE FROM meta WHERE key = 'copy_user_id'");
    await db.run('UPDATE accounts SET version = NULL');
    expect(await explicit('updateAccount', [main, { name: 'X' }])).toEqual([
      main,
      { name: 'X' },
    ]);
  });

  it('leaves calls with nothing implicit as they are', async () => {
    for (const [call, args] of [
      ['archiveBucket', [house]],
      ['updateTransaction', [uuidv7(), { category: 'FUEL' }]],
      ['deleteGoal', [goal]],
      ['deleteGoalPhoto', [goal, uuidv7()]],
      ['completeGoal', [goal, { completedOn: TODAY }]],
      ['deleteRecurring', [rent]],
    ] as [WriteCall, unknown[]][])
      expect(await explicit(call, args)).toEqual(args);
  });

  it('does not change the copy', async () => {
    const before = await db.query('SELECT * FROM accounts');
    await explicit('createAccount', [{ name: 'A' }]);
    await explicit('confirmOccurrence', [rent]);
    expect(await db.query('SELECT * FROM accounts')).toEqual(before);
  });
});

describe('applying explicit args in an outer transaction', () => {
  const apply = (call: WriteCall, args: unknown[], fail = false) =>
    db.transaction(async (tx) => {
      const made = await makeExplicit(tx, call, args, TODAY);
      const inner = await openLocalStore(tx, () => TODAY);
      await (inner[call] as (...args: unknown[]) => Promise<unknown>)(...made);
      await tx.run(
        "INSERT INTO outbox (id, call, args, queued_at) VALUES (?, ?, ?, '2026-12-03T10:00:00Z')",
        [uuidv7(), call, JSON.stringify(made)],
      );
      if (fail) throw new Error('after the write');
      return made;
    });

  it('applies the call and the outbox entry together', async () => {
    const made = await apply('confirmOccurrence', [rent]);
    expect(made).toEqual([
      rent,
      { id: expect.stringMatching(UUID), occurrenceOn: '2026-10-01' },
    ]);
    // The movement it recorded is the one the args name.
    const { content } = await store.transactions(0);
    expect(content.map((item) => item.transactionId)).toContain(
      (made[1] as { id: string }).id,
    );
    expect((await store.recurring())[0].nextOn).toBe('2026-11-01');
    const [entry] = await db.query<{ call: string; args: string }>(
      'SELECT call, args FROM outbox',
    );
    expect(entry).toEqual({
      call: 'confirmOccurrence',
      args: JSON.stringify(made),
    });
    // The same args applied again change nothing, as on the server.
    const replay = store as unknown as Record<
      string,
      (...args: unknown[]) => Promise<unknown>
    >;
    await replay[entry.call](...(JSON.parse(entry.args) as unknown[]));
    expect((await store.recurring())[0].nextOn).toBe('2026-11-01');
  });

  it('rolls the call back with the outer transaction', async () => {
    const before = await store.dashboard();
    await expect(
      apply('createAccount', [{ name: 'A', type: 'SAVINGS' }], true),
    ).rejects.toThrow('after the write');
    expect(await store.dashboard()).toEqual(before);
    expect(await db.query('SELECT * FROM outbox')).toEqual([]);
  });

  it('lets a refusal through and writes nothing', async () => {
    const error = await apply('updateAccount', [main, { name: '' }]).catch(
      (thrown: unknown) => thrown,
    );
    expect(isApiError(error, 400)).toBe(true);
    expect(await db.query('SELECT * FROM outbox')).toEqual([]);
  });

  it('sends a stale version to the store, which refuses it', async () => {
    const error = await apply('updateAccount', [
      main,
      { name: 'X', version: 0 },
    ]).catch((thrown: unknown) => thrown);
    expect(isApiError(error, 409)).toBe(true);
  });
});

// Every write call compiles as a WriteCall, and every WriteCall is a method.
const _calls: Record<WriteCall, keyof WealthStore> = {
  createTransaction: 'createTransaction',
  updateTransaction: 'updateTransaction',
  reverseTransaction: 'reverseTransaction',
  createAccount: 'createAccount',
  updateAccount: 'updateAccount',
  createValuation: 'createValuation',
  updateValuation: 'updateValuation',
  createAsset: 'createAsset',
  updateAsset: 'updateAsset',
  createBucket: 'createBucket',
  updateBucket: 'updateBucket',
  archiveBucket: 'archiveBucket',
  createGoal: 'createGoal',
  updateGoal: 'updateGoal',
  deleteGoal: 'deleteGoal',
  completeGoal: 'completeGoal',
  reopenGoal: 'reopenGoal',
  createGoalPhoto: 'createGoalPhoto',
  deleteGoalPhoto: 'deleteGoalPhoto',
  createRecurring: 'createRecurring',
  updateRecurring: 'updateRecurring',
  deleteRecurring: 'deleteRecurring',
  confirmOccurrence: 'confirmOccurrence',
  skipOccurrence: 'skipOccurrence',
};
