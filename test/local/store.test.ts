// @vitest-environment node
import './node-page';
import { beforeEach, expect, it } from 'vitest';
import { isApiError } from '@/lib/api';
import { setLanguage } from '@/lib/i18n';
import { openNodeDb } from '@/lib/local/node-db';
import { openLocalStore } from '@/lib/local/store';

const today = () => '2026-12-03';

// The node environment has no setup that resets the language.
beforeEach(() => setLanguage('en'));

it('registers as the device, the same id on every open', async () => {
  const db = openNodeDb();
  const first = await (await openLocalStore(db, today)).register();
  const again = await (await openLocalStore(db, today)).register();
  const [{ value }] = await db.query<{ value: string }>(
    "SELECT value FROM meta WHERE key = 'device_id'",
  );
  expect(first).toEqual({ id: value });
  expect(again).toEqual(first);
  expect((await (await openLocalStore(db, today)).dashboard()).userId).toBe(
    value,
  );
});

it('refuses with the status the server gives, said in the current language', async () => {
  const store = await openLocalStore(openNodeDb(), today);
  const refusal = () =>
    store.createAccount({ name: '   ', type: 'SAVINGS', currentAmount: '0' });

  const english = await refusal().catch((error: unknown) => error);
  expect(isApiError(english, 400)).toBe(true);
  expect((english as Error).message).toBe('Enter a name.');

  setLanguage('pt');
  const portuguese = await refusal().catch((error: unknown) => error);
  expect(isApiError(portuguese, 400)).toBe(true);
  expect((portuguese as Error).message).toBe('Indica um nome.');
});

it('says recurring transactions are not on the device yet', async () => {
  const store = await openLocalStore(openNodeDb(), today);
  await expect(store.recurring()).rejects.toThrow(/not kept on this device/i);
});
