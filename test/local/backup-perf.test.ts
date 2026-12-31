// @vitest-environment node
import './node-page';
import { beforeAll, expect, it, vi } from 'vitest';
import { exportBackup, importBackup, readBackup } from '@/lib/local/backup';
import type { Db } from '@/lib/local/db';
import { openNodeDb } from '@/lib/local/node-db';
import { memoryPhotoFiles } from '@/lib/local/photo-files';
import { openLocalStore } from '@/lib/local/store';

vi.mock('@/lib/platform', () => ({ isNative: () => false }));

/*
 * A year of history, 5 000 movements across 5 accounts and 20 buckets,
 * exported to a file's text and imported from it into another database on
 * node:sqlite. Each must finish within 2 s.
 */

const TODAY = '2026-12-03';
const MOVEMENTS = 5_000;
const LIMIT_MS = 2_000;

let source: Db;

const daysBefore = (days: number) =>
  new Date(Date.parse(`${TODAY}T00:00:00Z`) - days * 86_400_000)
    .toISOString()
    .slice(0, 10);

beforeAll(async () => {
  source = openNodeDb();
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
    });
  }
}, 120_000);

async function timed<T>(name: string, work: () => Promise<T>) {
  const start = performance.now();
  const result = await work();
  const ms = performance.now() - start;
  console.info(`${name}: ${ms.toFixed(1)} ms`);
  expect(ms).toBeLessThan(LIMIT_MS);
  return result;
}

it(`exports and imports ${MOVEMENTS} movements in under ${LIMIT_MS} ms each`, async () => {
  const text = await timed('export', async () =>
    JSON.stringify(
      await exportBackup(source, memoryPhotoFiles(), new Date().toISOString()),
    ),
  );
  const target = openNodeDb();
  await openLocalStore(target, () => TODAY);
  await timed('import', async () => {
    const opened = await readBackup(target, text);
    if (!opened.ok) throw new Error(opened.reason);
    await importBackup(target, memoryPhotoFiles(), opened.backup);
  });
  const [{ count }] = await target.query<{ count: number }>(
    'SELECT COUNT(*) AS count FROM transactions',
  );
  expect(count).toBe(MOVEMENTS);
  console.info(`file: ${(text.length / 1024).toFixed(0)} KiB`);
});
