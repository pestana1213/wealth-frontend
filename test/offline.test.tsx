import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Page from '@/app/page';
import { SIGNED_OUT_EVENT, TokenRefused, Unreachable } from '@/lib/api';
import * as auth from '@/lib/auth';
import { t } from '@/lib/i18n';
import type { CopyState } from '@/lib/local/snapshot';
import type { Dashboard } from '@/lib/types';

/*
 * Server mode with the server off: the app shows its copy of the server's
 * data, says it is offline, and lets nothing change it. The store is faked
 * (test/store/server.test.ts covers the real one over SQLite).
 */

const WRITES = [
  'createTransaction',
  'reverseTransaction',
  'createAccount',
  'updateAccount',
  'createValuation',
  'createBucket',
  'updateBucket',
  'archiveBucket',
  'createGoal',
  'updateGoal',
  'deleteGoal',
  'createRecurring',
  'updateRecurring',
  'deleteRecurring',
  'confirmOccurrence',
  'skipOccurrence',
] as const;

const store = vi.hoisted(() => {
  const dashboard: Dashboard = {
    userId: 'u1',
    totalAmount: 1500,
    allocatedAmount: 400,
    availableAmount: 1100,
    marketAmount: 1500,
    marketGain: 0,
    accounts: [
      {
        id: 'a1',
        name: 'Everyday',
        currentAmount: 1000,
        allocatedAmount: 400,
        availableAmount: 600,
        marketValue: null,
        investedMoney: null,
        buckets: [
          {
            id: 'b1',
            name: 'Holidays',
            currentAmount: 400,
            goals: [
              { id: 'g1', goalAmount: 1000, goalObjective: '2027-06-01' },
            ],
          },
        ],
      },
      {
        id: 'a2',
        name: 'Broker',
        currentAmount: 500,
        allocatedAmount: 0,
        availableAmount: 500,
        marketValue: 520,
        investedMoney: 500,
        buckets: [],
      },
    ],
  };
  const sides = {
    fromAccountId: 'a1',
    fromBucketId: null,
    toAccountId: null,
    toBucketId: null,
  };
  const fake: Record<string, unknown> = {
    register: async () => ({ id: 'u1' }),
    dashboard: async () => dashboard,
    transactions: async () => ({
      content: [
        {
          transactionId: 't1',
          source: { id: 'a1', name: 'Everyday', type: 'ACCOUNT' },
          destination: null,
          transactionAmount: 20,
          type: 'EXPENSE',
          category: 'OTHER',
          occurredAt: '2026-12-01',
          description: 'Groceries',
          reversalOf: null,
        },
      ],
      page: 0,
      size: 10,
      totalPages: 1,
      totalElements: 1,
    }),
    valuations: async () => [
      {
        id: 'v1',
        accountId: 'a2',
        value: 520,
        invested: 500,
        valuedAt: '2026-11-30',
      },
    ],
    // Without any, the home screen shows its setup card.
    withRecurring: true,
    recurring: async () =>
      !fake.withRecurring
        ? []
        : [
            {
              id: 'r1',
              name: 'Rent',
              ...sides,
              transactionAmount: 700,
              type: 'EXPENSE',
              category: 'HOUSE',
              frequency: 'MONTHLY',
              day: 1,
              startsOn: '2026-10-01',
              endsOn: null,
              mode: 'CONFIRM',
              nextOn: '2026-12-01',
            },
          ],
    dueOccurrences: async () =>
      !fake.withRecurring
        ? []
        : [
            {
              recurringId: 'r1',
              name: 'Rent',
              dueOn: '2026-12-01',
              ...sides,
              transactionAmount: 700,
              type: 'EXPENSE',
              category: 'HOUSE',
            },
          ],
    pull: vi.fn(async (_userId: string): Promise<void> => {
      throw new Error('set in beforeEach');
    }),
    copy: vi.fn(
      async (): Promise<CopyState> => ({
        userId: 'u1',
        syncedAt: '2026-12-05T09:30:00.000Z',
      }),
    ),
    clear: vi.fn(async () => {}),
  };
  return fake as typeof fake & {
    pull: ReturnType<typeof vi.fn<(userId: string) => Promise<void>>>;
    copy: ReturnType<typeof vi.fn<() => Promise<CopyState>>>;
  };
});
for (const name of WRITES) store[name] = vi.fn(async () => undefined);

vi.mock('@/lib/store', () => ({
  currentStore: () => store,
  openServer: async () => store,
  openLocal: async () => store,
  localSaved: async () => undefined,
}));
vi.mock('@/lib/platform', () => ({
  isNative: () => false,
  pushAvailable: () => false,
}));
vi.mock('@/lib/auth', async (original) => ({
  ...(await original<typeof import('@/lib/auth')>()),
  readSession: vi.fn(async () => ({
    server: 'http://localhost:8080',
    issuer: 'http://localhost:8180/realms/wealth',
    accessToken: 'a',
    expiresAt: Date.now() + 600_000,
    userId: 'u1',
    name: 'Ana Lima',
  })),
}));

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

const down = () => new Unreachable('Could not reach http://localhost:8080.');
const banner = () => host.querySelector('.offline-banner');
const buttons = () => [...document.querySelectorAll('button')];
const labelled = (label: string) =>
  buttons().find((item) => item.getAttribute('aria-label') === label);

async function mount() {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<Page />));
}

beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom has no modal dialogs; the sheets only need open to follow.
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
  localStorage.setItem(
    'wealth:mode',
    JSON.stringify({ kind: 'server', url: 'http://localhost:8080' }),
  );
  localStorage.setItem('wealth:server', 'http://localhost:8080');
  localStorage.setItem('wealth:intro:v1', '1');
  store.pull.mockRejectedValue(down());
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  localStorage.clear();
  location.hash = '';
  store.withRecurring = true;
  vi.useRealTimers();
  vi.clearAllMocks();
});

it('showsTheCopyReadOnlyWhenTheServerDoesNotAnswer', async () => {
  await mount();
  await vi.waitFor(() => expect(banner()).not.toBeNull());
  expect(banner()!.textContent).toContain(t().shell.offline);
  expect(host.textContent).toContain('Holidays');
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(labelled(t().shell.recordOrCreate)!.disabled).toBe(true);
});

// Every button there is to press, on every tab and in every sheet it opens,
// changes nothing, and no form can be sent.
it.each([true, false])(
  'letsNothingChangeWhileOffline (recurrings: %s)',
  async (withRecurring) => {
    store.withRecurring = withRecurring;
    await mount();
    await vi.waitFor(() => expect(banner()).not.toBeNull());
    // Left alone: the settings, and hiding the setup card the walk is to
    // reach.
    const skipped = new Set([
      t().shell.settingsAndSession,
      t().shell.profileAndSettings,
      t().home.hideSetup,
    ]);
    const pressed = new Set<string>();
    // The sheets that only make or record something: none may open.
    const making = [
      t().sheets.quick,
      t().sheets.due,
      t().sheets.newAccount,
      t().sheets.newBucket,
      t().sheets.newGoal,
      t().common.newRecurring,
      t().common.recordTransaction,
    ];
    // A button is known by where it is: the tab, the sheet open over it.
    const sheet = () => document.querySelector('dialog[open]');
    const keyOf = (item: HTMLButtonElement) =>
      [
        location.hash,
        item.closest('dialog') ? sheet()?.querySelector('h2')?.textContent : '',
        item.getAttribute('aria-label'),
        item.textContent,
      ].join(' | ');
    for (const hash of [
      'inicio',
      'contas',
      'finalidades',
      'historico',
      'historico/recorrentes',
    ]) {
      await act(async () => {
        location.hash = hash;
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
      // Depth first: what the open sheet offers before the next thing on the
      // page.
      for (;;) {
        const open = sheet();
        const next = [
          ...(open ? open.querySelectorAll('button') : []),
          ...buttons(),
        ].find(
          (item) =>
            !item.disabled &&
            !skipped.has(item.getAttribute('aria-label') ?? '') &&
            !pressed.has(keyOf(item)),
        );
        if (!next) break;
        pressed.add(keyOf(next));
        await act(async () => next.click());
        const sendable = buttons().filter(
          (other) => other.type === 'submit' && !other.disabled,
        );
        expect(sendable.map((other) => keyOf(other))).toEqual([]);
        const head = sheet()?.querySelector('.sheet-head')?.textContent ?? '';
        expect(
          making.filter((title) => head.includes(title)),
          keyOf(next),
        ).toEqual([]);
      }
    }
    // The walk reached the sheets.
    expect([...pressed].some((key) => key.includes('Holidays'))).toBe(true);
    expect([...pressed].some((key) => key.includes('Rent'))).toBe(
      withRecurring,
    );
    for (const name of WRITES) expect(store[name], name).not.toHaveBeenCalled();
    expect(banner()).not.toBeNull();
  },
);

it('clearsTheBannerOnceTheServerAnswersAgain', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  await mount();
  await vi.waitFor(() => expect(banner()).not.toBeNull());
  const asked = store.pull.mock.calls.length;
  store.pull.mockResolvedValue(undefined);
  await act(async () => vi.advanceTimersByTime(10_000));
  await vi.waitFor(() => expect(banner()).toBeNull());
  expect(store.pull.mock.calls.length).toBe(asked + 1);
  expect(labelled(t().shell.recordOrCreate)!.disabled).toBe(false);
});

it('goesOfflineWhenAChangeFindsNoServer', async () => {
  store.pull.mockResolvedValue(undefined);
  await mount();
  await vi.waitFor(() => expect(host.textContent).toContain('Holidays'));
  expect(banner()).toBeNull();
  vi.mocked(store.archiveBucket as () => Promise<void>).mockRejectedValue(
    down(),
  );
  await act(async () => labelled(t().shell.recordOrCreate)!.click());
  store.pull.mockRejectedValue(down());
  await act(async () => {
    location.hash = 'finalidades';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  // Pulling to refresh finds the server gone.
  await act(async () => labelled(t().shell.refresh)!.click());
  await vi.waitFor(() => expect(banner()).not.toBeNull());
});

it('signsInAgainWhenTheServerRefusesTheSession', async () => {
  store.pull.mockImplementation(async () => {
    window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
    throw new TokenRefused();
  });
  await mount();
  await vi.waitFor(() =>
    expect(
      buttons().some((item) => item.textContent?.includes('Sign in')),
    ).toBe(true),
  );
  expect(banner()).toBeNull();
  expect(host.textContent).not.toContain('Holidays');
});

it('saysTheServerCannotBeReachedWithNoCopyToShow', async () => {
  store.copy.mockResolvedValue(null);
  await mount();
  await vi.waitFor(() =>
    expect(host.textContent).toContain(t().welcome.couldNotLoad),
  );
  expect(host.textContent).toContain('Could not reach http://localhost:8080.');
  expect(banner()).toBeNull();
  expect(vi.mocked(auth.readSession)).toHaveBeenCalled();
});
