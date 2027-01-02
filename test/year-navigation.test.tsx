import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Page from '@/app/page';
import { money } from '@/lib/format';
import { t } from '@/lib/i18n';
import type { YearFlow } from '@/lib/store/types';

// Opening the Year from Home and coming back, on Android and by the
// browser's own history, over a fake store.

const store = vi.hoisted(() => ({
  spent: 40,
  years: vi.fn(async () => [2026, 2025]),
  yearFlow: vi.fn(
    async (year: number): Promise<YearFlow> => ({
      year,
      from: `${year}-01-01`,
      to: `${year}-12-31`,
      income: [{ category: 'OTHER', amount: 100 }],
      expenses: [{ category: 'CAR', amount: store.spent }],
      invested: [],
      saved: 100 - store.spent,
      marketGain: 0,
      firstValuedHere: [],
    }),
  ),
}));
vi.mock('@/lib/store', async () => {
  const { emptyDashboard } = await import('@/lib/types');
  const fake = {
    ...store,
    register: async () => ({ id: 'device' }),
    catchUpAuto: async () => [],
    dashboard: async () => ({ ...emptyDashboard, userId: 'device' }),
    transactions: async () => ({
      content: [],
      page: 0,
      totalPages: 0,
      totalElements: 0,
    }),
    recurring: async () => [],
    dueOccurrences: async () => [],
    completedGoals: async () => [],
  };
  return {
    currentStore: () => fake,
    openLocal: async () => fake,
    localSaved: async () => undefined,
  };
});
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
const button = (text: string) =>
  [...host.querySelectorAll('button')].find((item) =>
    item.textContent?.includes(text),
  );
const onYear = () => host.querySelector('.year-back') !== null;
const onHome = () => host.querySelector('.hero') !== null;
async function openYear() {
  await vi.waitFor(() => expect(button(t().year.see)).toBeDefined());
  await act(async () => button(t().year.see)!.click());
  await vi.waitFor(() => expect(onYear()).toBe(true));
  await vi.waitFor(() =>
    expect(host.querySelector('.flow-chart svg')).not.toBeNull(),
  );
}

beforeEach(async () => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ now: new Date('2027-01-15T12:00:00'), toFake: ['Date'] });
  window.matchMedia ??= (() => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  window.scrollTo = vi.fn() as never;
  localStorage.setItem('wealth:intro:v1', '1');
  localStorage.setItem('wealth:mode', '{"kind":"local"}');
  location.hash = 'inicio';
  store.spent = 40;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<Page />));
  await vi.waitFor(() => expect(onHome()).toBe(true));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  localStorage.clear();
  vi.clearAllMocks();
  vi.useRealTimers();
});

it('opensFromHomeAndTheBrowsersBackReturnsThere', async () => {
  await openYear();
  expect(location.hash).toBe('#inicio/ano');
  expect(store.yearFlow).toHaveBeenLastCalledWith(2026);
  await act(async () => history.back());
  await vi.waitFor(() => expect(onHome()).toBe(true));
  expect(onYear()).toBe(false);
});

it('returnsHomeOnAndroidsBackAndLeavesOnlyFromThere', async () => {
  await openYear();
  const back = () => act(async () => native.listeners.get('backButton')!());
  await back();
  await vi.waitFor(() => expect(onHome()).toBe(true));
  expect(native.exit).not.toHaveBeenCalled();
  await back();
  expect(native.exit).toHaveBeenCalledOnce();
});

it('showsTheYearPickedAndReloadsItWithTheRest', async () => {
  await openYear();
  await act(async () => button('2025')!.click());
  await vi.waitFor(() =>
    expect(host.querySelector('h1')!.textContent).toBe('2025'),
  );
  store.spent = 73;
  await act(async () =>
    host
      .querySelector<HTMLButtonElement>(
        `button[aria-label="${t().shell.refresh}"]`,
      )!
      .click(),
  );
  await vi.waitFor(() => expect(host.textContent).toContain(money(73)));
  expect(store.yearFlow).toHaveBeenLastCalledWith(2025);
});

const bigCard = () => host.querySelector('#year-card-title');
const row = () =>
  [...host.querySelectorAll('.nudge')].find((item) =>
    item.textContent?.includes(t().year.yours(2026)),
  );
const reopen = async () => {
  act(() => root.unmount());
  root = createRoot(host);
  await act(async () => root.render(<Page />));
  await vi.waitFor(() => expect(row()).toBeDefined());
};

it('theBigCardClosesIntoARowAndStaysClosed', async () => {
  await vi.waitFor(() => expect(bigCard()).not.toBeNull());
  expect(row()).toBeUndefined();
  await act(async () =>
    bigCard()!
      .closest('section')!
      .querySelector<HTMLButtonElement>('header button')!
      .click(),
  );
  expect(bigCard()).toBeNull();
  expect(row()).toBeDefined();
  await reopen();
  expect(bigCard()).toBeNull();
});

it('theBigCardIsGoneOnceTheYearWasOpened', async () => {
  await openYear();
  await act(async () => history.back());
  await vi.waitFor(() => expect(onHome()).toBe(true));
  expect(bigCard()).toBeNull();
  expect(row()).toBeDefined();
});
