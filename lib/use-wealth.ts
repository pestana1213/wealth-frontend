'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as NativeApp } from '@capacitor/app';
import {
  isApiError,
  request,
  signIn,
  SIGNED_OUT_EVENT,
  withRetry,
  type ApiError,
} from '@/lib/api';
import { goalLine } from '@/lib/goals';
import type { Movement, Places } from '@/lib/movement';
import * as nativeAuth from '@/lib/native-auth';
import { explainRecurring } from '@/lib/recurring';
import { isNative } from '@/lib/platform';
import {
  emptyDashboard,
  normalizeDashboard,
  type Account,
  type AccountType,
  type AccountUpdate,
  type Bucket,
  type BucketUpdate,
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
} from '@/lib/types';

const at = (path: string, id: string) => `${path}/${encodeURIComponent(id)}`;

// One account's valuations on or after `from` (yyyy-MM-dd), newest first.
export const valuationsSince = (accountId: string, from: string) =>
  request<Valuation[]>(
    `${at('/accounts', accountId)}/valuations?from=${encodeURIComponent(from)}`,
  );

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

/*
 * Only the dashboard is loaded up front: every screen reads it. The rest is
 * fetched when a screen or sheet that shows it is on screen, through useNeed.
 * After a change, what is on screen is fetched again and the rest is marked
 * out of date, to be fetched when it is next needed.
 */
export type Resource = 'history' | 'recurring' | 'valuations';
const RESOURCES: Resource[] = ['history', 'recurring', 'valuations'];

export function useWealth() {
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
  const [valuations, setValuations] = useState<Record<string, Valuation[]>>({});
  const [valuationsLoading, setValuationsLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  // How many mounted screens use each resource, and which are up to date.
  const wanted = useRef(new Map<Resource, number>());
  const fresh = useRef(new Set<Resource>());
  // Whether each has arrived at least once, so a screen can tell "none" from
  // "not yet".
  const [loaded, setLoaded] = useState<Record<Resource, boolean>>({
    history: false,
    recurring: false,
    valuations: false,
  });
  // The dashboard the loaders read; a ref so a loader started from an effect
  // sees the latest one.
  const dashboardRef = useRef<Dashboard>(emptyDashboard);

  // Only accounts with a recorded value have a series worth fetching.
  async function loadValuations(accounts: Account[]) {
    const valued = accounts.filter((item) => item.marketValue != null);
    setValuationsLoading(true);
    const results = await Promise.allSettled(
      valued.map((item) =>
        request<Valuation[]>(`${at('/accounts', item.id)}/valuations`),
      ),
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
    return true;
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
      const first = await request<TransactionPage>('/transactions?page=0');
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
      const result = await request<TransactionPage>(
        `/transactions?page=${page}`,
      );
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
        request<Recurring[]>('/v1/recurring'),
        request<DueOccurrence[]>('/v1/recurring/due'),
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
  const loaders = {
    history: loadHistory,
    recurring: loadRecurring,
    valuations: () => loadValuations(dashboardRef.current.accounts),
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
    await Promise.all(
      active.filter((item) => item !== 'valuations').map(load),
    );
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
  // wealth-service reads the user from the token, so no request names them.
  async function refresh() {
    takeDashboard(normalizeDashboard(await request<Dashboard>('/dashboard')));
    await loadInUse();
  }
  function forget() {
    setMe(null);
    takeDashboard(emptyDashboard);
    fresh.current = new Set();
    setLoaded({ history: false, recurring: false, valuations: false });
    historyGeneration.current += 1;
    nextPage.current = null;
    setTransactions([]);
    setHistoryTotal(0);
    setHasMoreHistory(false);
    setHistoryMoreError('');
    setRecurring([]);
    setDue([]);
    setRecurringError('');
    setValuations({});
  }

  // Android, after either way in. Registering is idempotent; it is what the
  // web callback does on the server.
  async function enter(session: nativeAuth.NativeSession) {
    const user = await request<{ id: string }>('/users/me', undefined, 'POST');
    await nativeAuth.rememberUser(user.id);
    setMe({ userId: user.id, name: session.name, email: session.email });
    await refresh();
  }
  // Android: the browser login comes back through the app's URL scheme.
  async function completeLogin(url: string) {
    setBusy(true);
    setError('');
    try {
      const session = await nativeAuth.finishLogin(url);
      if (session) await enter(session);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setRestoring(false);
    }
  }

  useEffect(() => {
    let current = true;
    let leaving = false;
    if (isNative()) {
      // Opens on the stored session; with none, the login screen shows.
      void (async () => {
        const launch = await NativeApp.getLaunchUrl();
        if (launch?.url && nativeAuth.isCallback(launch.url))
          return completeLogin(launch.url);
        const session = await nativeAuth.readSession();
        if (!session || !current) return;
        setMe({
          userId: session.userId ?? '',
          name: session.name,
          email: session.email,
        });
        await refresh();
      })()
        .catch((e: Error) => current && setError(e.message))
        .finally(() => current && setRestoring(false));
      const opened = NativeApp.addListener('appUrlOpen', ({ url }) => {
        if (nativeAuth.isCallback(url)) void completeLogin(url);
      });
      // wealth-service refused the token, or it could not be renewed.
      const signedOut = () => forget();
      window.addEventListener(SIGNED_OUT_EVENT, signedOut);
      return () => {
        current = false;
        void opened.then((handle) => handle.remove());
        window.removeEventListener(SIGNED_OUT_EVENT, signedOut);
      };
    }
    void fetch('/api/auth/me', { cache: 'no-store' })
      .then(async (response) => {
        const session = (
          response.ok ? await response.json() : {}
        ) as Partial<Me>;
        if (!current) return;
        // No session, or one opened before login registered users: logging in
        // again registers the user and brings the id.
        if (!session.userId) {
          leaving = true;
          signIn();
          return;
        }
        setMe({
          userId: session.userId,
          name: session.name,
          email: session.email,
        });
        const dashboard = normalizeDashboard(
          await request<Dashboard>('/dashboard'),
        );
        if (!current) return;
        takeDashboard(dashboard);
        void loadInUse();
      })
      .catch((e: Error) => {
        if (current)
          setError(
            e instanceof TypeError
              ? 'Não foi possível contactar o servidor. Tenta outra vez.'
              : e.message,
          );
      })
      // While the browser heads to the login the splash stays up.
      .finally(() => current && !leaving && setRestoring(false));
    return () => {
      current = false;
    };
    // Runs once on mount: load the signed-in user.
  }, []);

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
        await refresh();
      } catch {
        setNotice(`${done ?? 'Guardado'}. Puxa para atualizar os saldos.`);
      }
      return true;
    } catch (e) {
      setError(
        (isApiError(e) ? explain?.(e) : undefined) ?? (e as Error).message,
      );
      return false;
    } finally {
      setBusy(false);
    }
  }

  // A refused change to a recurring usually means this view is behind (handled
  // on another device, finished, edited): the list is fetched again.
  async function runRecurring(
    task: () => Promise<unknown>,
    done: string,
  ) {
    const ok = await run(task, done, explainRecurring);
    if (!ok) await loadRecurring();
    return ok;
  }

  // Memoised so derived lists keep their identity until the dashboard changes.
  const summary = useMemo(() => summarize(data), [data]);

  return {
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
    busy,
    error,
    notice,
    setError,
    setNotice,
    summary,
    recurring,
    due,
    recurringError,
    loaded,
    want,
    buckets: summary.buckets,
    goals: summary.goals,
    places: summary.places,
    // Android: the app's own form. Resolves the second-factor challenge when
    // the account asks for one, true once in, false on failure.
    async signInWithPassword(loginName: string, password: string) {
      setBusy(true);
      setError('');
      try {
        const step = await nativeAuth.signInWithPassword(loginName, password);
        if (step.kind === 'otp') return step.challenge;
        await enter(step.session);
        return true;
      } catch (e) {
        setError((e as Error).message);
        return false;
      } finally {
        setBusy(false);
      }
    },
    async confirmCode(challenge: string, code: string) {
      setBusy(true);
      setError('');
      try {
        const step = await nativeAuth.confirmCode(challenge, code);
        if (step.kind === 'otp') return step.challenge;
        await enter(step.session);
        return true;
      } catch (e) {
        setError((e as Error).message);
        return false;
      } finally {
        setBusy(false);
      }
    },
    // Android: the identity provider's pages in a browser sheet, for registering,
    // recovering a password or using a passkey.
    async signIn() {
      setError('');
      try {
        await nativeAuth.startLogin();
      } catch (e) {
        setError((e as Error).message);
      }
    },
    // Ends the session here and at the identity provider. On the web the login page is where
    // it lands; on Android the app goes back to its own login screen.
    async disconnect() {
      if (!isNative()) {
        window.location.assign('/api/auth/logout');
        return;
      }
      await nativeAuth.logout();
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
    record: (movement: Movement) =>
      run(
        () => withRetry(() => request('/transactions', movement)),
        'Movimento registado',
      ),
    reverse: (id: string) =>
      run(
        () =>
          withRetry(() =>
            request(`${at('/transactions', id)}/reversal`, undefined, 'POST'),
          ),
        'Movimento revertido',
        (e) =>
          e.status === 409 && !e.problem.detail
            ? 'Uma finalidade deste movimento mudou de conta desde então, por isso já não pode ser revertido.'
            : undefined,
      ),
    createAccount: (name: string, type: AccountType, amount: string) =>
      run(
        () =>
          request('/accounts', {
            name,
            type,
            currentAmount: amount || '0',
          }),
        'Conta criada',
      ),
    updateAccount: (id: string, body: AccountUpdate) =>
      run(
        () => request(at('/accounts', id), body, 'PATCH'),
        'Conta atualizada',
      ),
    async recordValuation(accountId: string, value: string, valuedAt: string) {
      setBusy(true);
      setError('');
      try {
        const valuation = await request<Valuation>(
          `${at('/accounts', accountId)}/valuations`,
          { value, valuedAt },
        );
        setValuations((current) => ({
          ...current,
          [accountId]: [...(current[accountId] || []), valuation],
        }));
        setNotice('Valor registado');
        return true;
      } catch (e) {
        setError((e as Error).message);
        return false;
      } finally {
        setBusy(false);
      }
    },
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
          const bucket = await request<{ id: string }>('/buckets', {
            accountId,
            name,
            currentAmount: amount || '0',
          });
          if (goal?.amount && bucket?.id)
            await request('/goals', {
              bucketId: bucket.id,
              goalAmount: goal.amount,
              goalObjective: goal.date || null,
            });
        },
        'Finalidade criada',
        (e) =>
          e.status === 404
            ? 'Essa conta já não existe. Atualiza e escolhe outra.'
            : undefined,
      ),
    // Moving to another account goes first and alone: it needs the bucket
    // empty, and a new amount belongs to the new account.
    updateBucket: (id: string, { accountId, ...rest }: BucketUpdate) => {
      let moving = false;
      return run(
        async () => {
          if (accountId) {
            moving = true;
            await request(at('/buckets', id), { accountId }, 'PATCH');
            moving = false;
          }
          if (Object.keys(rest).length)
            await request(at('/buckets', id), rest, 'PATCH');
        },
        accountId ? 'Finalidade mudada de conta' : 'Finalidade atualizada',
        (e) => {
          if (!moving) return undefined;
          if (e.status === 409)
            return 'Só uma finalidade vazia pode mudar de conta. Tira-lhe primeiro o dinheiro (Mover ou Gastar) e depois muda a conta.';
          if (e.status === 404)
            return 'Essa conta já não existe. Atualiza e escolhe outra.';
          return undefined;
        },
      );
    },
    archiveBucket: (id: string) =>
      run(
        () => request(at('/buckets', id), undefined, 'DELETE'),
        'Finalidade arquivada',
      ),
    createGoal: (bucketId: string, amount: string, date: string) =>
      run(
        () =>
          request('/goals', {
            bucketId,
            goalAmount: amount,
            goalObjective: date || null,
          }),
        'Objetivo criado',
      ),
    updateGoal: (id: string, body: GoalUpdate) =>
      run(
        () => request(at('/goals', id), body, 'PATCH'),
        'Objetivo atualizado',
      ),
    createRecurring: (body: RecurringInput) =>
      runRecurring(() => request('/v1/recurring', body), 'Recorrente criado'),
    updateRecurring: (id: string, body: RecurringUpdate) =>
      runRecurring(
        () => request(at('/v1/recurring', id), body, 'PATCH'),
        'Recorrente atualizado',
      ),
    deleteRecurring: (id: string) =>
      runRecurring(
        () => request(at('/v1/recurring', id), undefined, 'DELETE'),
        'Recorrente apagado',
      ),
    // Both act on the recurring's oldest waiting occurrence. Only "busy;
    // retry" is sent again: repeating any other refusal could confirm the
    // next occurrence instead.
    confirmDue: (id: string, body: ConfirmBody = {}) =>
      runRecurring(
        () =>
          withRetry(() =>
            request(
              `${at('/v1/recurring', id)}/confirm`,
              Object.keys(body).length ? body : undefined,
              'POST',
            ),
          ),
        'Movimento registado',
      ),
    skipDue: (id: string) =>
      runRecurring(
        () => request(`${at('/v1/recurring', id)}/skip`, undefined, 'POST'),
        'Ocorrência saltada',
      ),
    deleteGoal: (id: string) =>
      run(
        () => request(at('/goals', id), undefined, 'DELETE'),
        'Objetivo removido',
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
