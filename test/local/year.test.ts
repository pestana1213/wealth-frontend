// @vitest-environment node
import './node-page';
import { beforeEach, describe, expect, it } from 'vitest';
import { isApiError } from '@/lib/api';
import type { Db } from '@/lib/local/db';
import { openNodeDb } from '@/lib/local/node-db';
import { uuidv7 } from '@/lib/local/schema';
import { openLocalStore, type LocalStore } from '@/lib/local/store';
import type { YearFlow } from '@/lib/store';
import { CATEGORIES, type AccountType, type Category } from '@/lib/types';
import { generator } from './generator';

const TODAY = '2026-12-03';

let db: Db;
let store: LocalStore;
let main: string;
let broker: string;

async function account(type: AccountType, currentAmount = '1000') {
  const id = uuidv7();
  await store.createAccount({ id, name: type, type, currentAmount });
  return id;
}

beforeEach(async () => {
  db = openNodeDb();
  store = await openLocalStore(db, () => TODAY);
  main = await account('SAVINGS');
  broker = await account('INVESTMENT');
});

type Sides = { from?: string; to?: string; category?: Category };

async function move(occurredAt: string, amount: string, sides: Sides) {
  const id = uuidv7();
  await store.createTransaction({
    id,
    fromAccountId: sides.from ?? null,
    fromBucketId: null,
    toAccountId: sides.to ?? null,
    toBucketId: null,
    transactionAmount: amount,
    category: sides.category ?? 'OTHER',
    occurredAt,
  });
  return id;
}

const value = (accountId: string, valuedAt: string, worth: string) =>
  store.createValuation(accountId, { value: worth, valuedAt });

const cents = (euros: number) => Math.round(euros * 100);
const total = (entries: { amount: number }[]) =>
  entries.reduce((sum, { amount }) => sum + cents(amount), 0);

function expectClosed(flow: YearFlow, message?: string) {
  expect(total(flow.income), message).toBe(
    total(flow.expenses) + total(flow.invested) + cents(flow.saved),
  );
}

async function flowOf(year: number): Promise<YearFlow> {
  const flow = await store.yearFlow(year);
  if (!flow) throw new Error(`nothing in ${year}`);
  expectClosed(flow);
  return flow;
}

describe('the years there are', () => {
  it('has none before anything is recorded', async () => {
    // An opening balance has no date.
    expect(await store.years()).toEqual([]);
    expect(await store.yearFlow(2026)).toBeNull();
  });

  it('lists each year with a movement or a valuation, latest first', async () => {
    await move('2024-05-01', '1', { to: main });
    await value(broker, '2026-01-01', '5');
    await move('2026-02-01', '1', { to: main });
    expect(await store.years()).toEqual([2026, 2024]);
    expect(await store.yearFlow(2025)).toBeNull();
    expect(await store.yearFlow(2027)).toBeNull();
  });

  it('ignores deleted rows', async () => {
    await move('2024-05-01', '1', { to: main });
    await value(broker, '2025-05-01', '5000');
    await db.run("UPDATE transactions SET deleted_at = 'x'");
    await db.run("UPDATE account_valuations SET deleted_at = 'x'");
    await move('2026-03-01', '2', { to: main });
    expect(await store.years()).toEqual([2026]);
    expect(await flowOf(2026)).toMatchObject({
      from: '2026-03-01',
      income: [{ category: 'OTHER', amount: 2 }],
      marketGain: 0,
    });
  });
});

describe('the period', () => {
  it('starts on the first recorded day and ends today', async () => {
    await move('2026-04-10', '1', { to: main });
    expect(await flowOf(2026)).toMatchObject({
      year: 2026,
      from: '2026-04-10',
      to: TODAY,
    });
    await value(broker, '2026-04-02', '1000');
    expect((await flowOf(2026)).from).toBe('2026-04-02');
  });

  it('is the whole year once something came before it', async () => {
    await move('2024-06-01', '1', { to: main });
    await move('2025-06-01', '1', { to: main });
    expect(await flowOf(2025)).toMatchObject({
      from: '2025-01-01',
      to: '2025-12-31',
    });
  });

  it('counts its first and last day, and nothing dated after today', async () => {
    await move('2024-12-31', '1', { to: main });
    await move('2025-01-01', '2', { to: main });
    await move('2025-12-31', '4', { to: main });
    await move('2026-01-01', '8', { to: main });
    expect((await flowOf(2025)).saved).toBe(6);
    const earlier = await openLocalStore(db, () => '2025-12-30');
    expect(await earlier.yearFlow(2025)).toMatchObject({
      to: '2025-12-30',
      saved: 2,
    });
    expect(await earlier.yearFlow(2026)).toBeNull();
  });
});

describe('income and expenses', () => {
  it('adds up each category, largest first, ties by name', async () => {
    await move('2026-01-05', '0.10', { to: main, category: 'INVESTMENT' });
    await move('2026-01-06', '0.20', { to: main, category: 'INVESTMENT' });
    await move('2026-01-07', '5', { to: main });
    await move('2026-01-08', '2', { from: main, category: 'HOUSE' });
    await move('2026-01-08', '2', { from: main, category: 'CAR' });
    await move('2026-01-08', '3', { from: main });
    expect(await flowOf(2026)).toMatchObject({
      income: [
        { category: 'OTHER', amount: 5 },
        { category: 'INVESTMENT', amount: 0.3 },
      ],
      expenses: [
        { category: 'OTHER', amount: 3 },
        { category: 'CAR', amount: 2 },
        { category: 'HOUSE', amount: 2 },
      ],
      invested: [],
      saved: -1.7,
    });
  });

  it('drops what a reversal in the same year undid', async () => {
    const income = await move('2026-01-05', '50', { to: main });
    const expense = await move('2026-01-06', '20', {
      from: main,
      category: 'CAR',
    });
    await store.reverseTransaction(income);
    await store.reverseTransaction(expense);
    expect(await flowOf(2026)).toMatchObject({
      income: [],
      expenses: [],
      saved: 0,
    });
  });

  it('counts a reversal in the next year there, below zero', async () => {
    const expense = await move('2025-12-30', '20', {
      from: main,
      category: 'CAR',
    });
    await store.reverseTransaction(expense, { occurredAt: '2026-01-02' });
    expect(await flowOf(2025)).toMatchObject({
      expenses: [{ category: 'CAR', amount: 20 }],
      saved: -20,
    });
    expect(await flowOf(2026)).toMatchObject({
      income: [],
      expenses: [{ category: 'CAR', amount: -20 }],
      saved: 20,
    });
  });

  it("takes a reversal's category from the original as it is now", async () => {
    const income = await move('2025-12-30', '20', { to: main });
    await store.reverseTransaction(income, { occurredAt: '2026-01-02' });
    await db.run("UPDATE transactions SET category = 'HOUSE' WHERE id = ?", [
      income,
    ]);
    expect((await flowOf(2026)).income).toEqual([
      { category: 'HOUSE', amount: -20 },
    ]);
  });
});

describe('what the accounts gained', () => {
  it('follows transfers into and out of an investment account', async () => {
    const other = await account('INVESTMENT');
    await move('2026-02-01', '300', { from: main, to: broker });
    await move('2026-02-02', '100', { from: broker, to: main });
    await move('2026-02-03', '50', { from: other, to: main });
    expect(await flowOf(2026)).toMatchObject({
      income: [],
      expenses: [],
      invested: [
        { accountId: broker, amount: 200 },
        { accountId: other, amount: -50 },
      ],
      saved: -150,
    });
  });

  it('leaves out an investment account that ended where it began', async () => {
    const transfer = await move('2026-02-01', '300', {
      from: main,
      to: broker,
    });
    await store.reverseTransaction(transfer);
    expect(await flowOf(2026)).toMatchObject({
      income: [],
      expenses: [],
      invested: [],
      saved: 0,
    });
  });

  it('takes an expense paid from an investment account out of it', async () => {
    await move('2026-02-01', '40', { from: broker, category: 'CAR' });
    expect(await flowOf(2026)).toMatchObject({
      expenses: [{ category: 'CAR', amount: 40 }],
      invested: [{ accountId: broker, amount: -40 }],
      saved: 0,
    });
  });

  it('adds up the other accounts, below zero when overspent', async () => {
    const second = await account('SAVINGS');
    await move('2026-02-01', '100', { to: main });
    await move('2026-02-01', '70', { from: main, to: second });
    await move('2026-02-02', '160', { from: second });
    expect((await flowOf(2026)).saved).toBe(-60);
  });

  it('ignores a move between buckets of one account', async () => {
    const { id } = await store.createBucket({
      accountId: broker,
      name: 'Trip',
      currentAmount: '0',
    });
    await store.createTransaction({
      fromAccountId: broker,
      fromBucketId: null,
      toAccountId: null,
      toBucketId: id,
      transactionAmount: '10',
      category: 'OTHER',
      occurredAt: '2026-02-01',
    });
    expect(await flowOf(2026)).toMatchObject({ invested: [], saved: 0 });
  });
});

describe('the market gain', () => {
  it('is what the gap to the money put in grew by', async () => {
    await value(broker, '2024-06-01', '1010');
    await value(broker, '2025-06-01', '1100');
    await move('2026-02-01', '200', { from: main, to: broker });
    await value(broker, '2026-03-01', '9000');
    await value(broker, '2026-12-01', '1350');
    expect(await flowOf(2026)).toMatchObject({
      marketGain: 50,
      firstValuedHere: [],
    });
  });

  it('counts the whole gap of an account first valued in the year', async () => {
    const second = await account('INVESTMENT');
    await value(broker, '2025-06-01', '1100');
    await value(broker, '2026-06-01', '1050');
    await value(second, '2026-07-01', '1200');
    expect(await flowOf(2026)).toMatchObject({
      marketGain: 150,
      firstValuedHere: [second],
    });
    expect(await flowOf(2025)).toMatchObject({
      marketGain: 100,
      firstValuedHere: [broker],
    });
  });

  it('is nothing in a year without valuations', async () => {
    await value(broker, '2025-06-01', '1100');
    await move('2026-02-01', '200', { to: broker });
    expect(await flowOf(2026)).toMatchObject({
      marketGain: 0,
      firstValuedHere: [],
    });
  });
});

/*
 * Over random histories, every year closes to the cent, and the years
 * together give what the dashboard shows: each account's balance less its
 * opening one, and the market gain.
 */
it('closes every year, and the years add up to the dashboard', async () => {
  const OPENING = 1000;
  let refused = 0;
  let years = 0;
  for (let seed = 1; seed <= 15; seed++) {
    const random = generator(seed);
    db = openNodeDb();
    store = await openLocalStore(db, () => TODAY);
    const investments = [
      await account('INVESTMENT'),
      await account('INVESTMENT'),
    ];
    const accounts = [
      ...investments,
      await account('SAVINGS'),
      await account('SAVINGS'),
    ];
    const day = () =>
      `${2024 + random.below(3)}-${String(1 + random.below(11)).padStart(2, '0')}-${String(1 + random.below(28)).padStart(2, '0')}`;
    const moved: string[] = [];
    for (let step = 0; step < 60; step++) {
      const kind = random.below(8);
      try {
        if (kind === 0)
          await value(random.pick(investments), day(), random.amount(3000));
        else if (kind <= 2 && moved.length)
          await store.reverseTransaction(random.pick(moved), {
            occurredAt: day(),
          });
        else
          moved.push(
            await move(day(), random.amount(500), {
              from: random.below(3) ? random.pick(accounts) : undefined,
              to: random.below(3) ? random.pick(accounts) : undefined,
              category: random.pick([...CATEGORIES]),
            }),
          );
      } catch (error) {
        if (!isApiError(error)) throw error;
        refused++;
      }
    }

    const gained = new Map<string, number>();
    let saved = 0;
    let marketGain = 0;
    for (const year of await store.years()) {
      const flow = (await store.yearFlow(year))!;
      expectClosed(flow, `seed ${seed}, ${year}`);
      for (const { accountId, amount } of flow.invested)
        gained.set(accountId, (gained.get(accountId) ?? 0) + cents(amount));
      saved += cents(flow.saved);
      marketGain += cents(flow.marketGain);
      years++;
    }
    const dashboard = await store.dashboard();
    const growth = (ids: string[]) =>
      dashboard.accounts
        .filter(({ id }) => ids.includes(id))
        .reduce((sum, a) => sum + cents(a.currentAmount - OPENING), 0);
    for (const id of investments)
      expect(gained.get(id) ?? 0, `seed ${seed}`).toBe(growth([id]));
    expect(saved, `seed ${seed}`).toBe(growth(accounts.slice(2)));
    expect(marketGain, `seed ${seed}`).toBe(cents(dashboard.marketGain!));
  }
  expect(refused).toBeGreaterThan(50);
  expect(years).toBe(45);
});
