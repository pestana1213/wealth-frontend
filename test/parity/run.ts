import { expect } from 'vitest';
import { isApiError } from '@/lib/api';
import { uuidv7 } from '@/lib/local/schema';
import type { WealthStore } from '@/lib/store';

/*
 * A scenario is a list of WealthStore calls, each with what it must do, and
 * the dashboard it must end with. The same scenario runs against the server
 * (HttpStore) and against LocalStore, so the two keep the same rules.
 *
 * Values in a scenario may be references, resolved when the step runs:
 * - "@today", "@today-3", "@today+7": a date counted from the target's today;
 * - "@weekday", "@weekday+3": the ISO day of the week (1 = Monday) of that
 *   date, as a number;
 * - "@account:Main", "@bucket:Car", "@goal:…", "@transaction:…",
 *   "@recurring:…", "@asset:…", "@valuation:…": the id of what an earlier
 *   step created under that name;
 * - "@new:Buy car": an id made for this run, for a call that names the id of
 *   what it creates; the same name is the same id;
 * - "@user": the id register() gave.
 *
 * In what the store returns, every known id is replaced by its reference
 * (inside text too, as in "Reversal of …"), so expectations name things
 * instead of carrying ids.
 */

type Method = keyof WealthStore;
type Kind =
  | 'account'
  | 'asset'
  | 'bucket'
  | 'goal'
  | 'transaction'
  | 'recurring'
  | 'valuation';

export type Step = {
  // A WealthStore method, or catchUpAuto: recording AUTO occurrences due up
  // to today, which only a target that can do it on demand offers.
  call: Method | 'catchUpAuto';
  args?: unknown[];
  // The name later steps use for what this call creates. createAccount,
  // createAsset, createBucket and createRecurring default to the name they are given.
  as?: string;
  // The refusal the call must meet. Absent: the call must succeed.
  status?: 400 | 404 | 409;
  // What the call must return, compared as a subset (toMatchObject): fields
  // left out are not checked, but a list must have exactly the items given.
  // To check only the first items of a list, give an object keyed "0", "1"….
  returns?: unknown;
};

export type Scenario = {
  name: string;
  // Why the scenario cannot run against wealth-service, when it cannot.
  localOnly?: string;
  steps: Step[];
  // The whole dashboard at the end, compared exactly.
  dashboard?: unknown;
};

export type Target = {
  store: WealthStore;
  today: string; // yyyy-mm-dd, the date the store believes it is
  catchUpAuto?: () => Promise<unknown>;
};

// What each create call makes, so its id can be found and named.
const CREATES: Partial<Record<Step['call'], Kind>> = {
  createAccount: 'account',
  createAsset: 'asset',
  createValuation: 'valuation',
  createBucket: 'bucket',
  createGoal: 'goal',
  createRecurring: 'recurring',
  createTransaction: 'transaction',
  reverseTransaction: 'transaction',
  confirmOccurrence: 'transaction',
  completeGoal: 'transaction',
  reopenGoal: 'transaction',
};
const NAMED = new Set<Step['call']>([
  'createAccount',
  'createAsset',
  'createBucket',
  'createRecurring',
]);

// Filled into the first argument when a scenario leaves them out, so each step
// names only what it is about. They are the values the screens send.
const NO_SIDES = {
  fromAccountId: null,
  fromBucketId: null,
  toAccountId: null,
  toBucketId: null,
};
const DEFAULTS: Partial<Record<Step['call'], object>> = {
  createAccount: { type: 'SAVINGS', currentAmount: '0.00' },
  createBucket: { currentAmount: '0.00' },
  createGoal: { goalObjective: null },
  createTransaction: { ...NO_SIDES, category: 'OTHER', occurredAt: '@today' },
  createRecurring: {
    ...NO_SIDES,
    category: 'OTHER',
    endsOn: null,
    mode: 'CONFIRM',
  },
};

const DAY = 86_400_000;
const shift = (today: string, offset: string | undefined) =>
  new Date(Date.parse(`${today}T00:00:00Z`) + Number(offset ?? 0) * DAY);

// Dates and days of the week. References to ids are left for `ref`.
function resolveDates(value: unknown, today: string): unknown {
  if (typeof value === 'string') {
    const date = /^@today([+-]\d+)?$/.exec(value);
    if (date) return shift(today, date[1]).toISOString().slice(0, 10);
    const weekday = /^@weekday([+-]\d+)?$/.exec(value);
    if (weekday) return ((shift(today, weekday[1]).getUTCDay() + 6) % 7) + 1;
    return value;
  }
  if (Array.isArray(value)) return value.map((v) => resolveDates(v, today));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, resolveDates(v, today)]),
    );
  return value;
}

export async function runScenario(scenario: Scenario, target: Target) {
  const { store, today } = target;
  const ids = new Map<string, string>(); // reference → id

  const resolve = (value: unknown): unknown => {
    if (typeof value === 'string' && /^@(user|\w+:.+)$/.test(value)) {
      if (value.startsWith('@new:') && !ids.has(value))
        ids.set(value, uuidv7());
      const id = ids.get(value);
      if (id === undefined) throw new Error(`Unknown reference ${value}`);
      return id;
    }
    if (Array.isArray(value)) return value.map(resolve);
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, resolve(v)]),
      );
    return value;
  };
  const args = (step: Step) => {
    const [first, ...rest] = step.args ?? [];
    const defaults = DEFAULTS[step.call];
    const input = defaults ? { ...defaults, ...(first as object) } : first;
    const all = step.args?.length || defaults ? [input, ...rest] : [];
    return resolve(resolveDates(all, today)) as unknown[];
  };
  // What the store returned, with every id it knows written as its reference.
  // Versions are left out: the server counts them and local mode has none.
  const normalize = (value: unknown): unknown => {
    if (typeof value === 'string') {
      let text = value;
      for (const [ref, id] of ids) text = text.replaceAll(id, ref);
      return text;
    }
    if (Array.isArray(value)) return value.map(normalize);
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value)
          .filter(([k]) => k !== 'version')
          .map(([k, v]) => [k, normalize(v)]),
      );
    return value;
  };
  const expected = (value: unknown) => resolveDates(value, today);

  ids.set('@user', (await store.register()).id);

  for (const [index, step] of scenario.steps.entries()) {
    const where = `${scenario.name}, step ${index + 1} (${step.call})`;
    const input = args(step);
    const kind = step.status ? undefined : CREATES[step.call];
    const name =
      step.as ??
      (NAMED.has(step.call) ? (input[0] as { name: string }).name : undefined);
    const before = kind && name ? await existing(store, kind) : undefined;

    let result: unknown;
    let error: unknown;
    try {
      if (step.call === 'catchUpAuto') {
        if (!target.catchUpAuto)
          throw new Error('This target cannot record AUTO occurrences');
        await target.catchUpAuto();
      } else {
        const method = store[step.call] as (
          ...a: unknown[]
        ) => Promise<unknown>;
        result = await method(...input);
      }
    } catch (caught) {
      error = caught;
    }

    if (step.status) {
      expect(
        isApiError(error) ? error.status : error,
        `${where}: expected a ${step.status}`,
      ).toBe(step.status);
      continue;
    }
    if (error)
      throw new Error(
        `${where}: ${isApiError(error) ? `${error.status} ` : ''}${error instanceof Error ? error.message : JSON.stringify(error)}`,
      );
    if (kind && name && before) {
      const created = [...(await existing(store, kind))].filter(
        (id) => !before.has(id),
      );
      expect(created, `${where}: one new ${kind}`).toHaveLength(1);
      ids.set(`@${kind}:${name}`, created[0]);
    }
    if ('returns' in step)
      expect(normalize(result), where).toMatchObject(
        expected(step.returns) as object,
      );
  }

  if (scenario.dashboard !== undefined)
    expect(
      normalize(await store.dashboard()),
      `${scenario.name}: dashboard`,
    ).toEqual(expected(scenario.dashboard));
}

// The ids of every thing of a kind the store has now.
async function existing(store: WealthStore, kind: Kind): Promise<Set<string>> {
  if (kind === 'recurring')
    return new Set((await store.recurring()).map((item) => item.id));
  if (kind === 'asset')
    return new Set((await store.assets()).map((item) => item.id));
  if (kind === 'transaction') {
    const found = new Set<string>();
    for (let page = 0, pages = 1; page < pages; page++) {
      const result = await store.transactions(page);
      result.content.forEach((item) => found.add(item.transactionId));
      pages = result.totalPages;
    }
    return found;
  }
  const { accounts } = await store.dashboard();
  if (kind === 'valuation') {
    const lists = await Promise.all(
      accounts.map((account) => store.valuations(account.id)),
    );
    return new Set(lists.flat().map((item) => item.id));
  }
  const buckets = accounts.flatMap((account) => account.buckets);
  const list =
    kind === 'account'
      ? accounts
      : kind === 'bucket'
        ? buckets
        : buckets.flatMap((bucket) => bucket.goals);
  return new Set(list.map((item) => item.id));
}
