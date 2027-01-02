import { act, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SIGNED_OUT_EVENT, TokenRefused } from '@/lib/api';
import * as auth from '@/lib/auth';
import { isNative } from '@/lib/platform';
import { emptyDashboard } from '@/lib/types';
import { t } from '@/lib/i18n';
import type { Stuck } from '@/lib/local/rules/recurring';
import type { CopyState } from '@/lib/local/snapshot';
import type { WriterState } from '@/lib/local/writer-lock';
import type { Mode } from '@/lib/mode';
import { useWealth } from '@/lib/use-wealth';

const store = vi.hoisted(() => ({
  register: vi.fn(async () => ({ id: 'u1' })),
  dashboard: vi.fn(async () => ({}) as never),
  catchUpAuto: vi.fn(async (): Promise<Stuck[]> => []),
  // Server mode's copy: none until a pull.
  pull: vi.fn(async (_userId: string) => {}),
  copy: vi.fn(async (): Promise<CopyState> => null),
  clear: vi.fn(async () => {}),
  // The outbox's rounds (F2).
  sync: vi.fn(async () => ({ waiting: 0, refused: 0, offline: false })),
  outbox: vi.fn(async () => ({ waiting: 0, refused: 0 })),
  refusedChanges: vi.fn(async () => []),
  completedGoals: vi.fn(async (): Promise<object[]> => []),
  years: vi.fn(async () => [2026, 2025]),
  yearFlow: vi.fn(async (year: number) => ({ year })),
  completeGoal: vi.fn(async () => {}),
  deleteGoalPhoto: vi.fn(async () => {}),
}));
const addPhoto = vi.hoisted(() => vi.fn(async (_goal: string) => {}));
vi.mock('@/lib/photos', () => ({
  currentPhotos: () => ({ add: addPhoto, src: async () => null }),
}));
vi.mock('@/lib/store', () => ({
  currentStore: () => store,
  openLocal: async () => store,
  openServer: async () => store,
  localSaved: async () => undefined,
}));
// The browser's writer lock, driven by hand: `lock.change` is what the
// lock would tell this tab.
const lock = vi.hoisted(() => ({
  change: (_state: WriterState) => {},
  letGo: async () => {},
  takeOver: vi.fn(),
  stop: vi.fn(),
}));
vi.mock('@/lib/local/writer-lock', () => ({
  claimWriter: (options: {
    onChange: (state: WriterState) => void;
    letGo: () => Promise<void>;
  }) => {
    lock.change = options.onChange;
    lock.letGo = options.letGo;
    return { takeOver: lock.takeOver, stop: lock.stop };
  },
}));
vi.mock('@/lib/platform', () => ({
  isNative: vi.fn(() => false),
  pushAvailable: () => false,
}));
const launchUrl = vi.hoisted(() =>
  vi.fn(async (): Promise<{ url: string } | undefined> => undefined),
);
const listeners = vi.hoisted(() => new Map<string, () => void>());
vi.mock('@capacitor/app', () => ({
  App: {
    getLaunchUrl: launchUrl,
    addListener: async (name: string, listener: () => void) => {
      listeners.set(name, listener);
      return { remove: async () => undefined };
    },
  },
}));
vi.mock('@/lib/auth', async (original) => {
  const actual = await original<typeof import('@/lib/auth')>();
  return {
    ...actual,
    readSession: vi.fn(async () => null),
    finishLogin: vi.fn(async () => null),
    rememberUser: vi.fn(async () => undefined),
  };
});

const session = (more: Partial<auth.Session> = {}): auth.Session => ({
  server: 'http://localhost:8080',
  issuer: 'http://localhost:8180/realms/wealth',
  accessToken: 'a',
  expiresAt: Date.now() + 600_000,
  ...more,
});

let w: ReturnType<typeof useWealth>;
function Probe() {
  const value = useWealth();
  useEffect(() => {
    w = value;
  });
  return null;
}
async function mount() {
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(<Probe />));
  await vi.waitFor(() => expect(w.restoring).toBe(false));
  return root;
}

const useMode = (mode: Mode) =>
  localStorage.setItem('wealth:mode', JSON.stringify(mode));

beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  store.dashboard.mockResolvedValue(emptyDashboard as never);
  useMode({ kind: 'server', url: 'http://localhost:8080' });
});
afterEach(() => {
  localStorage.clear();
  listeners.clear();
  store.catchUpAuto.mockResolvedValue([]);
  store.copy.mockResolvedValue(null);
  vi.clearAllMocks();
  vi.mocked(isNative).mockReturnValue(false);
  vi.mocked(auth.readSession).mockResolvedValue(null);
  vi.mocked(auth.finishLogin).mockResolvedValue(null);
  launchUrl.mockResolvedValue(undefined);
});

describe('useWealth', () => {
  it('explainsATokenTheServerRefusesRightAfterLogin', async () => {
    vi.mocked(auth.readSession).mockResolvedValue(session());
    // What request() does on a 401: drop the session, say so, then throw.
    store.register.mockImplementationOnce(async () => {
      window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
      throw new TokenRefused();
    });
    const root = await mount();
    await vi.waitFor(() =>
      expect(w.error).toBe(t().errors.tokenRefusedAtLogin),
    );
    expect(w.error).toMatch(/OIDC_AUDIENCE/);
    expect(w.me).toBeNull();
    act(() => root.unmount());
  });

  it('restoresTheStoredSessionWhenTheLaunchUrlIsAStaleCallback', async () => {
    vi.mocked(isNative).mockReturnValue(true);
    launchUrl.mockResolvedValue({
      url: 'com.joaonogueira.wealth:/callback?code=old&state=old',
    });
    vi.mocked(auth.readSession).mockResolvedValue(session({ userId: 'u1' }));
    const root = await mount();
    expect(auth.finishLogin).toHaveBeenCalledWith(
      'com.joaonogueira.wealth:/callback?code=old&state=old',
    );
    expect(w.me).toMatchObject({ userId: 'u1' });
    expect(w.error).toBe('');
    expect(store.dashboard).toHaveBeenCalled();
    act(() => root.unmount());
  });

  it('syncsWhenAndroidBringsTheAppBack', async () => {
    vi.mocked(isNative).mockReturnValue(true);
    vi.mocked(auth.readSession).mockResolvedValue(session({ userId: 'u1' }));
    store.copy.mockResolvedValue({
      userId: 'u1',
      syncedAt: '2026-12-05T09:30:00.000Z',
    });
    const root = await mount();
    await vi.waitFor(() => expect(store.sync).toHaveBeenCalledOnce());
    await act(async () => listeners.get('resume')!());
    await vi.waitFor(() => expect(store.sync).toHaveBeenCalledTimes(2));
    expect(store.pull).not.toHaveBeenCalled();
    act(() => root.unmount());
  });

  it('asksWhereToKeepTheDataOnAFreshInstall', async () => {
    localStorage.clear();
    const root = await mount();
    expect(w.mode).toBeNull();
    expect(store.register).not.toHaveBeenCalled();

    await act(() => w.chooseMode({ kind: 'local' }));
    act(() => lock.change('writer'));
    await vi.waitFor(() => expect(w.me).toMatchObject({ userId: 'u1' }));
    expect(JSON.parse(localStorage.getItem('wealth:mode')!)).toEqual({
      kind: 'local',
    });
    act(() => root.unmount());
  });
});

describe('useWealth on this device', () => {
  beforeEach(() => useMode({ kind: 'local' }));

  it('opensWithoutASessionAndCatchesUp', async () => {
    vi.mocked(isNative).mockReturnValue(true);
    const root = await mount();
    expect(auth.readSession).not.toHaveBeenCalled();
    expect(store.register).toHaveBeenCalledOnce();
    expect(store.catchUpAuto).toHaveBeenCalledOnce();
    expect(store.dashboard).toHaveBeenCalled();
    expect(w.me).toEqual({ userId: 'u1' });
    act(() => root.unmount());
  });

  it('neverSyncs', async () => {
    vi.mocked(isNative).mockReturnValue(true);
    const root = await mount();
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      document.dispatchEvent(new Event('visibilitychange'));
      listeners.get('resume')!();
    });
    await vi.waitFor(() => expect(store.catchUpAuto).toHaveBeenCalledTimes(2));
    expect(store.sync).not.toHaveBeenCalled();
    expect(store.outbox).not.toHaveBeenCalled();
    expect(w.sync).toEqual({ state: 'online', waiting: 0, refused: 0 });
    act(() => root.unmount());
  });

  it('runsNoMinuteRoundAndNamesNoDevice', async () => {
    vi.mocked(isNative).mockReturnValue(true);
    const root = await mount();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await act(async () => vi.advanceTimersByTimeAsync(180_000));
    expect(store.sync).not.toHaveBeenCalled();
    // History says which device recorded a movement only in server mode.
    expect(w.device).toBeNull();
    act(() => root.unmount());
    vi.useRealTimers();
  });

  it('catchesUpWhenAndroidBringsTheAppBack', async () => {
    vi.mocked(isNative).mockReturnValue(true);
    const root = await mount();
    await act(async () => listeners.get('resume')!());
    await vi.waitFor(() => expect(store.catchUpAuto).toHaveBeenCalledTimes(2));
    act(() => root.unmount());
  });

  it('saysWhichAutomaticTransactionWasLeftWaiting', async () => {
    vi.mocked(isNative).mockReturnValue(true);
    store.catchUpAuto.mockResolvedValue([
      {
        recurringId: 'r1',
        name: 'Loan',
        dueOn: '2026-11-01',
        reason: 'bucketBelowZero',
      },
    ]);
    const root = await mount();
    expect(w.error).toBe(
      '“Loan”, due 1 Nov 2026, was not recorded automatically. A bucket cannot go below zero. It is tried again each time you open the app.',
    );
    act(() => root.unmount());
  });

  it('namesEveryAutomaticTransactionLeftWaiting', async () => {
    vi.mocked(isNative).mockReturnValue(true);
    const stuck = (name: string): Stuck => ({
      recurringId: name,
      name,
      dueOn: '2026-11-01',
      reason: 'bucketNotFound',
    });
    store.catchUpAuto.mockResolvedValue([stuck('Loan'), stuck('Rent')]);
    const root = await mount();
    expect(w.error).toContain('Loan and Rent');
    act(() => root.unmount());
  });

  it('waitsWhileAnotherTabHoldsTheData', async () => {
    const root = createRoot(document.createElement('div'));
    await act(async () => root.render(<Probe />));
    act(() => lock.change('elsewhere'));
    expect(w.elsewhere).toBe(true);
    expect(w.restoring).toBe(false);
    expect(store.register).not.toHaveBeenCalled();

    w.takeOver();
    expect(lock.takeOver).toHaveBeenCalledOnce();
    act(() => lock.change('writer'));
    await vi.waitFor(() => expect(w.me).toEqual({ userId: 'u1' }));
    expect(w.elsewhere).toBe(false);

    // Comes back to the tab: what came due meanwhile.
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(store.catchUpAuto).toHaveBeenCalledTimes(2));

    // Another tab takes over: this one stops, and no longer catches up.
    await act(() => lock.letGo());
    expect(w.elsewhere).toBe(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(store.catchUpAuto).toHaveBeenCalledTimes(2);

    act(() => root.unmount());
    expect(lock.stop).toHaveBeenCalledOnce();
  });

  it('leavesForTheServerWithoutSayingAnotherTabHasTheData', async () => {
    const root = createRoot(document.createElement('div'));
    await act(async () => root.render(<Probe />));
    act(() => lock.change('writer'));
    await vi.waitFor(() => expect(w.me).toEqual({ userId: 'u1' }));

    await act(() => w.chooseMode({ kind: 'server', url: '' }));
    expect(lock.stop).toHaveBeenCalledOnce();
    // What stopping makes the lock do: this page lets go.
    await act(() => lock.letGo());
    expect(w.elsewhere).toBe(false);
    expect(JSON.parse(localStorage.getItem('wealth:mode')!)).toEqual({
      kind: 'server',
      url: '',
    });
    act(() => root.unmount());
  });
});

describe('useWealth and the goals already spent', () => {
  beforeEach(() => {
    useMode({ kind: 'local' });
    vi.mocked(isNative).mockReturnValue(true);
    store.dashboard.mockResolvedValue({
      ...emptyDashboard,
      userId: 'u1',
    } as never);
  });

  it('fetchesThemOnlyWhileShownAndAgainAfterEachChange', async () => {
    const root = await mount();
    await act(() => w.completeGoal('g1', { completedOn: '2026-12-01' }));
    expect(store.completeGoal).toHaveBeenCalledWith('g1', {
      completedOn: '2026-12-01',
    });
    expect(w.notice).toBe(t().notices.goalCompleted);
    expect(store.completedGoals).not.toHaveBeenCalled();

    store.completedGoals.mockResolvedValueOnce([{ id: 'g1' }]);
    let release = () => {};
    await act(async () => {
      release = w.want('completed');
    });
    expect(w.loaded.completed).toBe(true);
    expect(w.completed).toEqual([{ id: 'g1' }]);
    await act(() => w.removePhoto('g1', 'p1'));
    expect(store.completedGoals).toHaveBeenCalledTimes(2);
    // A pull, or a backup restored.
    await act(() => w.reload());
    expect(store.completedGoals).toHaveBeenCalledTimes(3);
    release();
    act(() => root.unmount());
  });

  it('keepsTheYearPickedAndReadsItAgainAfterEachChange', async () => {
    const root = await mount();
    let release = () => {};
    await act(async () => {
      release = w.want('year');
    });
    await act(async () => w.pickYear(2025));
    expect(w.yearView).toEqual({ year: 2025, flow: { year: 2025 } });
    store.yearFlow.mockClear();
    await act(() => w.removePhoto('g1', 'p1'));
    expect(store.yearFlow.mock.calls).toEqual([[2025]]);
    // A failure keeps what is shown, and says so.
    store.yearFlow.mockRejectedValueOnce(new Error('closed'));
    await act(() => w.reload());
    expect(w.yearError).toBe('closed');
    expect(w.yearView?.year).toBe(2025);
    release();
    act(() => root.unmount());
  });

  it('showsTheLastYearPickedWhenAnEarlierOneArrivesLate', async () => {
    const root = await mount();
    let late = (_flow: { year: number }) => {};
    store.yearFlow.mockReturnValueOnce(
      new Promise((resolve) => {
        late = resolve;
      }),
    );
    await act(async () => w.pickYear(2025));
    await act(async () => w.pickYear(2026));
    await act(async () => late({ year: 2025 }));
    expect(w.year).toBe(2026);
    expect(w.yearView).toEqual({ year: 2026, flow: { year: 2026 } });
    act(() => root.unmount());
  });

  it('showsThePhotosAddedBeforeOneIsRefused', async () => {
    const root = await mount();
    let release = () => {};
    await act(async () => {
      release = w.want('completed');
    });
    store.completedGoals.mockClear();
    addPhoto
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error(t().errors.badPhoto));
    const files = [new Blob(), new Blob(), new Blob()];
    expect(await act(() => w.addPhotos('g1', files))).toBe(false);
    expect(addPhoto).toHaveBeenCalledTimes(2);
    expect(store.completedGoals).toHaveBeenCalledOnce();
    expect(w.error).toBe(t().errors.badPhoto);
    release();
    act(() => root.unmount());
  });
});
