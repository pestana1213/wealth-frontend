// @vitest-environment node
import '../local/node-page';
import { afterAll, describe, expect, it } from 'vitest';
import { ApiError, problemOf, Unreachable, type request } from '@/lib/api';
import { openNodeDb } from '@/lib/local/node-db';
import { openServerStore } from '@/lib/store/server';
import { freshUser } from './run';

/*
 * F11's acceptance check against a running wealth-service. Offline (its
 * address is a closed port), a device records a movement and confirms an
 * occurrence, then changes the category of both. The server gives what the
 * confirm records an id of its own, and the change must reach it all the
 * same.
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

describe.skipIf(import.meta.env.MODE !== 'contract')('F11: categories', () => {
  const cleanups: (() => Promise<void>)[] = [];
  afterAll(async () => {
    for (const cleanup of cleanups) await cleanup();
  });

  it('sends the categories changed offline, a confirmed occurrence’s included', async () => {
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
    const sides = {
      fromAccountId: (await a.dashboard()).accounts[0].id,
      fromBucketId: null,
      toAccountId: null,
      toBucketId: null,
    };
    await a.createRecurring({
      name: 'Rent',
      ...sides,
      transactionAmount: '30',
      category: 'HOUSE',
      frequency: 'MONTHLY',
      day: Number(day(-3).slice(8)),
      startsOn: day(-3),
      endsOn: null,
      mode: 'CONFIRM',
    });
    expect(await a.sync()).toEqual({ waiting: 0, refused: 0, offline: false });

    address = CLOSED;
    await a.createTransaction({
      ...sides,
      transactionAmount: '12.50',
      category: 'OTHER',
      occurredAt: day(0),
      description: 'Lunch',
    });
    await a.confirmOccurrence((await a.recurring())[0].id);
    for (const item of (await a.transactions(0)).content)
      await a.updateTransaction(item.transactionId, {
        category: item.description === 'Lunch' ? 'RESTAURANTS' : 'UTILITIES',
      });
    expect(await a.sync()).toEqual({ waiting: 4, refused: 0, offline: true });

    address = SERVICE;
    expect(await a.sync()).toEqual({ waiting: 0, refused: 0, offline: false });

    const b = await openServerStore(
      openNodeDb(),
      sender(token, () => SERVICE),
      () => day(0),
    );
    await b.pull(userId);
    const seen = async (store: typeof a) =>
      (await store.transactions(0)).content.map((item) => [
        item.transactionId,
        item.category,
        item.transactionAmount,
      ]);
    expect(await seen(b)).toEqual(await seen(a));
    expect((await seen(b)).map(([, ...rest]) => rest)).toEqual([
      ['RESTAURANTS', 12.5],
      ['UTILITIES', 30],
    ]);
  }, 120_000);
});
