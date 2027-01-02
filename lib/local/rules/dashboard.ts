import { minus, plus, sum, toEuros, ZERO, type Cents } from '@/lib/local/money';
import type {
  AccountRow,
  BucketRow,
  GoalRow,
  Places,
  ValuationRow,
} from '@/lib/local/rules/model';
import type { Account, Dashboard } from '@/lib/types';

/*
 * GET /dashboard, as wealth-service's GetDashboardAction builds it. Only
 * active buckets count, and only goals still open. Per account, allocated is the sum of its buckets and
 * available what is left of the balance. An account's market value is its
 * latest valuation plus what moved in or out since, or its balance when it
 * has none; the gain sums value - invested over the valued accounts.
 */

// The service sorts names in PostgreSQL's en_US.utf8 collation: accents and
// case are second to the letters ("ações" < "Banco" < "Zeta"). Equal names
// fall back to the id, which the service leaves unspecified for accounts.
const collator = new Intl.Collator('en-US');
const byId = (a: { id: string }, b: { id: string }) =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
export const byName = <T extends { id: string; name: string }>(a: T, b: T) =>
  collator.compare(a.name, b.name) || byId(a, b);
// Nearest objective first, undated last; the service leaves ties unordered.
const byObjective = (a: GoalRow, b: GoalRow) =>
  a.objective === b.objective
    ? byId(a, b)
    : a.objective === null
      ? 1
      : b.objective === null || a.objective < b.objective
        ? -1
        : 1;

const groupBy = <T, K>(items: Iterable<T>, key: (item: T) => K) => {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return groups;
};

type View = {
  account: AccountRow;
  buckets: BucketRow[];
  allocated: Cents;
  valuation: ValuationRow | undefined;
};

// `valuations` may hold several per account; the latest date counts.
export function dashboard(
  userId: string,
  places: Places,
  goals: GoalRow[],
  valuations: ValuationRow[],
): Dashboard {
  const active = [...places.buckets.values()].filter((b) => !b.archived);
  const bucketsOf = groupBy(active.sort(byName), (b) => b.accountId);
  const goalsOf = groupBy(
    goals.filter((goal) => goal.completedOn === null).sort(byObjective),
    (g) => g.bucketId,
  );
  const latest = new Map<string, ValuationRow>();
  for (const valuation of valuations) {
    const known = latest.get(valuation.accountId);
    if (!known || valuation.valuedAt > known.valuedAt)
      latest.set(valuation.accountId, valuation);
  }

  const views: View[] = [...places.accounts.values()]
    .sort(byName)
    .map((account) => {
      const buckets = bucketsOf.get(account.id) ?? [];
      return {
        account,
        buckets,
        allocated: sum(buckets.map((b) => b.balance)),
        valuation: latest.get(account.id),
      };
    });

  const market = ({ account, valuation }: View) =>
    valuation
      ? plus(valuation.value, minus(account.balance, valuation.invested))
      : account.balance;
  const gain = ({ valuation }: View) =>
    valuation ? minus(valuation.value, valuation.invested) : ZERO;

  const total = sum(views.map((view) => view.account.balance));
  const allocated = sum(views.map((view) => view.allocated));
  return {
    userId,
    totalAmount: toEuros(total),
    allocatedAmount: toEuros(allocated),
    availableAmount: toEuros(minus(total, allocated)),
    marketAmount: toEuros(sum(views.map(market))),
    marketGain: toEuros(sum(views.map(gain))),
    accounts: views.map(
      ({ account, buckets, allocated, valuation }): Account => ({
        id: account.id,
        name: account.name,
        type: account.type,
        currentAmount: toEuros(account.balance),
        allocatedAmount: toEuros(allocated),
        availableAmount: toEuros(minus(account.balance, allocated)),
        marketValue: valuation ? toEuros(valuation.value) : null,
        investedMoney: valuation ? toEuros(valuation.invested) : null,
        buckets: buckets.map((bucket) => ({
          id: bucket.id,
          name: bucket.name,
          currentAmount: toEuros(bucket.balance),
          goals: (goalsOf.get(bucket.id) ?? []).map((goal) => ({
            id: goal.id,
            goalAmount: toEuros(goal.amount),
            goalObjective: goal.objective,
          })),
        })),
      }),
    ),
  };
}
