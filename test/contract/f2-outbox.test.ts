// @vitest-environment node
import '../local/node-page';
import { afterAll, describe, expect, it } from 'vitest';
import { ApiError, problemOf, Unreachable, type request } from '@/lib/api';
import { openNodeDb } from '@/lib/local/node-db';
import { openServerStore } from '@/lib/store/server';
import { freshUser } from './run';

/*
 * F2's acceptance check against a running wealth-service. Device A makes
 * three changes while the server does not answer (its address is a closed
 * port), then the server answers again. Each change must arrive once, on its
 * own date, and device B must see them after its next pull.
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

describe.skipIf(import.meta.env.MODE !== 'contract')('F2: the outbox', () => {
  const cleanups: (() => Promise<void>)[] = [];
  afterAll(async () => {
    for (const cleanup of cleanups) await cleanup();
  });

  it('sends what was changed offline once each, on its own dates, and a second device sees it', async () => {
    const { token, remove } = await freshUser();
    cleanups.push(remove);
    let address = SERVICE;
    const a = await openServerStore(
      openNodeDb(),
      sender(token, () => address),
      () => day(0),
    );
    const { id: userId } = await a.register();
    await a.pull(userId);

    await a.createAccount({
      name: 'Main',
      type: 'SAVINGS',
      currentAmount: '100',
    });
    const { id: car } = await a.createBucket({
      accountId: (await a.dashboard()).accounts[0].id,
      name: 'Car',
      currentAmount: '0',
    });
    const main = (await a.dashboard()).accounts[0].id;
    await a.createRecurring({
      name: 'Rent',
      fromAccountId: main,
      fromBucketId: null,
      toAccountId: null,
      toBucketId: null,
      transactionAmount: '30',
      category: 'HOUSE',
      frequency: 'MONTHLY',
      day: Number(day(-3).slice(8)),
      startsOn: day(-3),
      endsOn: null,
      mode: 'CONFIRM',
    });
    expect(await a.sync()).toEqual({ waiting: 0, refused: 0, offline: false });
    const rent = (await a.recurring())[0].id;

    address = CLOSED;
    await a.createTransaction({
      fromAccountId: null,
      fromBucketId: null,
      toAccountId: null,
      toBucketId: car,
      transactionAmount: '20',
      category: 'CAR',
      occurredAt: day(-2),
      description: 'offline income',
    });
    await a.updateBucket(car, { name: 'Car fund' });
    await a.confirmOccurrence(rent);
    expect(await a.sync()).toEqual({ waiting: 3, refused: 0, offline: true });
    // The copy shows the changes while they wait.
    expect((await a.dashboard()).accounts[0].currentAmount).toBe(90);

    address = SERVICE;
    expect(await a.sync()).toEqual({ waiting: 0, refused: 0, offline: false });
    expect(await a.sync()).toEqual({ waiting: 0, refused: 0, offline: false });

    const b = await openServerStore(
      openNodeDb(),
      sender(token, () => SERVICE),
      () => day(0),
    );
    await b.pull(userId);
    const seen = await b.dashboard();
    expect(seen.accounts[0].currentAmount).toBe(90);
    expect(seen.accounts[0].buckets).toMatchObject([
      { name: 'Car fund', currentAmount: 20 },
    ]);
    const { content } = await b.transactions(0);
    expect(
      content.map((t) => [t.description ?? null, t.occurredAt.slice(0, 10)]),
    ).toEqual(
      expect.arrayContaining([
        ['offline income', day(-2)],
        [expect.anything(), day(-3)],
      ]),
    );
    expect(content).toHaveLength(2);
    expect(await b.dueOccurrences()).toEqual([]);
  }, 120_000);
});
