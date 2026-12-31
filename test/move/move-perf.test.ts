// @vitest-environment node
import '../local/node-page';
import { expect, it } from 'vitest';
import { openNodeDb } from '@/lib/local/node-db';
import { memoryPhotoFiles } from '@/lib/local/photo-files';
import { openLocalStore } from '@/lib/local/store';
import { differences, prepareMove, readData, runMove } from '@/lib/move';
import { openServerStore } from '@/lib/store/server';
import { yearOfHistory } from './device';
import { fakeServer } from './fake-server';

/*
 * A move of a year of history, 5 000 movements across 5 accounts and 20
 * buckets, into the in-process server: planning and rehearsing, then
 * queueing and sending. The time is printed; the limit only catches a
 * move that has become many times slower.
 */

const TODAY = '2026-12-10';
const MOVEMENTS = 5_000;
const LIMIT_MS = 20_000;

it('moves5000MovementsInTime', async () => {
  const deviceDb = openNodeDb();
  await yearOfHistory(
    await openLocalStore(deviceDb, () => TODAY),
    TODAY,
    MOVEMENTS,
  );
  const fake = await fakeServer(() => TODAY);
  const server = await openServerStore(openNodeDb(), fake.send, () => TODAY);

  const files = { device: memoryPhotoFiles(), server: memoryPhotoFiles() };

  const started = performance.now();
  const prepared = await prepareMove(
    deviceDb,
    server,
    'server-user',
    TODAY,
    files,
  );
  const planned = performance.now();
  expect(await runMove(deviceDb, server, prepared, files)).toEqual([]);
  const moved = performance.now();

  console.info(
    `F5 move of ${MOVEMENTS} movements (${prepared.steps.length} steps): ` +
      `prepared in ${Math.round(planned - started)} ms, ` +
      `copied and sent in ${Math.round(moved - planned)} ms`,
  );
  expect(moved - started).toBeLessThan(LIMIT_MS);
  expect(
    differences(await readData(deviceDb), await readData(fake.db)),
  ).toEqual([]);
}, 120_000);
