import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Page from '@/app/page';
import { day, money, today } from '@/lib/format';
import { t } from '@/lib/i18n';
import { openNodeDb } from '@/lib/local/node-db';
import { openLocalStore, type LocalStore } from '@/lib/local/store';
import type { AssetClass } from '@/lib/types';

/*
 * Saying what an account is invested in, from its sheet to the Portfolio,
 * over the app's own rules on a database in memory.
 */

const shared = vi.hoisted(() => ({ store: undefined as unknown }));
vi.mock('@/lib/store', () => ({
  currentStore: () => shared.store,
  openLocal: async () => shared.store,
  localSaved: async () => undefined,
}));
vi.mock('@/lib/local/backup', async (actual) => ({
  ...(await actual<typeof import('@/lib/local/backup')>()),
  deviceBackups: async () => ({ state: async () => null }),
  keepStorage: async () => true,
}));
vi.mock('@/lib/platform', () => ({
  isNative: () => true,
  pushAvailable: () => false,
}));
vi.mock('@/lib/notifications', () => ({
  readReminders: () => ({}),
  syncReminders: async () => undefined,
}));
vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    addListener: async () => ({ remove: async () => undefined }),
  },
}));
const native = vi.hoisted(() => ({
  listeners: new Map<string, () => void>(),
  exit: vi.fn(async () => undefined),
}));
vi.mock('@capacitor/app', () => ({
  App: {
    exitApp: native.exit,
    addListener: async (name: string, listener: () => void) => {
      native.listeners.set(name, listener);
      return { remove: async () => undefined };
    },
  },
}));

let host: HTMLDivElement;
let root: Root;
let store: LocalStore;
let broker: string;
const OLD = '2026-06-30';

const sheet = () => document.querySelector<HTMLElement>('dialog')!;
const button = (text: string, within: ParentNode = document) =>
  [...within.querySelectorAll('button')].find(
    (item) =>
      item.textContent?.trim() === text ||
      item.getAttribute('aria-label') === text,
  );
const press = (text: string, within?: ParentNode) =>
  act(async () => button(text, within)!.click());
// The field whose label reads `label`.
const field = (label: string) =>
  [...sheet().querySelectorAll('label')]
    .find((item) => item.textContent?.startsWith(label))!
    .querySelector('input')!;
const type = (input: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
const shows = (text: string) =>
  vi.waitFor(() => expect(document.body.textContent).toContain(text));

const addAsset = async (name: string, assetClass: AssetClass, raw: string) => {
  await press(
    button(t().holdings.add, sheet()) ? t().holdings.add : t().holdings.split,
    sheet(),
  );
  await type(field(t().holdings.search), name);
  await press(t().assetClasses[assetClass], sheet());
  await press(t().holdings.create(name), sheet());
  await type(field(t().holdings.valueOf(name)), raw);
};

async function openAccount() {
  location.hash = 'contas';
  await shows('Broker');
  const row = [...host.querySelectorAll('button')].find(
    (item) =>
      item.textContent?.startsWith('Broker') &&
      !item.textContent.includes(t().portfolio.title),
  )!;
  await act(async () => row.click());
  await shows(t().accountSheet.edit);
}

beforeEach(async () => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
  window.matchMedia ??= (() => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  vi.useFakeTimers({ now: new Date('2026-12-05T12:00:00'), toFake: ['Date'] });
  window.scrollTo = vi.fn() as never;
  localStorage.setItem('wealth:intro:v1', '1');
  localStorage.setItem('wealth:mode', '{"kind":"local"}');
  store = await openLocalStore(openNodeDb(), today);
  shared.store = store;
  await store.createAccount({
    name: 'Broker',
    type: 'INVESTMENT',
    currentAmount: '3500',
  });
  broker = (await store.dashboard()).accounts[0].id;
  await store.createValuation(broker, { value: '3900', valuedAt: OLD });
  location.hash = 'contas';
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<Page />));
  await shows('Broker');
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  localStorage.clear();
  location.hash = '';
  vi.clearAllMocks();
  vi.useRealTimers();
});

it('recordsAValueWithNewAssetsAndStartsTheNextFromThem', async () => {
  await openAccount();
  await addAsset('World', 'FUND', '3000.10');
  await addAsset('Spare', 'CASH', '100');
  // The value follows the assets until it is typed.
  expect(field(t().accountSheet.worthToday).value).toBe('3,100.10');
  await type(field(t().accountSheet.worthToday), '3000');
  expect(sheet().querySelector('[role="alert"]')!.textContent).toContain(
    t().holdings.over(money(3100.1), money(100.1)),
  );
  expect(button(t().accountSheet.record, sheet())!.disabled).toBe(true);
  await type(field(t().accountSheet.worthToday), '3500');
  expect(sheet().querySelector('output')!.textContent).toBe(money(399.9));
  await press(t().accountSheet.record, sheet());
  await vi.waitFor(async () =>
    expect(await store.valuations(broker)).toHaveLength(2),
  );

  const [latest, old] = await store.valuations(broker);
  const assets = await store.assets();
  expect(assets.map((item) => [item.name, item.assetClass])).toEqual([
    ['Spare', 'CASH'],
    ['World', 'FUND'],
  ]);
  expect(latest).toMatchObject({
    value: 3500,
    valuedAt: '2026-12-05',
    lines: [
      { assetId: assets[1].id, value: 3000.1 },
      { assetId: assets[0].id, value: 100 },
    ],
  });
  expect(old).toMatchObject({ value: 3900, valuedAt: OLD, lines: [] });

  await shows(t().holdings.title);
  await press(t().holdings.recordNew, sheet());
  expect(field(t().holdings.valueOf('World')).value).toBe('3,000.10');
  // There is a value for today already: it is corrected, not recorded again.
  expect(button(t().accountSheet.record, sheet())!.disabled).toBe(true);
  expect(sheet().textContent).toContain(t().errors.refused.valuationExists);

  // The Portfolio adds up to the same.
  await act(async () => {
    location.hash = 'contas/portfolio';
  });
  await vi.waitFor(() =>
    expect(host.querySelector('.year-total')?.textContent).toBe(money(3500)),
  );
});

it('recordsOnlyAValueAsQuicklyAsBefore', async () => {
  await openAccount();
  await type(field(t().accountSheet.worthToday), '4000.5');
  await press(t().accountSheet.record, sheet());
  await vi.waitFor(async () =>
    expect((await store.valuations(broker))[0]).toMatchObject({
      value: 4000.5,
      lines: [],
    }),
  );
});

it('showsTheOldAndTheNewValueBeforeCorrecting', async () => {
  await openAccount();
  await press(t().holdings.correctOn(day(OLD)), sheet());
  await shows(t().holdings.keepsDate(day(OLD)));
  expect(button(t().holdings.review, sheet())!.disabled).toBe(true);
  await type(field(t().holdings.value), '4100');
  await addAsset('World', 'FUND', '4000');
  await press(t().holdings.review, sheet());
  await shows(t().holdings.change(day(OLD), money(3900), money(4100)));
  expect(sheet().textContent).toContain(
    t().holdings.assetChange('World', t().holdings.noValue, money(4000)),
  );
  // Nothing is written until it is confirmed.
  expect((await store.valuations(broker))[0].value).toBe(3900);
  expect(await store.assets()).toEqual([]);
  await press(t().common.save, sheet());
  await shows(t().notices.valueCorrected);
  const [world] = await store.assets();
  expect(await store.valuations(broker)).toMatchObject([
    {
      value: 4100,
      valuedAt: OLD,
      invested: 3500,
      lines: [{ assetId: world.id, value: 4000 }],
    },
  ]);
});

it('correctsOnlyWhatAValueIsMadeOf', async () => {
  const id = '0190a1b2-0000-7000-8000-000000000001';
  await store.createAsset({ id, name: 'World', assetClass: 'FUND' });
  const [old] = await store.valuations(broker);
  await store.updateValuation(broker, old.id, {
    lines: [{ assetId: id, value: '3000' }],
  });
  await press(t().shell.refresh);
  await openAccount();
  await press(t().holdings.correctOn(day(OLD)), sheet());
  await shows(t().holdings.keepsDate(day(OLD)));
  await type(field(t().holdings.valueOf('World')), '3200');
  expect(field(t().holdings.value).value).toBe('3,900.00');
  await press(t().holdings.review, sheet());
  await shows(t().holdings.same(day(OLD), money(3900)));
  expect(sheet().textContent).toContain(
    t().holdings.assetChange('World', money(3000), money(3200)),
  );
  await press(t().common.save, sheet());
  await shows(t().notices.valueCorrected);
  expect(await store.valuations(broker)).toMatchObject([
    { value: 3900, lines: [{ assetId: id, value: 3200 }] },
  ]);
});

it('goesBackFromThePortfolioToAccountsOnAndroid', async () => {
  await act(async () => {
    [...host.querySelectorAll('button')]
      .find((item) => item.textContent?.startsWith(t().portfolio.title))!
      .click();
  });
  await vi.waitFor(() =>
    expect(host.querySelector('h1')!.textContent).toBe(t().portfolio.title),
  );
  await act(async () => native.listeners.get('backButton')!());
  await vi.waitFor(() => expect(location.hash).toBe('#contas'));
  expect(native.exit).not.toHaveBeenCalled();
});
