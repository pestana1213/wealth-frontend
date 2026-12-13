// @vitest-environment node
import './node-page';
import { beforeAll, expect, it } from 'vitest';
import type { Db } from '@/lib/local/db';
import { openNodeDb } from '@/lib/local/node-db';
import { importSnapshot } from '@/lib/local/snapshot';
import { openLocalStore } from '@/lib/local/store';
import type { request } from '@/lib/api';
import { openServerStore } from '@/lib/store/server';
import { snapshotOf } from './snapshot-of';

/*
 * A year of history, 5 000 movements across 5 accounts and 20 buckets, pulled
 * as GET /v1/snapshot's text and imported on node:sqlite: into an empty copy,
 * and over a full one as every later pull does. Each must finish within 1 s.
 * So must a whole pull() over a full copy, which server mode runs every
 * minute while the app is in sight (F4): parsing the answer, importing it
 * and applying what waits in the outbox.
 */

const TODAY = '2026-12-03';
const MOVEMENTS = 5_000;
const LIMIT_MS = 1_000;

let text: string;

const daysBefore = (days: number) =>
  new Date(Date.parse(`${TODAY}T00:00:00Z`) - days * 86_400_000)
    .toISOString()
    .slice(0, 10);

beforeAll(async () => {
  const source = openNodeDb();
  const store = await openLocalStore(source, () => TODAY);
  for (let i = 0; i < 5; i++)
    await store.createAccount({
      name: `Account ${i}`,
      type: 'SAVINGS',
      currentAmount: '10000.00',
    });
  const accounts = (await store.dashboard()).accounts.map((item) => item.id);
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
      description: `Movement ${i}`,
    });
  }
  text = JSON.stringify(await snapshotOf(source));
}, 120_000);

async function timed(name: string, copy: Db) {
  const start = performance.now();
  await importSnapshot(copy, JSON.parse(text), 'u1', new Date().toISOString());
  const ms = performance.now() - start;
  console.info(`${name}: ${ms.toFixed(1)} ms`);
  expect(ms).toBeLessThan(LIMIT_MS);
}

it(`imports a snapshot of ${MOVEMENTS} movements in under ${LIMIT_MS} ms`, async () => {
  const copy = openNodeDb();
  await openLocalStore(copy, () => TODAY);
  await timed('first import', copy);
  await timed('import over a full copy', copy);
  const [{ count }] = await copy.query<{ count: number }>(
    'SELECT COUNT(*) AS count FROM transactions',
  );
  expect(count).toBe(MOVEMENTS);
  console.info(`snapshot: ${(text.length / 1024).toFixed(0)} KiB`);
});

it(`pulls a snapshot of ${MOVEMENTS} movements over a full copy in under ${LIMIT_MS} ms`, async () => {
  // The answer's text is parsed as fetch's response.json() would.
  const send = (async () => JSON.parse(text)) as unknown as typeof request;
  const copy = openNodeDb();
  const store = await openServerStore(copy, send, () => TODAY);
  await store.pull('u1');
  const start = performance.now();
  await store.pull('u1');
  const ms = performance.now() - start;
  console.info(`pull over a full copy: ${ms.toFixed(1)} ms`);
  expect(ms).toBeLessThan(LIMIT_MS);
  expect((await store.transactions(0)).totalElements).toBe(MOVEMENTS);
});
