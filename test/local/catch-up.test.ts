// @vitest-environment node
import './node-page';
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '@/lib/local/db';
import { openNodeDb } from '@/lib/local/node-db';
import { openLocalStore, type LocalStore } from '@/lib/local/store';
import type { RecurringInput } from '@/lib/types';

// AUTO recurrings on the device: catchUpAuto records what the server's daily
// job would, through the store's today.

let today: string;
let db: Db;
let store: LocalStore;
let main: string;

beforeEach(async () => {
  today = '2026-12-03';
  db = openNodeDb();
  store = await openLocalStore(db, () => today);
  await store.createAccount({
    name: 'Main',
    type: 'SAVINGS',
    currentAmount: '0.00',
  });
  main = (await store.dashboard()).accounts[0].id;
});

const create = (fields: Partial<RecurringInput>) =>
  store.createRecurring({
    name: 'Salary',
    fromAccountId: null,
    fromBucketId: null,
    toAccountId: main,
    toBucketId: null,
    transactionAmount: '10.00',
    category: 'OTHER',
    frequency: 'MONTHLY',
    day: 31,
    startsOn: '2026-08-01',
    endsOn: null,
    mode: 'AUTO',
    ...fields,
  });

const history = async () =>
  (await store.transactions(0)).content.map(
    (item) =>
      `${item.occurredAt} ${item.description} ${item.transactionAmount}`,
  );

const nextOn = async (name: string) =>
  (await store.recurring()).find((item) => item.name === name)?.nextOn;

it('records each period it missed once, on its own date', async () => {
  await create({});
  await store.catchUpAuto();

  expect(await history()).toEqual([
    '2026-11-30 Salary 10',
    '2026-10-31 Salary 10',
    '2026-09-30 Salary 10',
    '2026-08-31 Salary 10',
  ]);
  expect(await nextOn('Salary')).toBe('2026-12-31');
  expect((await store.dashboard()).totalAmount).toBe(40);
});

it('records nothing when run again', async () => {
  await create({});
  expect(await store.catchUpAuto()).toEqual([]);
  expect(await store.catchUpAuto()).toEqual([]);

  expect(await history()).toHaveLength(4);
  expect((await store.dashboard()).totalAmount).toBe(40);
});

it('records only what came due since the last run', async () => {
  await create({});
  await store.catchUpAuto();
  today = '2027-01-31';
  await store.catchUpAuto();
  await store.catchUpAuto();

  expect((await history()).slice(0, 3)).toEqual([
    '2027-01-31 Salary 10',
    '2026-12-31 Salary 10',
    '2026-11-30 Salary 10',
  ]);
  expect(await history()).toHaveLength(6);
  expect(await nextOn('Salary')).toBe('2027-02-28');
});

it('leaves a CONFIRM recurring for the person', async () => {
  await create({ mode: 'CONFIRM' });
  await store.catchUpAuto();

  expect(await history()).toEqual([]);
  expect(await store.dueOccurrences()).toHaveLength(4);
});

it('links each movement to the occurrence it records', async () => {
  await create({ name: 'Auto', startsOn: '2026-11-01' });
  await create({ name: 'Asked', mode: 'CONFIRM', startsOn: '2026-11-01' });
  await store.catchUpAuto();
  const asked = (await store.recurring()).find((item) => item.name === 'Asked');
  await store.confirmOccurrence(asked!.id, { occurredAt: '2026-12-02' });

  const links = await db.query<{
    name: string;
    occurrenceOn: string;
    occurredAt: string;
  }>(
    `SELECT r.name, t.occurrence_on AS occurrenceOn, t.occurred_at AS occurredAt
     FROM transactions t JOIN recurring r ON r.id = t.recurring_id
     ORDER BY r.name`,
  );
  expect(links).toEqual([
    { name: 'Asked', occurrenceOn: '2026-11-30', occurredAt: '2026-12-02' },
    { name: 'Auto', occurrenceOn: '2026-11-30', occurredAt: '2026-11-30' },
  ]);
});

it('records in date order across recurrings, each against the balances before it', async () => {
  const { id: car } = await store.createBucket({
    accountId: main,
    name: 'Car',
    currentAmount: '0.00',
  });
  // Alphabetically first, but due a day after each top-up.
  await create({
    name: 'A spend',
    toAccountId: null,
    fromBucketId: car,
    day: 2,
    startsOn: '2026-11-01',
  });
  await create({
    name: 'Top up',
    toAccountId: null,
    toBucketId: car,
    day: 1,
    startsOn: '2026-11-01',
  });
  await store.catchUpAuto();

  expect(await history()).toEqual([
    '2026-12-02 A spend 10',
    '2026-12-01 Top up 10',
    '2026-11-02 A spend 10',
    '2026-11-01 Top up 10',
  ]);
  expect((await store.dashboard()).accounts[0].buckets[0].currentAmount).toBe(
    0,
  );
});

it('keeps an occurrence the ledger refuses pending, and records it once it can', async () => {
  const { id: car } = await store.createBucket({
    accountId: main,
    name: 'Car',
    currentAmount: '0.00',
  });
  await create({
    name: 'Loan',
    toAccountId: null,
    fromBucketId: car,
    day: 1,
    startsOn: '2026-11-01',
  });
  await create({ startsOn: '2026-11-01' });
  const loan = (await store.recurring()).find((item) => item.name === 'Loan');

  // The bucket cannot go below zero; the salary goes on without it, and the
  // loan is named once, by its oldest occurrence.
  expect(await store.catchUpAuto()).toEqual([
    {
      recurringId: loan!.id,
      name: 'Loan',
      dueOn: '2026-11-01',
      reason: 'bucketBelowZero',
    },
  ]);
  expect(await history()).toEqual(['2026-11-30 Salary 10']);
  expect(await nextOn('Loan')).toBe('2026-11-01');
  expect(await store.dueOccurrences()).toEqual([]);

  await store.updateBucket(car, { currentAmount: '25.00' });
  expect(await store.catchUpAuto()).toEqual([]);
  await store.catchUpAuto();

  expect(await history()).toEqual([
    '2026-12-01 Loan 10',
    '2026-11-30 Salary 10',
    '2026-11-01 Loan 10',
  ]);
  expect(await nextOn('Loan')).toBe('2027-01-01');
  expect((await store.dashboard()).accounts[0].buckets[0].currentAmount).toBe(
    5,
  );
});

it('never records a later occurrence past one still pending', async () => {
  const { id: car } = await store.createBucket({
    accountId: main,
    name: 'Car',
    currentAmount: '0.00',
  });
  await create({
    name: 'Loan',
    toAccountId: null,
    fromBucketId: car,
    day: 1,
    startsOn: '2026-11-01',
  });
  await create({
    name: 'Top up',
    toAccountId: null,
    toBucketId: car,
    day: 15,
    startsOn: '2026-11-01',
    endsOn: '2026-11-30',
  });
  await store.catchUpAuto();

  // The top-up on 15 November could pay December's loan, but November's is
  // still waiting: the loan stays in order.
  expect(await history()).toEqual(['2026-11-15 Top up 10']);
  expect(await nextOn('Loan')).toBe('2026-11-01');

  await store.catchUpAuto();
  expect(await history()).toEqual([
    '2026-11-15 Top up 10',
    '2026-11-01 Loan 10',
  ]);
  expect(await nextOn('Loan')).toBe('2026-12-01');
});

it('names a recurring whose bucket was archived', async () => {
  const { id: car } = await store.createBucket({
    accountId: main,
    name: 'Car',
    currentAmount: '0.00',
  });
  await create({
    name: 'Savings',
    toAccountId: null,
    toBucketId: car,
    day: 1,
    startsOn: '2026-12-01',
  });
  await store.archiveBucket(car);

  expect(await store.catchUpAuto()).toMatchObject([
    { name: 'Savings', dueOn: '2026-12-01', reason: 'bucketNotFound' },
  ]);
  expect(await history()).toEqual([]);
});

// As the server's AUTO job, which runs on no device.
it('records an AUTO occurrence on no device, and a movement on this one', async () => {
  await create({ startsOn: '2026-11-01' });
  await store.catchUpAuto();
  await store.createTransaction({
    fromAccountId: null,
    fromBucketId: null,
    toAccountId: main,
    toBucketId: null,
    transactionAmount: '1.00',
    category: 'OTHER',
    occurredAt: today,
    description: 'by hand',
  });
  const { id: device } = await store.register();
  expect(
    (await store.transactions(0)).content.map((item) => [
      item.description,
      item.deviceId,
    ]),
  ).toEqual([
    ['by hand', device],
    ['Salary', null],
  ]);
});
