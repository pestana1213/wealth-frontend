'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as NativeApp } from '@capacitor/app';
import {
  isApiError,
  SIGNED_OUT_EVENT,
  TokenRefused,
  Unreachable,
  withRetry,
  type ApiError,
} from '@/lib/api';
import {
  currentStore,
  localSaved,
  openLocal,
  openServer as openServerStore,
  type ServerStore,
} from '@/lib/store';
import { day, today } from '@/lib/format';
import { goalLine } from '@/lib/goals';
import { currentPhotos } from '@/lib/photos';
import { locale, t } from '@/lib/i18n';
import type { Stuck } from '@/lib/local/rules/recurring';
import { claimWriter, type WriterLock } from '@/lib/local/writer-lock';
import { resolveMode, saveMode, type Mode } from '@/lib/mode';
import type { WriteCall } from '@/lib/local/explicit';
import type { Refused } from '@/lib/store/outbox';
import type { WealthStore, YearFlow } from '@/lib/store/types';
import type { Movement, Places } from '@/lib/movement';
import * as auth from '@/lib/auth';
import { explainRecurring } from '@/lib/recurring';
import { isNative } from '@/lib/platform';
import { featuredYear } from '@/lib/year';
import {
  emptyDashboard,
  type Account,
  type AccountType,
  type AccountUpdate,
  type Asset,
  type AssetInput,
  type AssetUpdate,
  type Bucket,
  type BucketUpdate,
  type CompletedGoal,
  type Completion,
  type ConfirmBody,
  type Dashboard,
  type DueOccurrence,
  type Goal,
  type GoalUpdate,
  type Me,
  type Recurring,
  type RecurringInput,
  type RecurringUpdate,
  type Transaction,
  type TransactionPage,
  type Valuation,
  type ValuationInput,
  type ValuationUpdate,
} from '@/lib/types';

// One account's valuations on or after `from` (yyyy-MM-dd), newest first.
export const valuationsSince = (accountId: string, from: string) =>
  currentStore().valuations(accountId, from);

// Figures every screen reads, derived once from the dashboard. Buckets and goals
// arrive nested in their account; the flat lists keep the parent's id.
export function summarize(data: Dashboard) {
  const total = Number(data.totalAmount);
  const allocated = Number(data.allocatedAmount);
  const unallocated = Number(data.availableAmount);
  const worth = Number(data.marketAmount ?? data.totalAmount);
  const gain = Number(data.marketGain ?? 0);
  const valued = data.accounts.some((item) => item.marketValue != null);
  const buckets: Bucket[] = data.accounts.flatMap((account) =>
    account.buckets.map((bucket) => ({ ...bucket, accountId: account.id })),
  );
  const goals: Goal[] = buckets.flatMap((bucket) =>
    bucket.goals.map((goal) => ({ ...goal, bucketId: bucket.id })),
  );
  const places: Places = { accounts: data.accounts, buckets };
  const accountOf = (bucketId: string) =>
    buckets.find((item) => item.id === bucketId)?.accountId;
  // What each bucket still lacks for the goal it is chasing.
  const gaps = buckets
    .map((bucket) => ({
      bucket,
      left: goalLine(bucket.goals, Number(bucket.currentAmount)).left,
    }))
    .filter((gap) => gap.left > 0)
    .sort((a, b) => b.left - a.left);
  // Accounts whose buckets claim more than they hold: allowed, but worth saying.
  const short = data.accounts.filter(
    (account) => Number(account.availableAmount) < 0,
  );
  return {
    total,
    allocated,
    unallocated,
    worth,
    gain,
    valued,
    buckets,
    goals,
    places,
    accountOf,
    gaps,
    short,
  };
}
export type Summary = ReturnType<typeof summarize>;

export const gainOf = (account: Account) =>
  account.marketValue == null
    ? 0
    : Number(account.marketValue) - Number(account.investedMoney);

// What catch-up had to leave for later, in a sentence. Nobody can confirm an
// AUTO occurrence by hand, so the person has to hear of it.
function explainStuck(stuck: Stuck[]) {
  if (stuck.length > 1)
    return t().notices.autoStuckMany(
      new Intl.ListFormat(locale()).format(stuck.map((item) => item.name)),
    );
  const [{ name, dueOn, reason }] = stuck;
  return t().notices.autoStuck(name, day(dueOn), t().errors.refused[reason]);
}

/*
 * Only the dashboard is loaded up front: every screen reads it. The rest is
 * fetched when a screen or sheet that shows it is on screen, through useNeed.
 * After a change, what is on screen is fetched again and the rest is marked
 * out of date, to be fetched when it is next needed.
 */
export type Resource =
  | 'history'
  | 'recurring'
  | 'valuations'
  | 'assets'
  | 'completed'
  | 'years'
  | 'year';

const RESOURCES: Resource[] = [
  'history',
  'recurring',
  'valuations',
  'assets',
  'completed',
  'years',
  'year',
];
const NOTHING_LOADED: Record<Resource, boolean> = {
  history: false,
  recurring: false,
  valuations: false,
  assets: false,
  completed: false,
  years: false,
  year: false,
};

// Server mode's connection state: how the server was last found, or that a
// round is under way; how many changes wait in the outbox and how many the
// server refused; when the copy on screen was pulled. Local mode is always
// online with nothing waiting.
export type Sync = {
  state: 'online' | 'offline' | 'syncing';
  waiting: number;
  refused: number;
  lastSyncedAt?: string;
};
const NOTHING_PENDING: Sync = { state: 'online', waiting: 0, refused: 0 };

// How often an offline app asks the server again.
const RETRY_MS = 10_000;
// How often an online app in sight runs a round, so what other devices
// recorded shows without the person asking. Each round downloads the whole
// snapshot, so not more often.
const SYNC_MS = 60_000;

export function useWealth() {
  // undefined while it is read, null until the person picks one.
  const [mode, setMode] = useState<Mode | null>();
  const [sync, setSync] = useState<Sync>(NOTHING_PENDING);
  // Server mode: the changes the server refused, for the person to redo or
  // discard.
  const [couldntSync, setCouldntSync] = useState<Refused[]>([]);
  // Server mode: the store over the server's copy, and the user it is
  // pulled for.
  const server = useRef<ServerStore | undefined>(undefined);
  // Server mode: this device's id, to tell the movements recorded here from
  // those recorded on another device. Null in local mode, where every one
  // is this device's.
  const [device, setDevice] = useState<string | null>(null);
  function takeServer(store: ServerStore) {
    server.current = store;
    setDevice(store.device ?? null);
    return store;
  }
  const user = useRef('');
  // In local mode in the browser: another tab of the app keeps the data.
  const [elsewhere, setElsewhere] = useState(false);
  const writerLock = useRef<WriterLock | undefined>(undefined);
  const [me, setMe] = useState<Me | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [data, setData] = useState<Dashboard>(emptyDashboard);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [historyError, setHistoryError] = useState('');
  // The history arrives a page at a time, newest first. `transactions` holds
  // the pages loaded so far; the total is how many exist on the server.
  const [historyTotal, setHistoryTotal] = useState(0);
  const [hasMoreHistory, setHasMoreHistory] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyMoreError, setHistoryMoreError] = useState('');
  // Refs, not state: two calls in the same tick (the observer firing twice)
  // must see each other at once, before React re-renders.
  const nextPage = useRef<number | null>(null);
  const loadingMore = useRef(false);
  // Bumped whenever the history starts over, so a page from before is dropped.
  const historyGeneration = useRef(0);
  // Recurring movements and the occurrences waiting for the person.
  const [recurring, setRecurring] = useState<Recurring[]>([]);
  const [due, setDue] = useState<DueOccurrence[]>([]);
  const [recurringError, setRecurringError] = useState('');
  // Goals already spent; the dashboard has only the open ones.
  const [completed, setCompleted] = useState<CompletedGoal[]>([]);
  const [completedError, setCompletedError] = useState('');
  // The years with data, latest first, and the one the Year screen shows.
  const [years, setYears] = useState<number[]>([]);
  const [yearView, setYearView] = useState<{
    year: number;
    flow: YearFlow | null;
  } | null>(null);
  const [yearError, setYearError] = useState('');
  // The year the person asked for; none, the one Home offers.
  const [pickedYear, setPickedYear] = useState<number>();
  const pickedYearRef = useRef<number | undefined>(undefined);
  const yearGeneration = useRef(0);
  const [valuations, setValuations] = useState<Record<string, Valuation[]>>({});
  const [valuationsLoading, setValuationsLoading] = useState(false);
  const [valuationsError, setValuationsError] = useState('');
  const [assets, setAssets] = useState<Asset[]>([]);
  const [assetsError, setAssetsError] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  // How many mounted screens use each resource, and which are up to date.
  const wanted = useRef(new Map<Resource, number>());
  const fresh = useRef(new Set<Resource>());
  // Whether each has arrived at least once, so a screen can tell "none" from
  // "not yet".
  const [loaded, setLoaded] = useState(NOTHING_LOADED);
  // The dashboard the loaders read; a ref so a loader started from an effect
  // sees the latest one.
  const dashboardRef = useRef<Dashboard>(emptyDashboard);

  // Only accounts with a recorded value have a series worth fetching.
  async function loadValuations(accounts: Account[]) {
    const valued = accounts.filter((item) => item.marketValue != null);
    setValuationsLoading(true);
    const results = await Promise.allSettled(
      valued.map((item) => currentStore().valuations(item.id)),
    );
    setValuations(
      Object.fromEntries(
        valued.map((item, index) => {
          const result = results[index];
          return [item.id, result.status === 'fulfilled' ? result.value : []];
        }),
      ),
    );
    setValuationsLoading(false);
    const failed = results.find((result) => result.status === 'rejected');
    setValuationsError(failed ? (failed.reason as Error).message : '');
    return !failed;
  }
  async function loadAssets() {
    try {
      setAssets((await currentStore().assets()) ?? []);
      setAssetsError('');
      return true;
    } catch (e) {
      setAssetsError((e as Error).message);
      return false;
    }
  }
  function takePage(result: TransactionPage) {
    const next = result.page + 1;
    nextPage.current = next < result.totalPages ? next : null;
    setHasMoreHistory(nextPage.current !== null);
    setHistoryTotal(result.totalElements);
  }
  // Starts the history over from its newest page, as after any change.
  async function loadHistory() {
    const generation = ++historyGeneration.current;
    try {
      const first = await currentStore().transactions(0);
      if (generation !== historyGeneration.current) return;
      setTransactions(first.content);
      takePage(first);
      setHistoryError('');
      setHistoryMoreError('');
      return true;
    } catch (e) {
      // The history is secondary: a failure here must not hide the balances.
      if (generation === historyGeneration.current)
        setHistoryError((e as Error).message);
      return false;
    }
  }
  // Appends the next page. A movement recorded meanwhile shifts the pages by
  // one, so anything already on screen is skipped rather than shown twice.
  async function loadMoreHistory() {
    const page = nextPage.current;
    if (page === null || loadingMore.current) return;
    const generation = historyGeneration.current;
    loadingMore.current = true;
    setHistoryLoading(true);
    setHistoryMoreError('');
    try {
      const result = await currentStore().transactions(page);
      if (generation !== historyGeneration.current) return;
      setTransactions((current) => {
        const seen = new Set(current.map((item) => item.transactionId));
        return [
          ...current,
          ...result.content.filter((item) => !seen.has(item.transactionId)),
        ];
      });
      takePage(result);
    } catch (e) {
      if (generation === historyGeneration.current)
        setHistoryMoreError((e as Error).message);
    } finally {
      loadingMore.current = false;
      setHistoryLoading(false);
    }
  }
  // Like the history, secondary: a failure here must not hide the balances.
  async function loadRecurring() {
    try {
      const [items, waiting] = await Promise.all([
        currentStore().recurring(),
        currentStore().dueOccurrences(),
      ]);
      setRecurring(items ?? []);
      setDue(waiting ?? []);
      setRecurringError('');
      return true;
    } catch (e) {
      setRecurringError((e as Error).message);
      return false;
    }
  }
  async function loadCompleted() {
    try {
      setCompleted((await currentStore().completedGoals()) ?? []);
      setCompletedError('');
      return true;
    } catch (e) {
      setCompletedError((e as Error).message);
      return false;
    }
  }
  // Home's card only: without it, Home stands.
  async function loadYears() {
    try {
      setYears(await currentStore().years());
      return true;
    } catch {
      return false;
    }
  }
  async function loadYear() {
    const generation = ++yearGeneration.current;
    try {
      const found = await currentStore().years();
      const picked = pickedYearRef.current;
      const year =
        picked !== undefined && found.includes(picked)
          ? picked
          : featuredYear(found, today())?.year;
      const flow =
        year === undefined ? null : await currentStore().yearFlow(year);
      if (generation !== yearGeneration.current) return;
      setYears(found);
      setYearView(year === undefined ? null : { year, flow });
      pickedYearRef.current = year;
      setPickedYear(year);
      setYearError('');
      return true;
    } catch (e) {
      if (generation === yearGeneration.current)
        setYearError((e as Error).message);
      return false;
    }
  }
  const loaders = {
    history: loadHistory,
    recurring: loadRecurring,
    completed: loadCompleted,
    years: loadYears,
    year: loadYear,
    valuations: () => loadValuations(dashboardRef.current.accounts),
    assets: loadAssets,
  };
  const loadersRef = useRef(loaders);
  useEffect(() => {
    loadersRef.current = loaders;
  });
  // Fetches one resource; a failure leaves it out of date, to try again.
  async function load(resource: Resource) {
    fresh.current.add(resource);
    const ok = await loadersRef.current[resource]();
    if (ok) setLoaded((current) => ({ ...current, [resource]: true }));
    else fresh.current.delete(resource);
  }
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });
  const inUse = () =>
    RESOURCES.filter((resource) => (wanted.current.get(resource) ?? 0) > 0);
  // After the dashboard: what is on screen again, the rest marked out of date.
  // Valuations only draw charts, so nothing waits for them.
  async function loadInUse() {
    const active = inUse();
    fresh.current = new Set();
    if (active.includes('valuations')) void load('valuations');
    await Promise.all(active.filter((item) => item !== 'valuations').map(load));
  }
  function takeDashboard(dashboard: Dashboard) {
    dashboardRef.current = dashboard;
    setData(dashboard);
  }
  // A screen that shows a resource asks for it while it is on screen; it is
  // fetched unless already up to date. Returns the release.
  const want = useCallback((resource: Resource) => {
    wanted.current.set(resource, (wanted.current.get(resource) ?? 0) + 1);
    // Before the dashboard arrives, the first load picks it up.
    if (dashboardRef.current.userId && !fresh.current.has(resource))
      void loadRef.current(resource);
    return () => {
      wanted.current.set(resource, (wanted.current.get(resource) ?? 1) - 1);
    };
  }, []);
  // Shows what the store holds now: in server mode, the copy as last pulled.
  async function show() {
    takeDashboard(await currentStore().dashboard());
    await loadInUse();
  }
  // Server mode, after an error from the server: offline, the copy is shown
  // read only. Rethrows when there is no copy of this user's to show, or the
  // session is gone (the login shows instead).
  async function fallBack(store: ServerStore, error: unknown) {
    if (error instanceof auth.SignedOut) throw error;
    const copy = await store.copy();
    if (copy?.userId !== user.current) throw error;
    if (error instanceof Unreachable)
      setSync((current) => ({
        ...current,
        state: 'offline',
        lastSyncedAt: copy.syncedAt,
      }));
    else setError((error as Error).message);
  }
  // The outbox as it is now, and the refused changes in it.
  async function takeOutbox(store: ServerStore) {
    const [counts, list] = await Promise.all([
      store.outbox(),
      store.refusedChanges(),
    ]);
    setSync((current) => ({ ...current, ...counts }));
    setCouldntSync(list);
  }
  // Server mode brings its copy in step with the server first. Over a copy of
  // this user's, a round sends what waits and pulls; with none yet, only a
  // pull can bring one.
  async function refresh() {
    const store = server.current;
    if (store) {
      const pulledFor = user.current;
      try {
        const copy = await store.copy();
        if (copy?.userId === pulledFor) {
          // Offline stays offline while a round looks for the server, so
          // the indicator does not blink every RETRY_MS.
          setSync((current) =>
            current.state === 'offline'
              ? current
              : { ...current, state: 'syncing' },
          );
          const { offline, waiting, refused } = await store.sync();
          const [pulled, list] = await Promise.all([
            offline ? copy : store.copy(),
            store.refusedChanges(),
          ]);
          if (user.current !== pulledFor) return;
          setSync({
            state: offline ? 'offline' : 'online',
            waiting,
            refused,
            lastSyncedAt: pulled?.syncedAt,
          });
          setCouldntSync(list);
        } else {
          await store.pull(pulledFor);
          const pulled = await store.copy();
          setSync({ ...NOTHING_PENDING, lastSyncedAt: pulled?.syncedAt });
          await takeOutbox(store);
        }
      } catch (e) {
        setSync((current) =>
          current.state === 'syncing'
            ? { ...current, state: 'online' }
            : current,
        );
        await fallBack(store, e);
      }
      // Signed out meanwhile: nothing of theirs may show.
      if (user.current !== pulledFor) return;
    }
    await show();
  }
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  });
  // After a change. With an outbox the change is in the copy already: it
  // shows at once, and the round the store started is followed meanwhile, so
  // a server that never answers holds nothing up.
  async function changed() {
    const store = server.current;
    if (!store) return refresh();
    await show();
    await takeOutbox(store);
    void refresh().catch(() => undefined);
  }
  function forget() {
    user.current = '';
    setSync(NOTHING_PENDING);
    setCouldntSync([]);
    setMe(null);
    takeDashboard(emptyDashboard);
    fresh.current = new Set();
    setLoaded(NOTHING_LOADED);
    historyGeneration.current += 1;
    nextPage.current = null;
    setTransactions([]);
    setHistoryTotal(0);
    setHasMoreHistory(false);
    setHistoryMoreError('');
    setRecurring([]);
    setDue([]);
    setRecurringError('');
    setCompleted([]);
    setCompletedError('');
    yearGeneration.current += 1;
    pickedYearRef.current = undefined;
    setPickedYear(undefined);
    setYears([]);
    setYearView(null);
    setYearError('');
    setValuations({});
    setValuationsError('');
    setAssets([]);
    setAssetsError('');
  }

  // The first start after a login: registering is idempotent and brings the
  // id wealth-service knows this user by.
  async function enter(session: auth.Session) {
    takeServer(await openServerStore());
    const registered = await currentStore()
      .register()
      .catch((e: unknown) => {
        // The token is minutes old: wealth-service refusing it means the two
        // disagree, and signing in again would only loop.
        throw e instanceof TokenRefused
          ? new Error(t().errors.tokenRefusedAtLogin)
          : e;
      });
    await auth.rememberUser(registered.id);
    user.current = registered.id;
    setMe({ userId: registered.id, name: session.name, email: session.email });
    await refresh();
  }
  // Android: the browser login comes back through the app's URL scheme.
  // Resolves false when the URL belonged to no login in progress.
  async function completeLogin(url: string) {
    setBusy(true);
    setError('');
    try {
      const session = await auth.finishLogin(url);
      if (!session) return false;
      await enter(session);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
    return true;
  }

  // Server mode opens on the stored session; with none, the login screen
  // shows. The web callback was turned into a session before the app started
  // (src/main.tsx). Returns the cleanup.
  function openServer() {
    let current = true;
    void (async () => {
      if (isNative()) {
        const launch = await NativeApp.getLaunchUrl();
        if (!current) return;
        // A launch URL from a login that is long over (the app restarted
        // from the recents list) is no reason to hide the stored session.
        if (
          launch?.url &&
          auth.isCallback(launch.url) &&
          (await completeLogin(launch.url))
        )
          return;
        if (!current) return;
      }
      const session = await auth.readSession();
      if (!session || !current) return;
      setMe({
        userId: session.userId ?? '',
        name: session.name,
        email: session.email,
      });
      if (!session.userId) return enter(session);
      const store = takeServer(await openServerStore());
      user.current = session.userId;
      // A copy of this user's shows at once, and is pulled meanwhile.
      if ((await store.copy())?.userId !== session.userId) return refresh();
      await show();
      void refresh().catch((e: Error) => current && setError(e.message));
    })()
      .catch((e: Error) => current && setError(e.message))
      .finally(() => current && setRestoring(false));
    const opened = isNative()
      ? NativeApp.addListener('appUrlOpen', ({ url }) => {
          if (auth.isCallback(url)) void completeLogin(url);
        })
      : undefined;
    // wealth-service refused the token, it could not be renewed, or the
    // server changed.
    const signedOut = () => forget();
    window.addEventListener(SIGNED_OUT_EVENT, signedOut);
    // A chance the server answers again: the network is back, or the person
    // is. What waits in the outbox goes then.
    const again = () => {
      if (!current || !user.current || !server.current) return;
      void refreshRef.current().catch(() => undefined);
    };
    const visible = () => {
      if (document.visibilityState === 'visible') again();
    };
    window.addEventListener('online', again);
    document.addEventListener('visibilitychange', visible);
    const resumed = isNative()
      ? NativeApp.addListener('resume', again)
      : undefined;
    return () => {
      current = false;
      void opened?.then((handle) => handle.remove());
      void resumed?.then((handle) => handle.remove());
      window.removeEventListener(SIGNED_OUT_EVENT, signedOut);
      window.removeEventListener('online', again);
      document.removeEventListener('visibilitychange', visible);
    };
  }

  // Local mode has no login: the device's single user is registered once.
  // The AUTO occurrences due by now are recorded on opening and on each
  // return to the app. In the browser one tab at a time holds the data
  // (lib/local/writer-lock.ts); Android has a single WebView, so no other
  // page could write. Returns the cleanup.
  function openDevice() {
    let current = true;
    // Whether this page may write now, and whether it has read the data.
    let writer = false;
    let opened = false;
    async function catchUp() {
      const stuck = await (await openLocal()).catchUpAuto();
      if (current && stuck.length) setError(explainStuck(stuck));
    }
    function open() {
      writer = true;
      opened = true;
      setElsewhere(false);
      setRestoring(true);
      void (async () => {
        const user = await (await openLocal()).register();
        if (!current) return;
        setMe({ userId: user.id });
        await catchUp();
        await refresh();
      })()
        .catch((e: Error) => current && setError(e.message))
        .finally(() => current && setRestoring(false));
    }
    // Back in the foreground, maybe days later: what came due meanwhile.
    const resume = () => {
      if (!writer || !current) return;
      void catchUp()
        .then(refresh)
        .catch((e: Error) => current && setError(e.message));
    };

    if (isNative()) {
      open();
      const resumed = NativeApp.addListener('resume', resume);
      return () => {
        current = false;
        void resumed.then((handle) => handle.remove());
      };
    }

    const visible = () => {
      if (document.visibilityState === 'visible') resume();
    };
    document.addEventListener('visibilitychange', visible);
    const lock = claimWriter({
      onChange: (state) => {
        if (!current) return;
        if (state === 'elsewhere') {
          setElsewhere(true);
          setRestoring(false);
        }
        // Another tab has changed the data since this one read it.
        else if (opened) window.location.reload();
        else open();
      },
      letGo: async () => {
        writer = false;
        if (current) setElsewhere(true);
        await localSaved();
      },
    });
    // Leaving local mode stops this page the way unmounting does, so it never
    // shows "open in another tab" on its way out.
    const close = () => {
      current = false;
      lock.stop();
      document.removeEventListener('visibilitychange', visible);
    };
    writerLock.current = { takeOver: () => lock.takeOver(), stop: close };
    return close;
  }

  // Reads the mode once; with none yet, the picker shows.
  useEffect(() => {
    let current = true;
    void resolveMode()
      // Unreadable storage: the person picks again.
      .catch(() => null)
      .then((found) => {
        if (!current) return;
        setMode(found);
        if (!found) setRestoring(false);
      });
    return () => {
      current = false;
    };
  }, []);

  // Opens the app in the mode chosen. It runs once per page: after the first
  // choice, switching modes starts the page over (chooseMode).
  const kind = mode?.kind;
  useEffect(() => {
    if (kind === 'server') return openServer();
    if (kind === 'local') return openDevice();
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);

  // Offline: the server is asked again until it answers; with an outbox,
  // each time is a round.
  const offline = sync.state === 'offline';
  useEffect(() => {
    if (!offline) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const later = () => {
      timer = setTimeout(() => {
        void refreshRef
          .current()
          .catch(() => undefined)
          .finally(() => {
            if (!stopped) later();
          });
      }, RETRY_MS);
    };
    later();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [offline]);

  // Server mode, signed in and online: a round a minute while the page is
  // in sight. Hidden, it waits; the return itself runs a round (openServer).
  // Offline, the retry above runs instead.
  const polling = kind === 'server' && me !== null && !offline;
  useEffect(() => {
    if (!polling) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
      clearTimeout(timer);
      if (stopped || document.visibilityState !== 'visible') return;
      timer = setTimeout(() => {
        void refreshRef
          .current()
          .catch(() => undefined)
          .finally(later);
      }, SYNC_MS);
    };
    later();
    document.addEventListener('visibilitychange', later);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', later);
    };
  }, [polling]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 3200);
    return () => clearTimeout(timer);
  }, [notice]);

  // Runs a change, then reloads. Resolves true when the change went through.
  // `explain` words a refusal for the action at hand; otherwise the person
  // reads the server's detail.
  async function run(
    task: () => Promise<unknown>,
    done?: string,
    explain?: (error: ApiError) => string | undefined,
  ) {
    setBusy(true);
    setError('');
    try {
      await task();
      if (done) setNotice(done);
      try {
        await changed();
      } catch {
        setNotice(t().notices.pullToRefresh(done ?? t().notices.saved));
      }
      return true;
    } catch (e) {
      setError(
        (isApiError(e) ? explain?.(e) : undefined) ?? (e as Error).message,
      );
      if (e instanceof Unreachable && server.current)
        await fallBack(server.current, e).catch(() => undefined);
      return false;
    } finally {
      setBusy(false);
    }
  }

  // The writes for a change. One that redoes the refused change `redo`
  // also takes it off the list, in the same transaction.
  const writes = (redo?: string): Pick<WealthStore, WriteCall> =>
    redo && server.current ? server.current.redo(redo) : currentStore();

  // The assets a valuation names for the first time go before it. Each has its
  // id already, so trying again after a failure makes none twice.
  async function createAssets(made: readonly AssetInput[]) {
    for (const asset of made) await currentStore().createAsset(asset);
  }

  // A refused change to a recurring usually means this view is behind (handled
  // on another device, finished, edited): the list is fetched again.
  async function runRecurring(task: () => Promise<unknown>, done: string) {
    const ok = await run(task, done, explainRecurring);
    if (!ok) await loadRecurring();
    return ok;
  }

  // Memoised so derived lists keep their identity until the dashboard changes.
  const summary = useMemo(() => summarize(data), [data]);

  return {
    mode,
    sync,
    device,
    elsewhere,
    me,
    restoring,
    data,
    transactions,
    historyError,
    historyTotal,
    hasMoreHistory,
    historyLoading,
    historyMoreError,
    loadMoreHistory,
    valuations,
    valuationsLoading,
    valuationsError,
    assets,
    assetsError,
    busy,
    error,
    notice,
    setError,
    setNotice,
    summary,
    recurring,
    due,
    recurringError,
    completed,
    completedError,
    years,
    year: pickedYear,
    yearView,
    yearError,
    pickYear(year: number) {
      pickedYearRef.current = year;
      setPickedYear(year);
      void load('year');
    },
    loaded,
    want,
    buckets: summary.buckets,
    goals: summary.goals,
    places: summary.places,
    // The first choice opens the app in place. A later switch saves the new
    // mode and starts the page over, once this page has let go of the
    // device's data and saved it. Nothing is deleted either way.
    async chooseMode(next: Mode) {
      setError('');
      try {
        saveMode(next);
      } catch (e) {
        setError((e as Error).message);
        return;
      }
      if (mode === null) {
        setRestoring(true);
        setMode(next);
        return;
      }
      writerLock.current?.stop();
      await localSaved();
      window.location.reload();
    },
    // Asks the tab that holds the device's data to let go of it.
    takeOver: () => writerLock.current?.takeOver(),
    // The identity provider's login: the whole page on the web, a browser
    // sheet on Android.
    async signIn() {
      setError('');
      try {
        await auth.startLogin();
      } catch (e) {
        setError((e as Error).message);
      }
    },
    // Ends the session here and at the identity provider. The web goes
    // through the provider's logout page and back; Android goes back to the
    // login screen. The copy of the server's data goes too.
    async disconnect() {
      await server.current?.clear().catch(() => undefined);
      await auth.logout();
      forget();
    },
    async reload() {
      setBusy(true);
      setError('');
      try {
        await refresh();
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setBusy(false);
      }
    },
    // A 409 that says "retry" means an account or bucket was busy with another
    // movement: it is sent again before the person hears of it.
    record: (movement: Movement, redo?: string) =>
      run(
        () => withRetry(() => writes(redo).createTransaction(movement)),
        t().notices.movementRecorded,
      ),
    recategorize: (id: string, category: string, redo?: string) =>
      run(
        () => writes(redo).updateTransaction(id, { category }),
        t().notices.categoryChanged,
      ),
    reverse: (id: string) =>
      run(
        () => withRetry(() => currentStore().reverseTransaction(id)),
        t().notices.movementReversed,
        (e) =>
          e.status === 409 && !e.problem.detail
            ? t().notices.reverseMoved
            : undefined,
      ),
    createAccount: (name: string, type: AccountType, amount: string) =>
      run(
        () =>
          currentStore().createAccount({
            name,
            type,
            currentAmount: amount || '0',
          }),
        t().notices.accountCreated,
      ),
    updateAccount: (id: string, body: AccountUpdate, redo?: string) =>
      run(
        () => writes(redo).updateAccount(id, body),
        t().notices.accountUpdated,
      ),
    // `made`: the assets its lines name that are not there yet.
    async recordValuation(
      accountId: string,
      input: ValuationInput,
      made: readonly AssetInput[] = [],
    ) {
      setBusy(true);
      setError('');
      try {
        await createAssets(made);
        const valuation = await currentStore().createValuation(
          accountId,
          input,
        );
        setValuations((current) => ({
          ...current,
          [accountId]: [...(current[accountId] || []), valuation],
        }));
        setNotice(t().notices.valueRecorded);
        // The dashboard's market value moves with it.
        await changed().catch(() => undefined);
        return true;
      } catch (e) {
        setError((e as Error).message);
        if (e instanceof Unreachable && server.current)
          await fallBack(server.current, e).catch(() => undefined);
        return false;
      } finally {
        setBusy(false);
      }
    },
    updateValuation: (
      accountId: string,
      id: string,
      body: ValuationUpdate,
      made: readonly AssetInput[] = [],
      redo?: string,
    ) =>
      run(async () => {
        await createAssets(made);
        await writes(redo).updateValuation(accountId, id, body);
      }, t().notices.valueCorrected),
    updateAsset: (id: string, body: AssetUpdate, redo?: string) =>
      run(() => writes(redo).updateAsset(id, body), t().notices.assetUpdated),
    // A purpose can be born with its goal: two requests, one gesture. It is
    // always a slice of one account.
    createBucket: (
      accountId: string,
      name: string,
      amount: string,
      goal?: { amount: string; date: string },
    ) =>
      run(
        async () => {
          const bucket = await currentStore().createBucket({
            accountId,
            name,
            currentAmount: amount || '0',
          });
          if (goal?.amount && bucket?.id)
            await currentStore().createGoal({
              bucketId: bucket.id,
              goalAmount: goal.amount,
              goalObjective: goal.date || null,
            });
        },
        t().notices.bucketCreated,
        (e) => (e.status === 404 ? t().notices.accountGone : undefined),
      ),
    // Moving to another account goes first and alone: it needs the bucket
    // empty, and a new amount belongs to the new account.
    updateBucket: (
      id: string,
      { accountId, ...rest }: BucketUpdate,
      redo?: string,
    ) => {
      let moving = false;
      return run(
        async () => {
          if (accountId) {
            moving = true;
            await writes(redo).updateBucket(id, { accountId });
            moving = false;
          }
          if (Object.keys(rest).length)
            await writes(redo).updateBucket(id, rest);
        },
        accountId ? t().notices.bucketMoved : t().notices.bucketUpdated,
        (e) => {
          if (!moving) return undefined;
          if (e.status === 409) return t().notices.onlyEmptyMoves;
          if (e.status === 404) return t().notices.accountGone;
          return undefined;
        },
      );
    },
    archiveBucket: (id: string) =>
      run(() => currentStore().archiveBucket(id), t().notices.bucketArchived),
    createGoal: (bucketId: string, amount: string, date: string) =>
      run(
        () =>
          currentStore().createGoal({
            bucketId,
            goalAmount: amount,
            goalObjective: date || null,
          }),
        t().notices.goalCreated,
      ),
    updateGoal: (id: string, body: GoalUpdate, redo?: string) =>
      run(() => writes(redo).updateGoal(id, body), t().notices.goalUpdated),
    createRecurring: (body: RecurringInput) =>
      runRecurring(
        () => currentStore().createRecurring(body),
        t().notices.recurringCreated,
      ),
    updateRecurring: (id: string, body: RecurringUpdate) =>
      runRecurring(
        () => currentStore().updateRecurring(id, body),
        t().notices.recurringUpdated,
      ),
    deleteRecurring: (id: string) =>
      runRecurring(
        () => currentStore().deleteRecurring(id),
        t().notices.recurringDeleted,
      ),
    // Both act on the recurring's oldest waiting occurrence. Only "busy;
    // retry" is sent again: repeating any other refusal could confirm the
    // next occurrence instead.
    confirmDue: (id: string, body: ConfirmBody = {}, redo?: string) =>
      runRecurring(
        () => withRetry(() => writes(redo).confirmOccurrence(id, body)),
        t().notices.movementRecorded,
      ),
    skipDue: (id: string, redo?: string) =>
      runRecurring(
        () => writes(redo).skipOccurrence(id),
        t().notices.occurrenceSkipped,
      ),
    // Server mode's "Couldn't sync" list.
    couldntSync,
    // Drops a refused change and the refused changes that depend on it.
    async discard(id: string) {
      const store = server.current;
      if (!store) return false;
      setError('');
      try {
        await store.discard(id);
        await takeOutbox(store);
        setNotice(t().couldntSync.discarded);
        return true;
      } catch (e) {
        setError((e as Error).message);
        return false;
      }
    },
    deleteGoal: (id: string) =>
      run(() => currentStore().deleteGoal(id), t().notices.goalRemoved),
    // The money leaves the bucket and the goal is spent, in one change.
    completeGoal: (id: string, body: Completion) =>
      run(
        () => withRetry(() => currentStore().completeGoal(id, body)),
        t().notices.goalCompleted,
      ),
    reopenGoal: (id: string) =>
      run(
        () => withRetry(() => currentStore().reopenGoal(id)),
        t().notices.goalReopened,
      ),
    // One change each: when one fails, those before it stay and are shown.
    addPhotos: (goalId: string, files: Blob[]) => {
      let added = 0;
      return run(async () => {
        try {
          for (const file of files) {
            await currentPhotos().add(goalId, file);
            added += 1;
          }
        } catch (e) {
          if (added) await changed().catch(() => undefined);
          throw e;
        }
      }, t().notices.photosAdded(files.length));
    },
    removePhoto: (goalId: string, photoId: string) =>
      run(
        () => currentStore().deleteGoalPhoto(goalId, photoId),
        t().notices.photoRemoved,
      ),
  };
}
export type Wealth = ReturnType<typeof useWealth>;

// Declares what a screen shows, so it is fetched while the screen is up.
export function useNeed(w: Wealth, ...resources: Resource[]) {
  const { want } = w;
  const key = resources.join(',');
  useEffect(() => {
    const releases = (key ? (key.split(',') as Resource[]) : []).map(want);
    return () => releases.forEach((release) => release());
  }, [want, key]);
}
