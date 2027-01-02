// @vitest-environment node
import '../local/node-page';
import { afterAll, describe, expect, it } from 'vitest';
import { ApiError, problemOf, Unreachable, type request } from '@/lib/api';
import { openNodeDb } from '@/lib/local/node-db';
import { uuidv7 } from '@/lib/local/schema';
import { refused } from '@/lib/store/outbox';
import { openServerStore } from '@/lib/store/server';
import { freshUser } from './run';

/*
 * F12's acceptance check against a running wealth-service. Offline (its
 * address is a closed port), a device makes assets, records a value made of
 * them and corrects it. Once back, another device sees the same, and a
 * correction that comes second is listed with the server's record.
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

describe.skipIf(import.meta.env.MODE !== 'contract')('F12: holdings', () => {
  const cleanups: (() => Promise<void>)[] = [];
  afterAll(async () => {
    for (const cleanup of cleanups) await cleanup();
  });

  it('sends assets and corrections made offline, and lists the one that came second', async () => {
    const { token, remove } = await freshUser();
    cleanups.push(remove);
    let address = SERVICE;
    const dbA = openNodeDb();
    const a = await openServerStore(
      dbA,
      sender(token, () => address),
      () => day(0),
    );
    const { id: userId } = await a.register();
    await a.pull(userId);
    await a.createAccount({
      name: 'Broker',
      type: 'INVESTMENT',
      currentAmount: '1000',
    });
    const broker = (await a.dashboard()).accounts[0].id;
    const [world, cash, old, now] = [uuidv7(), uuidv7(), uuidv7(), uuidv7()];
    await a.createValuation(broker, {
      id: old,
      value: '3900',
      valuedAt: day(-30),
    });
    expect(await a.sync()).toEqual({ waiting: 0, refused: 0, offline: false });

    address = CLOSED;
    await a.createAsset({ id: world, name: 'World', assetClass: 'FUND' });
    await a.createAsset({ id: cash, name: 'Cash', assetClass: 'CASH' });
    await a.createValuation(broker, {
      id: now,
      value: '4000.10',
      valuedAt: day(0),
      lines: [
        { assetId: cash, value: '200.05' },
        { assetId: world, value: '3000' },
      ],
    });
    await a.updateAsset(world, { name: 'World index' });
    await a.updateValuation(broker, old, { value: '4100' });
    await a.updateValuation(broker, now, {
      lines: [{ assetId: world, value: '3800.05' }],
    });
    expect(await a.sync()).toEqual({ waiting: 6, refused: 0, offline: true });

    address = SERVICE;
    expect(await a.sync()).toEqual({ waiting: 0, refused: 0, offline: false });

    const b = await openServerStore(
      openNodeDb(),
      sender(token, () => SERVICE),
      () => day(0),
    );
    await b.pull(userId);
    expect(await b.valuations(broker)).toEqual(await a.valuations(broker));
    expect(await b.assets()).toEqual(await a.assets());
    expect(await b.valuations(broker)).toMatchObject([
      { value: 4000.1, lines: [{ assetId: world, value: 3800.05 }] },
      { value: 4100, valuedAt: day(-30), lines: [] },
    ]);
    expect((await b.assets()).map((item) => item.name)).toEqual([
      'Cash',
      'World index',
    ]);

    // Both correct the same value; B's arrives first.
    address = CLOSED;
    await a.updateValuation(broker, old, { value: '4200' });
    await a.updateAsset(cash, { name: 'Money' });
    await b.updateValuation(broker, old, { value: '4300' });
    await b.updateAsset(cash, { name: 'Current account' });
    expect(await b.sync()).toEqual({ waiting: 0, refused: 0, offline: false });
    await a.sync();
    address = SERVICE;
    expect(await a.sync()).toMatchObject({ waiting: 0, refused: 2 });
    expect(await refused(dbA)).toMatchObject([
      { call: 'updateValuation', reason: 'stale', current: { value: 4300 } },
      {
        call: 'updateAsset',
        reason: 'stale',
        current: { name: 'Current account' },
      },
    ]);
    await a.pull(userId);
    expect(await a.valuations(broker)).toEqual(await b.valuations(broker));
  }, 120_000);
});
