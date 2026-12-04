// @vitest-environment node
import './node-page';
import { beforeAll, expect, it } from 'vitest';
import { openNodeDb } from '@/lib/local/node-db';
import { openLocalStore } from '@/lib/local/store';
import type { WealthStore } from '@/lib/store';

/*
 * The two reads every screen waits on, over a year of history: 5 000
 * movements across 5 accounts and 20 buckets, on node:sqlite. Each is timed
 * warm, many times; the median must stay under 50 ms.
 */

const TODAY = '2026-12-03';
const MOVEMENTS = 5_000;
const RUNS = 30;
const LIMIT_MS = 50;

let store: WealthStore;

const daysBefore = (days: number) =>
  new Date(Date.parse(`${TODAY}T00:00:00Z`) - days * 86_400_000)
    .toISOString()
    .slice(0, 10);

beforeAll(async () => {
  store = await openLocalStore(openNodeDb(), () => TODAY);
  const accounts: string[] = [];
  for (let i = 0; i < 5; i++) {
    await store.createAccount({
      name: `Account ${i}`,
      type: 'SAVINGS',
      currentAmount: '10000.00',
    });
  }
  for (const account of (await store.dashboard()).accounts)
    accounts.push(account.id);
  const buckets: string[] = [];
  for (let i = 0; i < 20; i++)
    buckets.push(
      (
        await store.createBucket({
          accountId: accounts[i % 5],
          name: `Bucket ${i}`,
          currentAmount: '0.00',
        })
      ).id,
    );

  // Valid by construction: a bucket is paid into before it pays out.
  const none = {
    fromAccountId: null,
    fromBucketId: null,
    toAccountId: null,
    toBucketId: null,
  };
  for (let i = 0; i < MOVEMENTS; i++) {
    const bucket = Math.floor(i / 4) % 20;
    const sides = [
      { toBucketId: buckets[bucket], transactionAmount: '50.00' },
      { fromBucketId: buckets[bucket], transactionAmount: '10.00' },
      {
        fromAccountId: accounts[i % 5],
        toAccountId: accounts[(i + 1) % 5],
        transactionAmount: '7.00',
      },
      {
        fromBucketId: buckets[bucket],
        toBucketId: buckets[(bucket + 1) % 20],
        transactionAmount: '5.00',
      },
    ][i % 4];
    await store.createTransaction({
      ...none,
      ...sides,
      category: 'OTHER',
      occurredAt: daysBefore(i % 365),
    });
  }
}, 120_000);

async function median(read: () => Promise<unknown>) {
  for (let i = 0; i < 5; i++) await read();
  const times: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const start = performance.now();
    await read();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  return {
    median: times[Math.floor(RUNS / 2)],
    min: times[0],
    max: times[RUNS - 1],
  };
}

it(`has ${MOVEMENTS} movements to read`, async () => {
  expect((await store.transactions(0)).totalElements).toBe(MOVEMENTS);
});

it.each([
  ['dashboard()', () => store.dashboard()],
  ['transactions(0)', () => store.transactions(0)],
])(`reads %s in under ${LIMIT_MS} ms`, async (name, read) => {
  const time = await median(read);
  console.info(
    `${name}: median ${time.median.toFixed(2)} ms, min ${time.min.toFixed(2)}, max ${time.max.toFixed(2)} over ${RUNS} warm runs`,
  );
  expect(time.median).toBeLessThan(LIMIT_MS);
});
