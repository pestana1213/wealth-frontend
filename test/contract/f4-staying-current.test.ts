// @vitest-environment node
import '../local/node-page';
import { afterAll, describe, expect, it } from 'vitest';
import { ApiError, problemOf, Unreachable, type request } from '@/lib/api';
import { recordedOn } from '@/lib/history';
import { t } from '@/lib/i18n';
import { openNodeDb } from '@/lib/local/node-db';
import { openServerStore, type ServerStore } from '@/lib/store/server';
import { freshUser } from './run';

/*
 * F4's acceptance check against a running wealth-service. Two devices of one
 * user are online. Device A records a movement; device B's next round, the
 * one its minute timer runs, shows it as recorded on another device, and
 * device A shows it as recorded on this one.
 */

const SERVICE = process.env.WEALTH_SERVICE_URL ?? 'http://localhost:8080';

const today = () => {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))
    .toISOString()
    .slice(0, 10);
};

// lib/api's request for a token given up front: no answer is Unreachable,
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

// How a device's history names the movement described `description`.
async function shown(store: ServerStore, description: string) {
  const { content } = await store.transactions(0);
  const item = content.find((entry) => entry.description === description);
  return item && recordedOn(item, store.device);
}

describe.skipIf(import.meta.env.MODE !== 'contract')(
  'F4: staying current',
  () => {
    const cleanups: (() => Promise<void>)[] = [];
    afterAll(async () => {
      for (const cleanup of cleanups) await cleanup();
    });

    it('shows a movement from one online device on the other at its next round, and says which device recorded it', async () => {
      const { token, remove } = await freshUser();
      cleanups.push(remove);
      const a = await openServerStore(openNodeDb(), sender(token), today);
      const b = await openServerStore(openNodeDb(), sender(token), today);
      expect(a.device).not.toBe(b.device);
      const { id: userId } = await a.register();
      await a.pull(userId);
      await b.pull(userId);

      await a.createAccount({
        name: 'Main',
        type: 'SAVINGS',
        currentAmount: '100',
      });
      expect(await a.sync()).toEqual({
        waiting: 0,
        refused: 0,
        offline: false,
      });
      const main = (await a.dashboard()).accounts[0].id;
      await a.createTransaction({
        fromAccountId: main,
        fromBucketId: null,
        toAccountId: null,
        toBucketId: null,
        transactionAmount: '12.50',
        category: 'OTHER',
        occurredAt: today(),
        description: 'Lunch',
      });
      // In A's copy at once, before the server has it.
      expect(await shown(a, 'Lunch')).toBe(t().history.thisDevice);
      expect(await a.sync()).toEqual({
        waiting: 0,
        refused: 0,
        offline: false,
      });

      // B has not pulled since: its next round, as the minute timer runs it.
      expect(await shown(b, 'Lunch')).toBeUndefined();
      expect(await b.sync()).toEqual({
        waiting: 0,
        refused: 0,
        offline: false,
      });
      expect(await shown(b, 'Lunch')).toBe(t().history.anotherDevice);
      expect((await b.dashboard()).accounts[0].currentAmount).toBe(87.5);

      // A, after the server's answer replaced its copy, still says this one.
      expect(await shown(a, 'Lunch')).toBe(t().history.thisDevice);
    }, 120_000);
  },
);
