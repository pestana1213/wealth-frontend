// @vitest-environment node
import '../local/node-page';
import { afterAll, describe, expect, it } from 'vitest';
import { ApiError, problemOf, Unreachable, type request } from '@/lib/api';
import { openNodeDb } from '@/lib/local/node-db';
import { openServerStore } from '@/lib/store/server';
import { freshUser } from './run';

/*
 * F3's acceptance check against a running wealth-service. Two devices of one
 * user go offline (their address is a closed port) and each spends from the
 * same bucket; together they spend more than it holds. Both come back. The
 * second to send sees its expense in the "Couldn't sync" list, out of its
 * balances, and redoes it with a smaller amount, which the server takes.
 */

const SERVICE = process.env.WEALTH_SERVICE_URL ?? 'http://localhost:8080';
const CLOSED = 'http://127.0.0.1:9';

const day = (offset: number) => {
  const now = new Date();
  const date = new Date(
    Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + offset),
  );
  return date.toISOString().slice(0, 10);
};

// lib/api's request, for a token given up front and an address that can
// change: no answer is Unreachable, a refusal is an ApiError.
function sender(token: string, at: () => string): typeof request {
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
      response = await fetch(`${at()}${path}`, {
        method: method ?? (body ? 'POST' : 'GET'),
        headers,
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new Unreachable(`No answer from ${at()}`);
    }
    if (!response.ok)
      throw new ApiError(response.status, await problemOf(response));
    return response.status === 204 ? undefined : response.json();
  }) as typeof request;
}

describe.skipIf(import.meta.env.MODE !== 'contract')(
  "F3: couldn't sync",
  () => {
    const cleanups: (() => Promise<void>)[] = [];
    afterAll(async () => {
      for (const cleanup of cleanups) await cleanup();
    });

    it('lists the expense the server refused, and takes it redone with a smaller amount', async () => {
      const { token, remove } = await freshUser();
      cleanups.push(remove);
      let addressA = SERVICE;
      let addressB = SERVICE;
      const a = await openServerStore(
        openNodeDb(),
        sender(token, () => addressA),
        () => day(0),
      );
      const b = await openServerStore(
        openNodeDb(),
        sender(token, () => addressB),
        () => day(0),
      );
      const { id: userId } = await a.register();
      await a.pull(userId);
      await a.createAccount({
        name: 'Main',
        type: 'SAVINGS',
        currentAmount: '200',
      });
      const main = (await a.dashboard()).accounts[0].id;
      const { id: car } = await a.createBucket({
        accountId: main,
        name: 'Car',
        currentAmount: '100',
      });
      expect(await a.sync()).toEqual({
        waiting: 0,
        refused: 0,
        offline: false,
      });
      await b.pull(userId);
      const bucket = async (store: typeof a) =>
        (await store.dashboard()).accounts[0].buckets[0].currentAmount;
      expect(await bucket(b)).toBe(100);

      const spend = (amount: string, description: string) => ({
        fromAccountId: null,
        fromBucketId: car,
        toAccountId: null,
        toBucketId: null,
        transactionAmount: amount,
        category: 'CAR',
        occurredAt: day(0),
        description,
      });
      addressA = CLOSED;
      addressB = CLOSED;
      await a.createTransaction(spend('70', 'tyres'));
      await b.createTransaction(spend('60', 'service'));
      expect(await a.sync()).toEqual({ waiting: 1, refused: 0, offline: true });
      expect(await b.sync()).toEqual({ waiting: 1, refused: 0, offline: true });

      addressA = SERVICE;
      expect(await a.sync()).toEqual({
        waiting: 0,
        refused: 0,
        offline: false,
      });
      addressB = SERVICE;
      expect(await b.sync()).toEqual({
        waiting: 0,
        refused: 1,
        offline: false,
      });

      const [refused, ...others] = await b.refusedChanges();
      expect(others).toEqual([]);
      expect(refused).toMatchObject({
        call: 'createTransaction',
        args: [{ transactionAmount: '60', description: 'service' }],
      });
      expect(refused.status).toBeGreaterThanOrEqual(400);
      expect(refused.reason).not.toBe('');
      // Out of the balances: the copy is the server's, with A's expense.
      expect(await bucket(b)).toBe(30);

      await b.redo(refused.id).createTransaction(spend('25', 'service'));
      expect(await b.refusedChanges()).toEqual([]);
      expect(await b.sync()).toEqual({
        waiting: 0,
        refused: 0,
        offline: false,
      });
      expect(await bucket(b)).toBe(5);

      await a.pull(userId);
      expect(await bucket(a)).toBe(5);
      const { content } = await a.transactions(0);
      expect(
        content.map((item) => [item.description, item.transactionAmount]),
      ).toEqual(
        expect.arrayContaining([
          ['tyres', 70],
          ['service', 25],
        ]),
      );
      expect(
        content.filter((item) => item.description === 'service'),
      ).toHaveLength(1);
    }, 120_000);

    // S5: the server's AUTO job could not record an occurrence. The copy
    // lists it as due with the server's reason, which the snapshot does not
    // carry yet, so the pull asks /v1/recurring/due for it. Like S5's own
    // contract, it needs the service to run its AUTO job every few seconds
    // (RECURRING_AUTO_CRON) and waits up to CONTRACT_WAIT_SECONDS for it.
    it('shows why the server could not record an automatic occurrence (needs the AUTO job every few seconds)', async () => {
      const { token, remove } = await freshUser();
      cleanups.push(remove);
      const a = await openServerStore(
        openNodeDb(),
        sender(token, () => SERVICE),
        () => day(0),
      );
      const { id: userId } = await a.register();
      await a.pull(userId);
      await a.createAccount({
        name: 'Main',
        type: 'SAVINGS',
        currentAmount: '500',
      });
      const main = (await a.dashboard()).accounts[0].id;
      const { id: car } = await a.createBucket({
        accountId: main,
        name: 'Car',
        currentAmount: '10',
      });
      const today = new Date(`${day(0)}T00:00:00Z`);
      await a.createRecurring({
        name: 'Insurance',
        fromAccountId: null,
        fromBucketId: car,
        toAccountId: null,
        toBucketId: null,
        transactionAmount: '50',
        category: 'CAR',
        frequency: 'WEEKLY',
        day: ((today.getUTCDay() + 6) % 7) + 1,
        startsOn: day(0),
        endsOn: null,
        mode: 'AUTO',
      });
      const wait = Number(process.env.CONTRACT_WAIT_SECONDS ?? 30) * 1000;
      const started = Date.now();
      const due = async (): Promise<unknown[]> => {
        await a.sync();
        const found = await a.dueOccurrences();
        if (found.length || Date.now() - started > wait) return found;
        await new Promise((resolve) => setTimeout(resolve, 1000));
        return due();
      };
      expect(await due()).toEqual([
        expect.objectContaining({
          name: 'Insurance',
          dueOn: day(0),
          reason: expect.stringMatching(/./),
        }),
      ]);
    }, 120_000);
  },
);
