import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Page from '@/app/page';

// The device's database is SQLite in memory; this tab is the only one.
vi.mock('@/lib/local/capacitor-db', async () => {
  const { openNodeDb } = await import('@/lib/local/node-db');
  const db = openNodeDb();
  return { openDeviceDb: async () => db };
});
vi.mock('@/lib/local/writer-lock', () => ({
  claimWriter: ({ onChange }: { onChange: (state: 'writer') => void }) => {
    queueMicrotask(() => onChange('writer'));
    return { takeOver: () => {}, stop: () => {} };
  },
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

  // The first open loads the local store and migrates a new database:
  // slower than a second on a CI runner.
  await vi.waitFor(
    () => expect(host.querySelector('nav.dock')).not.toBeNull(),
    { timeout: 10_000 },
  );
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
