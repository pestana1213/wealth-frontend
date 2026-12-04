// @vitest-environment node
import './node-page';
import { expect, it } from 'vitest';
import { isApiError } from '@/lib/api';
import type { Db } from '@/lib/local/db';
import { openNodeDb } from '@/lib/local/node-db';
import { openLocalStore } from '@/lib/local/store';
import type { WealthStore } from '@/lib/store';

/*
 * Every cached balance must equal the balance rebuilt from history: the sum
 * of (amount - previous) over its balance_adjustments, plus the movements
 * into it, minus the movements out of it. A sync will exchange that history,
 * not balances. Random sequences of changes, some of which the rules refuse,
 * must keep it true.
 */

// A small seeded generator (mulberry32), so a failing seed can be replayed.
function generator(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const below = (n: number) => Math.floor(next() * n);
  return {
    below,
    pick: <T>(items: T[]) => items[below(items.length)],
    amount: (max: number) => (below(max * 100) / 100 + 0.01).toFixed(2),
  };
}

// Each account and bucket whose cached balance differs from its history.
const history = (column: string, into: string, out: string) => `
  (SELECT COALESCE(SUM(amount - previous_amount), 0) FROM balance_adjustments WHERE ${column} = o.id)
  + (SELECT COALESCE(SUM(transaction_amount), 0) FROM transactions WHERE ${into} = o.id)
  - (SELECT COALESCE(SUM(transaction_amount), 0) FROM transactions WHERE ${out} = o.id)`;
const drift = (db: Db) =>
  db.query<{ id: string; cached: number; rebuilt: number }>(`
    SELECT * FROM (
      SELECT id, current_amount AS cached,
        ${history('account_id', 'destination_account_id', 'provider_account_id')} AS rebuilt
      FROM accounts o
      UNION ALL
      SELECT id, current_amount,
        ${history('bucket_id', 'destination_bucket_id', 'source_bucket_id')}
      FROM buckets o
    ) WHERE cached <> rebuilt`);

const ids = async (db: Db, table: string) =>
  (await db.query<{ id: string }>(`SELECT id FROM ${table}`)).map((r) => r.id);

// One random change, valid or not: the rules decide.
async function change(
  store: WealthStore,
  db: Db,
  random: ReturnType<typeof generator>,
) {
  const accounts = await ids(db, 'accounts');
  const buckets = await ids(db, 'buckets');
  const side = () => {
    const kind = random.below(3);
    if (kind === 0 || !buckets.length)
      return kind === 2 ? {} : { accountId: random.pick(accounts) };
    return { bucketId: random.pick(buckets) };
  };
  switch (random.below(10)) {
    case 0:
      return store.createAccount({
        name: `Account ${accounts.length}`,
        type: 'SAVINGS',
        currentAmount: `${random.below(2) ? '-' : ''}${random.amount(100)}`,
      });
    case 1:
      return store.createBucket({
        accountId: random.pick(accounts),
        name: `Bucket ${buckets.length}`,
        currentAmount: random.amount(50),
      });
    case 2:
      return store.updateBucket(random.pick(buckets), {
        currentAmount: random.amount(80),
      });
    case 3:
      return store.updateBucket(random.pick(buckets), {
        accountId: random.pick(accounts),
      });
    case 4:
      return store.archiveBucket(random.pick(buckets));
    case 5: {
      const transactions = await ids(db, 'transactions');
      if (transactions.length)
        return store.reverseTransaction(random.pick(transactions));
      return;
    }
    default: {
      const from = side();
      const to = side();
      return store.createTransaction({
        fromAccountId: from.accountId ?? null,
        fromBucketId: from.bucketId ?? null,
        toAccountId: to.accountId ?? null,
        toBucketId: to.bucketId ?? null,
        transactionAmount: random.amount(60),
        category: 'OTHER',
        occurredAt: `2026-11-${String(1 + random.below(30)).padStart(2, '0')}`,
      });
    }
  }
}

it('keeps every cached balance equal to its rebuilt history', async () => {
  let done = 0;
  let refused = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const db = openNodeDb();
    const store = await openLocalStore(db, () => '2026-12-03');
    const random = generator(seed);
    await store.createAccount({
      name: 'Main',
      type: 'SAVINGS',
      currentAmount: '100.00',
    });
    for (let step = 0; step < 150; step++) {
      try {
        await change(store, db, random);
        done++;
      } catch (error) {
        if (!isApiError(error)) throw error;
        refused++;
      }
    }
    expect(await drift(db), `seed ${seed}`).toEqual([]);
  }
  // Both kinds of outcome happened, so both were checked.
  expect(done).toBeGreaterThan(1000);
  expect(refused).toBeGreaterThan(100);
});

it('notices a balance that drifts from its history', async () => {
  const db = openNodeDb();
  const store = await openLocalStore(db, () => '2026-12-03');
  await store.createAccount({
    name: 'Main',
    type: 'SAVINGS',
    currentAmount: '10.00',
  });
  await db.run('UPDATE accounts SET current_amount = current_amount + 1');
  expect(await drift(db)).toHaveLength(1);
});
