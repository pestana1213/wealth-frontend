// @vitest-environment node
import { beforeEach, expect, it } from 'vitest';
import type { Db, SqlValue } from '@/lib/local/db';
import { migrate } from '@/lib/local/migrate';
import { openNodeDb } from '@/lib/local/node-db';

// The constraints carried over from wealth-service's tables: a last guard
// under the store's rules, so a bug there cannot write history the service
// would refuse.

type Row = Record<string, SqlValue>;
let db: Db;

const insert = (table: string, row: Row) => {
  const full: Row = {
    created_at: '2026-12-03T10:00:00.000Z',
    updated_at: '2026-12-03T10:00:00.000Z',
    ...row,
  };
  const columns = Object.keys(full);
  return db.run(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    Object.values(full),
  );
};
const account = (row: Row) =>
  insert('accounts', { type: 'SAVINGS', current_amount: 0, ...row });
const bucket = (row: Row) =>
  insert('buckets', { account_id: 'savings', current_amount: 0, ...row });
const movement = (row: Row) =>
  insert('transactions', {
    transaction_amount: 1000,
    category: 'OTHER',
    occurred_at: '2026-12-01',
    ...row,
  });
const expense = (row: Row) =>
  movement({ provider_account_id: 'savings', type: 'EXPENSE', ...row });
const recurring = (row: Row) =>
  insert('recurring', {
    name: 'Rent',
    provider_account_id: 'savings',
    transaction_amount: 80000,
    category: 'HOUSE',
    frequency: 'MONTHLY',
    day: 31,
    starts_on: '2026-01-31',
    mode: 'CONFIRM',
    ...row,
  });
const valuation = (row: Row) =>
  insert('account_valuations', {
    account_id: 'broker',
    value: 0,
    invested_money: 0,
    valued_at: '2026-12-01',
    ...row,
  });

beforeEach(async () => {
  db = openNodeDb();
  await migrate(db);
  await account({ id: 'savings', name: 'Savings', current_amount: -500 });
  await account({ id: 'broker', name: 'Broker', type: 'INVESTMENT' });
  await bucket({ id: 'house', name: 'House' });
  await recurring({ id: 'rent' });
  await movement({
    id: 'salary',
    destination_account_id: 'savings',
    type: 'INCOME',
  });
});

it('accepts what the service accepts', async () => {
  await insert('goals', { id: 'g', bucket_id: 'house', goal_amount: 100 });
  await movement({
    id: 'into-bucket',
    provider_account_id: 'savings',
    destination_account_id: 'savings',
    destination_bucket_id: 'house',
    type: 'TRANSFER',
  });
  await expense({ id: 'reversal', reversal_of: 'salary' });
  await expense({
    id: 'rent-jan',
    recurring_id: 'rent',
    occurrence_on: '2026-01-31',
  });
  await insert('recurring_skips', {
    id: 's',
    recurring_id: 'rent',
    occurrence_on: '2026-02-28',
  });
  await valuation({ id: 'v' });
  await insert('balance_adjustments', {
    id: 'a',
    account_id: 'savings',
    amount: -500,
    previous_amount: 0,
  });
  expect(await db.query('SELECT COUNT(*) AS n FROM transactions')).toEqual([
    { n: 4 },
  ]);
});

it.each<[string, () => Promise<unknown>]>([
  [
    'a bucket below zero',
    () => bucket({ id: 'b', name: 'B', current_amount: -1 }),
  ],
  [
    'a bucket on a missing account',
    () => bucket({ id: 'b', name: 'B', account_id: 'none' }),
  ],
  [
    'a goal of zero',
    () => insert('goals', { id: 'g', bucket_id: 'house', goal_amount: 0 }),
  ],
  [
    'an expense on a goal not completed',
    () =>
      insert('goals', {
        id: 'g',
        bucket_id: 'house',
        goal_amount: 100,
        spent_transaction_id: 'salary',
      }),
  ],
  [
    'a photo of a missing goal',
    () => insert('goal_photos', { id: 'p', goal_id: 'none' }),
  ],
  ['a movement of zero', () => expense({ id: 'm', transaction_amount: 0 })],
  ['an unknown category', () => expense({ id: 'm', category: 'FOOD' })],
  [
    'an income with an origin',
    () =>
      movement({
        id: 'm',
        provider_account_id: 'broker',
        destination_account_id: 'savings',
        type: 'INCOME',
      }),
  ],
  [
    'an expense with a destination',
    () => expense({ id: 'm', destination_account_id: 'broker' }),
  ],
  [
    'a transfer to the same account and bucket',
    () =>
      movement({
        id: 'm',
        provider_account_id: 'savings',
        destination_account_id: 'savings',
        type: 'TRANSFER',
      }),
  ],
  [
    'a second reversal',
    async () => {
      await expense({ id: 'r1', reversal_of: 'salary' });
      await expense({ id: 'r2', reversal_of: 'salary' });
    },
  ],
  [
    'an occurrence recorded twice',
    async () => {
      await expense({
        id: 'o1',
        recurring_id: 'rent',
        occurrence_on: '2026-01-31',
      });
      await expense({
        id: 'o2',
        recurring_id: 'rent',
        occurrence_on: '2026-01-31',
      });
    },
  ],
  [
    'an occurrence without its date',
    () => expense({ id: 'm', recurring_id: 'rent' }),
  ],
  [
    'two valuations on one date',
    async () => {
      await valuation({ id: 'v1' });
      await valuation({ id: 'v2' });
    },
  ],
  [
    'a weekly recurring on day 8',
    () => recurring({ id: 'r', frequency: 'WEEKLY', day: 8 }),
  ],
  [
    'a recurring that ends before it starts',
    () => recurring({ id: 'r', ends_on: '2026-01-01' }),
  ],
  [
    'a recurring with a bucket but not its account',
    () =>
      recurring({
        id: 'r',
        provider_account_id: null,
        destination_account_id: 'savings',
        source_bucket_id: 'house',
      }),
  ],
  [
    'an adjustment of both an account and a bucket',
    () =>
      insert('balance_adjustments', {
        id: 'a',
        account_id: 'savings',
        bucket_id: 'house',
        amount: 0,
        previous_amount: 0,
      }),
  ],
])('refuses %s', async (_, write) => {
  await expect(write()).rejects.toThrow(/constraint failed/);
});
