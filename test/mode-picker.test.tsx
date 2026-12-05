import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Page from '@/app/page';

// This device's store, without SQLite (test/store/index.test.ts covers the
// real one: on Node 22, node:sqlite opens only in the node environment).
vi.mock('@/lib/store', async () => {
  const { emptyDashboard } = await import('@/lib/types');
  const store = {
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
  };
  return {
    currentStore: () => store,
    openLocal: async () => store,
    localSaved: async () => undefined,
  };
});
// This tab is the only one.
vi.mock('@/lib/local/writer-lock', () => ({
  claimWriter: ({ onChange }: { onChange: (state: 'writer') => void }) => {
    queueMicrotask(() => onChange('writer'));
    return { takeOver: () => {}, stop: () => {} };
  },
}));
// The home screen's backup reminder, without a database
// (test/backup-reminder.test.tsx covers it).
vi.mock('@/lib/local/backup', async (actual) => ({
  ...(await actual<typeof import('@/lib/local/backup')>()),
  deviceBackups: async () => ({ state: async () => null }),
  keepStorage: async () => true,
}));
vi.mock('@/lib/platform', () => ({
  isNative: () => false,
  pushAvailable: () => false,
}));

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const button = (text: string) =>
  [...host.querySelectorAll('button')].find((item) =>
    item.textContent?.includes(text),
  );

beforeEach(async () => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom has no matchMedia; the theme asks it.
  window.matchMedia ??= (() => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  localStorage.clear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<Page />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

it('reachesTheHomeScreenOnThisDeviceWithoutSigningIn', async () => {
  await vi.waitFor(() =>
    expect(host.textContent).toContain('How do you want to keep your data?'),
  );
  // The intro waits for the choice.
  expect(host.querySelector('.intro')).toBeNull();

  await act(async () => button('On this device')!.click());

  await vi.waitFor(() => expect(host.querySelector('nav.dock')).not.toBeNull());
  expect(host.querySelector('.intro')).not.toBeNull();
  expect(button('Sign in')).toBeUndefined();
  expect(localStorage.getItem('wealth:mode')).toBe('{"kind":"local"}');
});

it('leadsToTheSignInScreenForAServer', async () => {
  await vi.waitFor(() => expect(button('On my server')).toBeDefined());
  await act(async () => button('On my server')!.click());
  await vi.waitFor(() => expect(button('Sign in')).toBeDefined());
  expect(button('Keep my data on this device instead')).toBeDefined();
});
