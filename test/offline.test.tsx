import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Page from '@/app/page';
import { SIGNED_OUT_EVENT, Unreachable } from '@/lib/api';
import * as auth from '@/lib/auth';
import { t } from '@/lib/i18n';
import type { CopyState } from '@/lib/local/snapshot';
import type { Dashboard } from '@/lib/types';

/*
 * Server mode with the server off: the app shows its copy of the server's
 * data, says it is offline, and keeps changes on the device until the server
 * answers. The store is faked (test/store/server.test.ts covers the real one
 * over SQLite).
 */

type Round = { waiting: number; refused: number; offline: boolean };

const WRITES = [
  'createTransaction',
  'updateTransaction',
  'reverseTransaction',
  'createAccount',
  'updateAccount',
  'createValuation',
  'updateValuation',
  'createAsset',
  'updateAsset',
  'createBucket',
  'updateBucket',
  'archiveBucket',
  'createGoal',
  'updateGoal',
  'deleteGoal',
  'completeGoal',
  'reopenGoal',
  'createGoalPhoto',
  'deleteGoalPhoto',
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
        type: 'SAVINGS',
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
        type: 'INVESTMENT',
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
    device: 'd-this',
    register: async () => ({ id: 'u1' }),
    dashboard: vi.fn(async () => dashboard),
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
        ...(fake.moreHistory as object[]),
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
    // Movements after Groceries, for a test to set.
    moreHistory: [],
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
    sync: vi.fn(async (): Promise<Round> => {
      throw new Error('set in beforeEach');
    }),
    outbox: vi.fn(async () => ({ waiting: 0, refused: 0 })),
    refusedChanges: vi.fn(async () => []),
  };
  return fake as typeof fake & {
    pull: ReturnType<typeof vi.fn<(userId: string) => Promise<void>>>;
    copy: ReturnType<typeof vi.fn<() => Promise<CopyState>>>;
    sync: ReturnType<typeof vi.fn<() => Promise<Round>>>;
    outbox: ReturnType<
      typeof vi.fn<() => Promise<{ waiting: number; refused: number }>>
    >;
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

const offlineRound = (waiting: number): Round => ({
  waiting,
  refused: 0,
  offline: true,
});
const down = () => new Unreachable('Could not reach http://localhost:8080.');
// The header's connection indicator, which replaced F1's offline banner.
const banner = () => host.querySelector<HTMLButtonElement>('.sync-pill');
const offlineWith = (waiting: number) =>
  t().shell.syncState(t().shell.offline, waiting, 0);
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
  store.copy.mockResolvedValue({
    userId: 'u1',
    syncedAt: '2026-12-05T09:30:00.000Z',
  });
  store.sync.mockResolvedValue(offlineRound(0));
  store.outbox.mockResolvedValue({ waiting: 0, refused: 0 });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  localStorage.clear();
  location.hash = '';
  store.withRecurring = true;
  store.moreHistory = [];
  vi.useRealTimers();
  vi.clearAllMocks();
});

const goTo = (hash: string) =>
  act(async () => {
    location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });

it('showsTheCopyAndKeepsChangesWhenTheServerDoesNotAnswer', async () => {
  await mount();
  await vi.waitFor(() => expect(banner()).not.toBeNull());
  expect(banner()!.textContent).toContain(t().shell.offline);
  expect(host.textContent).toContain('Holidays');
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(labelled(t().shell.recordOrCreate)!.disabled).toBe(false);
  // The copy is this user's, so the round goes through the outbox.
  expect(store.sync).toHaveBeenCalled();
  expect(store.pull).not.toHaveBeenCalled();
});

it('enablesEveryChangeWhileOffline', async () => {
  await mount();
  await vi.waitFor(() => expect(banner()).not.toBeNull());
  for (const hash of ['inicio', 'contas', 'finalidades', 'historico']) {
    await goTo(hash);
    const disabled = [...host.querySelectorAll('button')].filter(
      (item) => item.disabled,
    );
    expect(
      disabled.map((item) => item.textContent),
      hash,
    ).toEqual([]);
  }
});

it('sendsAnOfflineChangeToTheStoreAndCountsItAsWaiting', async () => {
  await mount();
  await vi.waitFor(() => expect(banner()).not.toBeNull());
  expect(banner()!.getAttribute('aria-label')).toBe(offlineWith(0));
  store.outbox.mockResolvedValue({ waiting: 1, refused: 0 });
  store.sync.mockResolvedValue(offlineRound(1));
  const skip = buttons().find((item) => item.textContent === t().common.skip)!;
  expect(skip.disabled).toBe(false);
  await act(async () => skip.click());
  expect(store.skipOccurrence).toHaveBeenCalledWith('r1');
  await vi.waitFor(() =>
    expect(banner()!.getAttribute('aria-label')).toBe(offlineWith(1)),
  );
  expect(host.querySelector('[role="alert"]')).toBeNull();
});

it('syncsWhenTheBrowserIsBackOnline', async () => {
  await mount();
  await vi.waitFor(() => expect(banner()).not.toBeNull());
  const asked = store.sync.mock.calls.length;
  store.sync.mockResolvedValue({ waiting: 0, refused: 0, offline: false });
  await act(async () => window.dispatchEvent(new Event('online')));
  await vi.waitFor(() => expect(banner()).toBeNull());
  expect(store.sync.mock.calls.length).toBe(asked + 1);
});

it('syncsWhenThePageIsVisibleAgain', async () => {
  await mount();
  await vi.waitFor(() => expect(banner()).not.toBeNull());
  const asked = store.sync.mock.calls.length;
  const state = vi.spyOn(document, 'visibilityState', 'get');
  state.mockReturnValue('hidden');
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  expect(store.sync.mock.calls.length).toBe(asked);
  state.mockReturnValue('visible');
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  await vi.waitFor(() => expect(store.sync.mock.calls.length).toBe(asked + 1));
  state.mockRestore();
});

it('staysOfflineWhileARoundFindsNoServer', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  await mount();
  await vi.waitFor(() => expect(banner()).not.toBeNull());
  const asked = store.sync.mock.calls.length;
  store.sync.mockResolvedValue(offlineRound(2));
  await act(async () => vi.advanceTimersByTime(10_000));
  await vi.waitFor(() =>
    expect(banner()!.getAttribute('aria-label')).toBe(offlineWith(2)),
  );
  expect(store.sync.mock.calls.length).toBe(asked + 1);
});

it('clearsTheIndicatorOnceTheServerAnswersAgain', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  await mount();
  await vi.waitFor(() => expect(banner()).not.toBeNull());
  const asked = store.sync.mock.calls.length;
  const shown = vi.mocked(store.dashboard as () => Promise<Dashboard>).mock
    .calls.length;
  store.sync.mockResolvedValue({ waiting: 0, refused: 0, offline: false });
  await act(async () => vi.advanceTimersByTime(10_000));
  await vi.waitFor(() => expect(banner()).toBeNull());
  expect(store.sync.mock.calls.length).toBe(asked + 1);
  // What the round brought in shows.
  expect(
    vi.mocked(store.dashboard as () => Promise<Dashboard>).mock.calls.length,
  ).toBeGreaterThan(shown);
  expect(labelled(t().shell.recordOrCreate)!.disabled).toBe(false);
});

it('goesOfflineWhenARoundFindsNoServer', async () => {
  store.sync.mockResolvedValue({ waiting: 0, refused: 0, offline: false });
  await mount();
  await vi.waitFor(() => expect(host.textContent).toContain('Holidays'));
  expect(banner()).toBeNull();
  store.sync.mockResolvedValue(offlineRound(0));
  await goTo('finalidades');
  // Pulling to refresh finds the server gone.
  await act(async () => labelled(t().shell.refresh)!.click());
  await vi.waitFor(() => expect(banner()).not.toBeNull());
});

it('signsInAgainWhenTheServerRefusesTheSession', async () => {
  store.sync.mockImplementation(async () => {
    window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
    throw new auth.SignedOut();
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
  expect(store.sync).not.toHaveBeenCalled();
  expect(vi.mocked(auth.readSession)).toHaveBeenCalled();
});

const online: Round = { waiting: 0, refused: 0, offline: false };
// Lets the round a timer started settle, and the next timer be set.
const settle = () => act(async () => vi.advanceTimersByTimeAsync(0));

it('syncsEveryMinuteWhileVisible', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  store.sync.mockResolvedValue(online);
  await mount();
  await vi.waitFor(() => expect(host.textContent).toContain('Holidays'));
  await settle();
  // vi.waitFor moved the clock on; coming back into sight starts the
  // minute over, with a round of its own.
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  await settle();
  const asked = store.sync.mock.calls.length;
  await act(async () => vi.advanceTimersByTimeAsync(59_999));
  expect(store.sync.mock.calls.length).toBe(asked);
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(store.sync.mock.calls.length).toBe(asked + 1);
  await act(async () => vi.advanceTimersByTimeAsync(60_000));
  expect(store.sync.mock.calls.length).toBe(asked + 2);
});

it('stopsTheMinuteRoundWhileHiddenAndStartsItAgainOnReturn', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  store.sync.mockResolvedValue(online);
  await mount();
  await vi.waitFor(() => expect(host.textContent).toContain('Holidays'));
  await settle();
  const state = vi.spyOn(document, 'visibilityState', 'get');
  state.mockReturnValue('hidden');
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  const asked = store.sync.mock.calls.length;
  await act(async () => vi.advanceTimersByTimeAsync(180_000));
  expect(store.sync.mock.calls.length).toBe(asked);
  // Back: one round at once, then one a minute.
  state.mockReturnValue('visible');
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  await settle();
  expect(store.sync.mock.calls.length).toBe(asked + 1);
  await act(async () => vi.advanceTimersByTimeAsync(60_000));
  expect(store.sync.mock.calls.length).toBe(asked + 2);
  state.mockRestore();
});

it('asksOnlyEveryTenSecondsWhileOffline', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  await mount();
  await vi.waitFor(() => expect(banner()).not.toBeNull());
  await settle();
  const asked = store.sync.mock.calls.length;
  await act(async () => vi.advanceTimersByTimeAsync(60_000));
  expect(store.sync.mock.calls.length).toBe(asked + 6);
});

it('stopsTheMinuteRoundOnSignOut', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  store.sync.mockResolvedValue(online);
  await mount();
  await vi.waitFor(() => expect(host.textContent).toContain('Holidays'));
  await settle();
  await act(async () => window.dispatchEvent(new Event(SIGNED_OUT_EVENT)));
  const asked = store.sync.mock.calls.length;
  await act(async () => vi.advanceTimersByTimeAsync(180_000));
  expect(store.sync.mock.calls.length).toBe(asked);
});

it('saysWhichDeviceRecordedEachMovement', async () => {
  store.sync.mockResolvedValue(online);
  const movement = (
    id: string,
    description: string,
    deviceId?: string | null,
  ) => ({
    transactionId: id,
    source: { id: 'a1', name: 'Everyday', type: 'ACCOUNT' },
    destination: null,
    transactionAmount: 5,
    type: 'EXPENSE',
    category: 'OTHER',
    occurredAt: '2026-12-01',
    description,
    reversalOf: null,
    deviceId,
  });
  store.moreHistory = [
    movement('t2', 'Here', 'd-this'),
    movement('t3', 'There', 'd-other'),
    movement('t4', 'By the job', null),
  ];
  await mount();
  await goTo('historico');
  await vi.waitFor(() => expect(host.textContent).toContain('By the job'));
  const row = (title: string) =>
    [...host.querySelectorAll('.tx')]
      .find((item) => item.querySelector('b')?.textContent === title)!
      .querySelector('small')!.textContent;
  // This device's own say nothing: it would be on every row.
  expect(row('Here')).toBe('Everyday');
  expect(row('There')).toContain(t().history.anotherDevice);
  expect(row('By the job')).not.toContain(t().history.thisDevice);
  expect(row('By the job')).not.toContain(t().history.anotherDevice);
  expect(row('Groceries')).toBe('Everyday');
  // The movement's own sheet says it too.
  const there = [...host.querySelectorAll<HTMLButtonElement>('.tx')].find(
    (item) => item.querySelector('b')?.textContent === 'There',
  )!;
  await act(async () => there.click());
  await vi.waitFor(() =>
    expect(document.body.textContent).toContain(
      `${t().transactionSheet.recordedOn}${t().history.anotherDevice}`,
    ),
  );
});
