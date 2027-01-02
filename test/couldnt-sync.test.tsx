import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Page from '@/app/page';
import { SyncIndicator } from '@/components/sync';
import { day, money } from '@/lib/format';
import { t } from '@/lib/i18n';
import type { CopyState } from '@/lib/local/snapshot';
import type { Refused } from '@/lib/store/outbox';
import type { Dashboard, DueOccurrence } from '@/lib/types';
import type { Wealth } from '@/lib/use-wealth';

/*
 * F3 on screen: the connection indicator in the header, the "Couldn't sync"
 * list it opens, redo and discard, and the warning before signing out with
 * changes not yet on the server. The store is faked
 * (test/store/couldnt-sync.test.ts covers the real one).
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
    totalAmount: 1000,
    allocatedAmount: 400,
    availableAmount: 600,
    marketAmount: 1000,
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
            goals: [{ id: 'g1', goalAmount: 1000, goalObjective: null }],
          },
        ],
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
      content: [],
      page: 0,
      size: 10,
      totalPages: 0,
      totalElements: 0,
    }),
    valuations: async () => [
      {
        id: 'v1',
        accountId: 'a1',
        value: 3900,
        invested: 1000,
        valuedAt: '2026-06-30',
        lines: [{ assetId: 's1', value: 3000 }],
        version: 2,
      },
    ],
    assets: async () => [
      { id: 's1', name: 'World', assetClass: 'FUND', version: 1 },
    ],
    recurring: async () => [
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
      {
        id: 'r2',
        name: 'Gym',
        ...sides,
        transactionAmount: 30,
        type: 'EXPENSE',
        category: 'OTHER',
        frequency: 'MONTHLY',
        day: 2,
        startsOn: '2026-10-02',
        endsOn: null,
        mode: 'AUTO',
        nextOn: '2026-12-02',
      },
    ],
    due: [] as DueOccurrence[],
    dueOccurrences: async () => fake.due,
    completedGoals: async () => [
      {
        id: 'g2',
        bucketId: 'b9',
        bucketName: 'Bike',
        bucketArchived: true,
        goalAmount: 500,
        goalObjective: null,
        completedOn: '2026-12-01',
        spentAmount: 450,
        photos: [],
      },
    ],
    pull: vi.fn(async () => {}),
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
    refusedChanges: vi.fn(async (): Promise<Refused[]> => []),
    discard: vi.fn(async (_id: string) => {}),
  };
  return fake as typeof fake & {
    due: DueOccurrence[];
    sync: ReturnType<typeof vi.fn<() => Promise<Round>>>;
    outbox: ReturnType<
      typeof vi.fn<() => Promise<{ waiting: number; refused: number }>>
    >;
    refusedChanges: ReturnType<typeof vi.fn<() => Promise<Refused[]>>>;
    discard: ReturnType<typeof vi.fn<(id: string) => Promise<void>>>;
    redo: ReturnType<typeof vi.fn<(id: string) => Record<string, unknown>>>;
  };
});
const redone: Record<string, ReturnType<typeof vi.fn>> = {};
for (const name of WRITES) {
  store[name] = vi.fn(async () => undefined);
  redone[name] = vi.fn(async () => undefined);
}
store.redo = vi.fn(() => redone);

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
  logout: vi.fn(async () => {}),
}));

const refusal = (
  id: string,
  call: Refused['call'],
  args: unknown[],
  status: number | null,
  reason: string,
  current: unknown = null,
): Refused => ({
  id,
  call,
  args,
  queuedAt: '2026-12-05T10:00:00.000Z',
  status,
  reason,
  current,
});

const spend = refusal(
  'e1',
  'createTransaction',
  [
    {
      id: 'm1',
      fromAccountId: null,
      fromBucketId: 'b1',
      toAccountId: null,
      toBucketId: null,
      transactionAmount: '300',
      category: 'OTHER',
      occurredAt: '2026-12-04',
    },
  ],
  409,
  'Bucket balance cannot go below zero',
);
const undo = refusal(
  'e2',
  'reverseTransaction',
  ['m1', { occurredAt: '2026-12-05' }],
  null,
  'depends on e1',
);
const rename = refusal(
  'e3',
  'updateBucket',
  ['b1', { name: 'Trips', version: 3 }],
  409,
  'stale',
  { id: 'b1', name: 'Holidays', currentAmount: 400, version: 4 },
);
const archive = refusal('e4', 'archiveBucket', ['b1'], 409, 'Not empty');

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

const indicator = () => host.querySelector<HTMLButtonElement>('.sync-pill');
const buttons = () => [...document.querySelectorAll('button')];
const button = (text: string, within: ParentNode = document) =>
  [...within.querySelectorAll('button')].find(
    (item) => item.textContent?.trim() === text,
  );
const entry = (text: string) =>
  [...document.querySelectorAll<HTMLElement>('.sync-entry')].find((item) =>
    item.textContent?.includes(text),
  );

function type(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

async function mount() {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<Page />));
  await vi.waitFor(() => expect(host.textContent).toContain('Holidays'));
}

async function openList() {
  await vi.waitFor(() => expect(indicator()).not.toBeNull());
  await act(async () => indicator()!.click());
  await vi.waitFor(() =>
    expect(document.body.textContent).toContain(t().couldntSync.title),
  );
}

function refusing(list: Refused[], waiting = 0) {
  store.refusedChanges.mockResolvedValue(list);
  store.outbox.mockResolvedValue({ waiting, refused: list.length });
  store.sync.mockResolvedValue({
    waiting,
    refused: list.length,
    offline: false,
  });
}

beforeEach(() => {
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
  localStorage.setItem(
    'wealth:mode',
    JSON.stringify({ kind: 'server', url: 'http://localhost:8080' }),
  );
  localStorage.setItem('wealth:server', 'http://localhost:8080');
  localStorage.setItem('wealth:intro:v1', '1');
  store.due = [];
  refusing([]);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  localStorage.clear();
  location.hash = '';
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

it('showsNoIndicatorWhileEverythingIsSent', async () => {
  await mount();
  await vi.waitFor(() => expect(store.sync).toHaveBeenCalled());
  expect(indicator()).toBeNull();
});

it('showsOfflineWithTheChangesWaiting', async () => {
  store.sync.mockResolvedValue({ waiting: 2, refused: 0, offline: true });
  store.outbox.mockResolvedValue({ waiting: 2, refused: 0 });
  await mount();
  await vi.waitFor(() =>
    expect(indicator()?.getAttribute('aria-label')).toBe(
      t().shell.syncState(t().shell.offline, 2, 0),
    ),
  );
  expect(indicator()!.textContent).toContain(t().shell.offline);
  await act(async () => indicator()!.click());
  expect(document.body.textContent).toContain(t().shell.offlineKept);
  expect(document.body.textContent).toContain(t().shell.offlineWaiting(2));
});

it('showsSyncingWhileARoundRuns', async () => {
  let finish!: (round: Round) => void;
  store.sync.mockImplementation(
    () => new Promise<Round>((resolve) => (finish = resolve)),
  );
  await mount();
  await vi.waitFor(() =>
    expect(indicator()?.textContent).toContain(t().shell.syncing),
  );
  await act(async () => finish({ waiting: 0, refused: 0, offline: false }));
  await vi.waitFor(() => expect(indicator()).toBeNull());
});

it('countsWhatTheServerRefused', async () => {
  refusing([spend, undo]);
  await mount();
  await vi.waitFor(() =>
    expect(indicator()?.getAttribute('aria-label')).toBe(
      t().shell.syncState(t().couldntSync.online, 0, 2),
    ),
  );
  expect(indicator()!.hasAttribute('data-refused')).toBe(true);
});

it('saysWhatEachChangeWasAndWhyAndNestsItsDependants', async () => {
  refusing([spend, undo, rename]);
  await mount();
  await openList();
  const first = entry(
    t().movement.expenseFromBucket(money(300), 'Everyday', 'Holidays'),
  )!;
  expect(first.textContent).toContain('Bucket balance cannot go below zero');
  expect(first.textContent).toContain(t().couldntSync.on(day('2026-12-04')));
  // The reversal of that movement is listed under it, not on its own.
  expect(first.querySelector('.sync-dependants')!.textContent).toContain(
    t().couldntSync.reverse,
  );
  expect(document.querySelectorAll('.sync-entry')).toHaveLength(2);

  const stale = entry(t().couldntSync.updateBucket('Holidays'))!;
  expect(stale.textContent).toContain(t().couldntSync.stale);
  const row = stale.querySelector('.sync-compare tbody tr')!;
  expect([...row.children].map((cell) => cell.textContent)).toEqual([
    t().errors.fields.name,
    'Trips',
    'Holidays',
  ]);
});

it('discardsAChangeAfterAskingWithItsDependants', async () => {
  refusing([spend, undo]);
  await mount();
  await openList();
  const item = entry(t().couldntSync.reverse)!;
  await act(async () => button(t().couldntSync.discard, item)!.click());
  expect(item.textContent).toContain(t().couldntSync.discardAll(1));
  expect(store.discard).not.toHaveBeenCalled();
  refusing([]);
  await act(async () =>
    button(t().couldntSync.discard, item.querySelector('.confirm')!)!.click(),
  );
  expect(store.discard).toHaveBeenCalledWith('e1');
  await vi.waitFor(() =>
    expect(document.querySelectorAll('.sync-entry')).toHaveLength(0),
  );
});

it('offersOnlyDiscardForAChangeWithNoForm', async () => {
  refusing([archive]);
  await mount();
  await openList();
  const item = entry(t().couldntSync.archiveBucket('Holidays'))!;
  expect(button(t().couldntSync.redo, item)).toBeUndefined();
  expect(item.textContent).toContain(t().couldntSync.onlyDiscard);
});

it('offersOnlyDiscardForSpentGoalsAndTheirPhotos', async () => {
  const say = t().couldntSync;
  refusing([
    refusal(
      'e9',
      'completeGoal',
      ['g1', { completedOn: '2026-12-01' }],
      409,
      'No',
    ),
    refusal('e10', 'reopenGoal', ['g2', { on: '2026-12-02' }], 409, 'No'),
    refusal('e11', 'createGoalPhoto', ['g2', { id: 'p1' }], 409, 'No'),
    refusal('e12', 'deleteGoalPhoto', ['g2', 'p1'], 404, 'No'),
    // Asked of a goal that is spent by now: there is no form for it.
    refusal('e13', 'updateGoal', ['g2', { goalAmount: '600' }], 409, 'No'),
  ]);
  await mount();
  await openList();
  await vi.waitFor(() => expect(entry(say.reopenGoal('Bike'))).toBeDefined());
  for (const text of [
    say.completeGoal('Holidays'),
    say.reopenGoal('Bike'),
    say.createGoalPhoto('Bike'),
    say.deleteGoalPhoto('Bike'),
    say.updateGoal('Bike'),
  ]) {
    const item = entry(text)!;
    expect(item.textContent).toContain(say.onlyDiscard);
    expect(button(say.redo, item)).toBeUndefined();
    expect(button(say.discard, item)).toBeDefined();
  }
});

it('redoesAMovementWithASmallerAmount', async () => {
  refusing([spend]);
  await mount();
  await openList();
  await act(async () => button(t().couldntSync.redo)!.click());
  await vi.waitFor(() =>
    expect(document.body.textContent).toContain(t().couldntSync.redoing),
  );
  const amount = document.querySelector<HTMLInputElement>(
    'form input[inputmode="decimal"]',
  )!;
  expect(amount.value).toBe('300.00');
  // The date it was made for, not today.
  expect(
    document.querySelector<HTMLInputElement>('form input[type="date"]')!.value,
  ).toBe('2026-12-04');
  await act(async () => type(amount, '150'));
  await act(async () =>
    document
      .querySelector<HTMLFormElement>('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
  );
  expect(store.redo).toHaveBeenCalledWith('e1');
  expect(redone.createTransaction).toHaveBeenCalledWith({
    fromAccountId: null,
    fromBucketId: 'b1',
    toAccountId: null,
    toBucketId: null,
    transactionAmount: '150.00',
    category: 'OTHER',
    occurredAt: '2026-12-04',
  });
  expect(store.createTransaction).not.toHaveBeenCalled();
});

it('redoesAMovementWithTheCategoryItWasGivenAfterwards', async () => {
  const change = refusal(
    'e9',
    'updateTransaction',
    ['m1', { category: 'TRAVEL' }],
    null,
    'depends on e1',
  );
  refusing([spend, change]);
  await mount();
  await openList();
  expect(entry(t().couldntSync.updateTransaction('Travel'))).toBeDefined();
  await act(async () => button(t().couldntSync.redo)!.click());
  await vi.waitFor(() =>
    expect(document.body.textContent).toContain(t().couldntSync.redoing),
  );
  await act(async () =>
    document
      .querySelector<HTMLFormElement>('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
  );
  expect(redone.createTransaction).toHaveBeenCalledWith(
    expect.objectContaining({ category: 'TRAVEL' }),
  );
});

it('redoesACategoryChangeOfAMovementInTheHistory', async () => {
  const transactions = store.transactions;
  store.transactions = vi.fn(async () => ({
    content: [
      {
        transactionId: 'm7',
        source: { id: 'a1', name: 'Everyday', type: 'ACCOUNT' as const },
        destination: null,
        transactionAmount: 12,
        type: 'EXPENSE' as const,
        category: 'OTHER',
        occurredAt: '2026-12-01',
        description: 'Lunch',
        deviceId: null,
      },
    ],
    page: 0,
    size: 10,
    totalElements: 1,
    totalPages: 1,
  })) as unknown as typeof transactions;
  try {
    refusing([
      refusal(
        'e7',
        'updateTransaction',
        ['m7', { category: 'RESTAURANTS' }],
        400,
        'No',
      ),
      // One whose movement is no longer there has nothing to fill in.
      refusal(
        'e8',
        'updateTransaction',
        ['gone', { category: 'FUEL' }],
        404,
        'Transaction not found',
      ),
    ]);
    await mount();
    await openList();
    const say = t().couldntSync;
    await vi.waitFor(() =>
      expect(
        entry(say.updateTransactionOf('Lunch', '€12.00', 'Restaurants')),
      ).toBeDefined(),
    );
    const gone = entry(say.updateTransaction('Fuel'))!;
    expect(button(say.redo, gone)).toBeUndefined();
    expect(button(say.discard, gone)).toBeDefined();
    await act(async () => button(say.redo)!.click());
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain(say.redoing),
    );
    await act(async () =>
      document
        .querySelector<HTMLFormElement>('form')!
        .dispatchEvent(
          new Event('submit', { bubbles: true, cancelable: true }),
        ),
    );
    expect(store.redo).toHaveBeenCalledWith('e7');
    expect(redone.updateTransaction).toHaveBeenCalledWith('m7', {
      category: 'RESTAURANTS',
    });
  } finally {
    store.transactions = transactions;
  }
});

it('redoesAStaleBucketEditFromTheFilledForm', async () => {
  refusing([rename]);
  await mount();
  await openList();
  await act(async () => button(t().couldntSync.redo)!.click());
  const name = await vi.waitFor(() => {
    const input = document.querySelector<HTMLInputElement>(
      'form input[maxlength="255"]',
    );
    expect(input?.value).toBe('Trips');
    return input!;
  });
  await act(async () => type(name, 'Trips 2027'));
  await act(async () => button(t().common.save)!.click());
  expect(store.redo).toHaveBeenCalledWith('e3');
  expect(redone.updateBucket).toHaveBeenCalledWith('b1', {
    name: 'Trips 2027',
  });
});

it('redoesAGoalEdit', async () => {
  refusing([
    refusal('e5', 'updateGoal', ['g1', { goalAmount: '1200' }], 404, 'Gone'),
  ]);
  await mount();
  await openList();
  await act(async () => button(t().couldntSync.redo)!.click());
  // The field groups thousands as it shows them; the body still sends 1200.00.
  await vi.waitFor(() =>
    expect(
      document.querySelector<HTMLInputElement>(
        'form input[inputmode="decimal"]',
      )?.value,
    ).toBe('1,200.00'),
  );
  await act(async () => button(t().common.save)!.click());
  expect(store.redo).toHaveBeenCalledWith('e5');
  expect(redone.updateGoal).toHaveBeenCalledWith('g1', {
    goalAmount: '1200.00',
  });
});

it('redoesAnAccountEdit', async () => {
  refusing([
    refusal('e6', 'updateAccount', ['a1', { name: 'Daily' }], 409, 'stale', {
      id: 'a1',
      name: 'Everyday',
      version: 2,
    }),
  ]);
  await mount();
  await openList();
  await act(async () => button(t().couldntSync.redo)!.click());
  await vi.waitFor(() =>
    expect(
      document.querySelector<HTMLInputElement>('form input[maxlength="255"]')
        ?.value,
    ).toBe('Daily'),
  );
  await act(async () => button(t().common.save)!.click());
  expect(redone.updateAccount).toHaveBeenCalledWith('a1', { name: 'Daily' });
});

it('redoesAStaleCorrectionAfterShowingWhatItReplaces', async () => {
  // Only accounts with a value have values to read.
  const reads = store as unknown as { dashboard: () => Promise<Dashboard> };
  const shown = structuredClone(await reads.dashboard());
  Object.assign(shown.accounts[0], {
    type: 'INVESTMENT',
    marketValue: 3900,
    investedMoney: 1000,
  });
  vi.spyOn(reads, 'dashboard').mockResolvedValue(shown);
  const current = {
    id: 'v1',
    value: 3900,
    lines: [{ assetId: 's1', value: 3000 }],
    version: 2,
  };
  refusing([
    refusal(
      'e7',
      'updateValuation',
      ['a1', 'v1', { value: '4100.00', version: 1 }],
      409,
      'stale',
      current,
    ),
  ]);
  await mount();
  await openList();
  expect(entry(t().couldntSync.updateValuation('Everyday'))).toBeDefined();
  // Offered once the values have been read.
  await vi.waitFor(() => expect(button(t().couldntSync.redo)).toBeDefined());
  await act(async () => button(t().couldntSync.redo)!.click());
  await vi.waitFor(() =>
    expect(
      document.querySelector<HTMLInputElement>(
        'form input[inputmode="decimal"]',
      )?.value,
    ).toBe('4,100.00'),
  );
  await act(async () => button(t().holdings.review)!.click());
  expect(document.body.textContent).toContain(
    t().holdings.change(day('2026-06-30'), money(3900), money(4100)),
  );
  await act(async () => button(t().common.save)!.click());
  expect(store.redo).toHaveBeenCalledWith('e7');
  expect(redone.updateValuation).toHaveBeenCalledWith('a1', 'v1', {
    value: '4100.00',
    version: 2,
  });
});

it('redoesAnAssetEdit', async () => {
  refusing([
    refusal(
      'e8',
      'updateAsset',
      ['s1', { name: 'World index', version: 0 }],
      409,
      'stale',
      { id: 's1', name: 'World', assetClass: 'FUND', version: 1 },
    ),
  ]);
  await mount();
  await openList();
  await act(async () => button(t().couldntSync.redo)!.click());
  await vi.waitFor(() =>
    expect(
      document.querySelector<HTMLInputElement>('form input[maxlength="255"]')
        ?.value,
    ).toBe('World index'),
  );
  await act(async () => button(t().common.save)!.click());
  expect(redone.updateAsset).toHaveBeenCalledWith('s1', {
    name: 'World index',
  });
});

it('redoesAConfirmAndASkip', async () => {
  store.due = [
    {
      recurringId: 'r1',
      name: 'Rent',
      dueOn: '2026-12-01',
      transactionAmount: 700,
      fromAccountId: 'a1',
      fromBucketId: null,
      toAccountId: null,
      toBucketId: null,
      type: 'EXPENSE',
      category: 'HOUSE',
      reason: null,
    },
  ];
  refusing([
    refusal(
      'e7',
      'confirmOccurrence',
      ['r1', { occurrenceOn: '2026-12-01', transactionAmount: '650' }],
      409,
      'Busy',
    ),
  ]);
  await mount();
  await openList();
  expect(entry(t().couldntSync.confirm('Rent', money(650)))).toBeDefined();
  await act(async () => button(t().couldntSync.redo)!.click());
  await vi.waitFor(() =>
    expect(
      document.querySelector<HTMLInputElement>('input[inputmode="decimal"]')
        ?.value,
    ).toBe('650.00'),
  );
  // What the list holds once the confirm has gone through.
  refusing([
    refusal(
      'e8',
      'skipOccurrence',
      ['r1', { occurrenceOn: '2026-12-01' }],
      409,
      'Busy',
    ),
  ]);
  await act(async () =>
    button(t().common.confirm, document.querySelector('dialog')!)!.click(),
  );
  expect(redone.confirmOccurrence).toHaveBeenCalledWith('r1', {
    transactionAmount: '650.00',
  });
  store.redo.mockClear();
  await act(async () => indicator()!.click());
  await vi.waitFor(() =>
    expect(entry(t().couldntSync.skip('Rent'))).toBeDefined(),
  );
  await act(async () => button(t().couldntSync.redo)!.click());
  await act(async () =>
    button(t().common.skip, document.querySelector('dialog')!)!.click(),
  );
  expect(store.redo).toHaveBeenCalledWith('e8');
  expect(redone.skipOccurrence).toHaveBeenCalledWith('r1');
});

it('warnsBeforeSigningOutWithChangesNotOnTheServer', async () => {
  store.sync.mockResolvedValue({ waiting: 1, refused: 1, offline: true });
  store.outbox.mockResolvedValue({ waiting: 1, refused: 1 });
  await mount();
  await vi.waitFor(() => expect(indicator()).not.toBeNull());
  await act(async () =>
    buttons()
      .find(
        (item) =>
          item.getAttribute('aria-label') === t().shell.settingsAndSession,
      )!
      .click(),
  );
  await act(async () =>
    buttons()
      .find((item) => item.textContent?.includes(t().welcome.signOut))!
      .click(),
  );
  const ask = document.querySelector('.confirm')!;
  expect(ask.textContent).toContain(t().settings.signOutLoses(2));
});

it('asksPlainlyBeforeSigningOutWithNothingPending', async () => {
  await mount();
  await act(async () =>
    buttons()
      .find(
        (item) =>
          item.getAttribute('aria-label') === t().shell.settingsAndSession,
      )!
      .click(),
  );
  await act(async () =>
    buttons()
      .find((item) => item.textContent?.includes(t().welcome.signOut))!
      .click(),
  );
  const ask = document.querySelector('.confirm')!;
  expect(ask.textContent).toContain(t().settings.signOutHere);
  expect(ask.querySelector('.confirm-warning')).toBeNull();
});

it('saysWhyAnAutomaticOccurrenceWasNotRecorded', async () => {
  store.due = [
    {
      recurringId: 'r2',
      name: 'Gym',
      dueOn: '2026-12-02',
      transactionAmount: 30,
      fromAccountId: 'a1',
      fromBucketId: null,
      toAccountId: null,
      toBucketId: null,
      type: 'EXPENSE',
      category: 'OTHER',
      reason: 'Bucket balance cannot go below zero',
    },
  ];
  await mount();
  const item = await vi.waitFor(() => {
    const found = host.querySelector('.due-item');
    expect(found).not.toBeNull();
    return found!;
  });
  expect(item.textContent).toContain(
    t().due.notRecorded('Bucket balance cannot go below zero'),
  );
  expect(button(t().common.confirm, item)).toBeUndefined();
  expect(button(t().common.skip, item)).toBeUndefined();
});

it('showsNoIndicatorOnThisDevice', async () => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const w = {
    mode: { kind: 'local' },
    sync: { state: 'offline', waiting: 3, refused: 1 },
  } as unknown as Wealth;
  await act(async () => root.render(<SyncIndicator w={w} open={() => {}} />));
  expect(indicator()).toBeNull();
});
