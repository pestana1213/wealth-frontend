// @vitest-environment node
import '../local/node-page';
import { afterAll, describe, expect, it } from 'vitest';
import { ApiError, problemOf, Unreachable, type request } from '@/lib/api';
import { openNodeDb } from '@/lib/local/node-db';
import { memoryPhotoFiles } from '@/lib/local/photo-files';
import { openLocalStore } from '@/lib/local/store';
import { differences, prepareMove, readData, runMove } from '@/lib/move';
import { openServerStore } from '@/lib/store/server';
import type { CompletedGoal } from '@/lib/types';
import { buildHistory, yearOfHistory } from '../move/device';
import { freshUser } from './run';

/*
 * F5's acceptance check against a running wealth-service: months of data
 * made on a device in local mode move into a fresh user's empty account.
 * The server's snapshot must then hold the device's data field by field,
 * with the device's ids, and a second device must see the same. The AUTO
 * recurring must not gain an occurrence from the service's job, which runs
 * every 5 s here, so the check is made again after 10 s. Goals marked as
 * spent arrive completed, with their photos' bytes.
 */

const SERVICE = process.env.WEALTH_SERVICE_URL ?? 'http://localhost:8080';

// Today in this machine's time zone, which the service also runs in.
const today = () => {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))
    .toISOString()
    .slice(0, 10);
};

// lib/api's request, for a token given up front: no answer is Unreachable,
// a refusal is an ApiError.
function sender(token: string): typeof request {
  return (async (
    path: string,
    body?: object,
    method?: string,
    extra?: Record<string, string>,
  ) => {
    const headers: Record<string, string> = {
      ...extra,
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    };
    let response: Response;
    try {
      response = await fetch(`${SERVICE}${path}`, {
        method: method ?? (body ? 'POST' : 'GET'),
        headers,
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new Unreachable(`No answer from ${SERVICE}`);
    }
    if (!response.ok)
      throw new ApiError(response.status, await problemOf(response));
    return response.status === 204 ? undefined : response.json();
  }) as typeof request;
}

describe.skipIf(import.meta.env.MODE !== 'contract')(
  'F5: moving device data',
  () => {
    const cleanups: (() => Promise<void>)[] = [];
    afterAll(async () => {
      for (const cleanup of cleanups) await cleanup();
    });

    it('rebuilds the device on an empty account, once, for every device', async () => {
      const deviceDb = openNodeDb();
      const local = await openLocalStore(deviceDb, today);
      const files = { device: memoryPhotoFiles(), server: memoryPhotoFiles() };
      const ids = await buildHistory(local, deviceDb, files.device, today());
      const device = await readData(deviceDb);

      const { token, remove } = await freshUser();
      cleanups.push(remove);
      const send = sender(token);
      const a = await openServerStore(openNodeDb(), send, today, files.server);
      const { id: userId } = await a.register();
      const prepared = await prepareMove(deviceDb, a, userId, today(), files);
      expect(await runMove(deviceDb, a, prepared, files)).toEqual([]);

      const b = await openServerStore(openNodeDb(), send, today);
      const seen = async () => {
        await b.pull(userId);
        return b.rehearse([], readData);
      };
      const server = await seen();
      expect(differences(device, server)).toEqual([]);
      // The device's ids, but for what a confirm or a reversal recorded.
      const own = (rows: { id: string }[]) => rows.map((row) => row.id).sort();
      expect(own(server.accounts)).toEqual(own(device.accounts));
      expect(own(server.buckets)).toEqual(own(device.buckets));
      expect(own(server.valuations)).toEqual(own(device.valuations));
      expect(own(server.recurrings)).toEqual(
        own(device.recurrings.filter((row) => !row.deleted)),
      );
      const plain = (rows: typeof device.transactions) =>
        own(rows.filter((row) => !row.reversalOf && !row.occurrenceOn));
      expect(plain(server.transactions)).toEqual(plain(device.transactions));
      expect(await b.recurring()).toEqual(await local.recurring());
      expect(await b.dueOccurrences()).toEqual(await local.dueOccurrences());
      const { userId: _, ...dashboard } = await b.dashboard();
      const { userId: __, ...expected } = await local.dashboard();
      expect(dashboard).toEqual(expected);

      // Achieved, as the copy and the server itself list them. The versions
      // are the server's own, and photos queued together may share a time.
      const { camera, concert, bike, phone, lamp } = ids.spent;
      const plainGoals = (goals: CompletedGoal[]) =>
        goals.map(({ version: _version, photos, ...goal }) => ({
          ...goal,
          goalAmount: Number(goal.goalAmount),
          spentAmount: goal.spentAmount && Number(goal.spentAmount),
          photos: [...photos].sort(),
        }));
      const achieved = plainGoals(await local.completedGoals());
      expect(achieved.map((goal) => goal.id).sort()).toEqual(
        [camera.goal, concert.goal, bike.goal, phone.goal].sort(),
      );
      expect(plainGoals(await b.completedGoals())).toEqual(achieved);
      expect(
        plainGoals(await send<CompletedGoal[]>('/goals/completed')),
      ).toEqual(achieved);
      // Every photo that moved, byte for byte, and not the deleted goal's.
      expect(server.photos).toHaveLength(3);
      for (const { id, goalId } of server.photos) {
        const photo = await send<{ data: string }>(
          `/goals/${goalId}/photos/${id}`,
        );
        expect(photo.data).toBe(await files.device.get(id));
      }
      await expect(
        send(`/goals/${lamp.goal}/photos/${lamp.photo}`),
      ).rejects.toMatchObject({ status: 404 });

      // The AUTO job has run at least once since the recurring became AUTO.
      await new Promise((resolve) => setTimeout(resolve, 10_000));
      const later = await seen();
      expect(differences(device, later)).toEqual([]);
      expect(
        later.transactions.filter((row) => row.recurringId === ids.savings),
      ).toHaveLength(
        device.transactions.filter((row) => row.recurringId === ids.savings)
          .length,
      );
    }, 120_000);

    // Run with F5_PERF=1: 5 000 movements one request each take a while.
    it.skipIf(!process.env.F5_PERF)(
      'times a move of 5 000 movements',
      async () => {
        const deviceDb = openNodeDb();
        await yearOfHistory(
          await openLocalStore(deviceDb, today),
          today(),
          5_000,
        );
        const { token, remove } = await freshUser();
        cleanups.push(remove);
        const server = await openServerStore(
          openNodeDb(),
          sender(token),
          today,
        );
        const { id: userId } = await server.register();
        const files = {
          device: memoryPhotoFiles(),
          server: memoryPhotoFiles(),
        };
        const started = performance.now();
        const prepared = await prepareMove(
          deviceDb,
          server,
          userId,
          today(),
          files,
        );
        const planned = performance.now();
        expect(await runMove(deviceDb, server, prepared, files)).toEqual([]);
        const moved = performance.now();
        console.info(
          `F5 live move of 5000 movements (${prepared.steps.length} steps): ` +
            `prepared in ${Math.round(planned - started)} ms, ` +
            `copied and sent in ${Math.round(moved - planned)} ms`,
        );
      },
      600_000,
    );
  },
);
