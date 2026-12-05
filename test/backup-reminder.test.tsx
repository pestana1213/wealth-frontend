import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Page from '@/app/page';
import type { BackupState } from '@/lib/local/backup';

// This device's store and backups, without SQLite (test/local covers the
// real ones: on Node 22, node:sqlite opens only in the node environment).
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
const backups = vi.hoisted(() => ({
  state: {} as BackupState,
  dismissReminder: vi.fn(),
  export: vi.fn(),
}));
vi.mock('@/lib/local/backup', async (actual) => ({
  ...(await actual<typeof import('@/lib/local/backup')>()),
  deviceBackups: async () => ({
    state: async () => backups.state,
    dismissReminder: backups.dismissReminder,
    export: backups.export,
  }),
  keepStorage: async () => true,
}));

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const button = (text: string) =>
  [...host.querySelectorAll('button')].find(
    (item) =>
      item.textContent?.includes(text) ||
      item.getAttribute('aria-label') === text,
  );
const DAY = 86_400_000;
const daysAgo = (days: number) =>
  new Date(Date.now() - days * DAY).toISOString();

async function render(state: BackupState) {
  backups.state = state;
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  window.matchMedia ??= (() => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<Page />));
  await vi.waitFor(() => expect(host.querySelector('nav.dock')).not.toBeNull());
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('wealth:mode', '{"kind":"local"}');
  localStorage.setItem('wealth:intro:v1', '1');
  backups.dismissReminder.mockImplementation(async () => {
    backups.state = { ...backups.state, dismissedAt: daysAgo(0) };
  });
  backups.export.mockReset();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

it('asksForABackupAfter30DaysOfDataWithoutOne', async () => {
  await render({
    dataSince: daysAgo(31),
    lastExportAt: null,
    dismissedAt: null,
  });
  await vi.waitFor(() =>
    expect(host.textContent).toContain('Time for a backup'),
  );
  expect(host.textContent).toContain('Your data lives only on this device.');

  await act(async () => button('Export')!.click());
  expect(backups.export).toHaveBeenCalledOnce();
});

it('goesAwayForAnother30DaysWhenDismissed', async () => {
  await render({
    dataSince: daysAgo(400),
    lastExportAt: daysAgo(45),
    dismissedAt: null,
  });
  await vi.waitFor(() =>
    expect(host.textContent).toContain('Time for a backup'),
  );

  await act(async () => button('Remind me in 30 days')!.click());

  expect(backups.dismissReminder).toHaveBeenCalledOnce();
  await vi.waitFor(() =>
    expect(host.textContent).not.toContain('Time for a backup'),
  );
});

it.each([
  ['without data', { dataSince: null, lastExportAt: null, dismissedAt: null }],
  [
    'after a recent export',
    { dataSince: daysAgo(400), lastExportAt: daysAgo(3), dismissedAt: null },
  ],
])('staysQuiet %s', async (_, state) => {
  await render(state);
  // The state is read after the home screen shows.
  await act(async () => {});
  expect(host.textContent).not.toContain('Time for a backup');
});
