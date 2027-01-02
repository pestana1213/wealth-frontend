import { minus, plus, sum, toEuros, ZERO, type Cents } from '@/lib/local/money';
import type {
  Places,
  TransactionRow,
  ValuationRow,
} from '@/lib/local/rules/model';
import type { YearFlow } from '@/lib/store/types';
import type { Category } from '@/lib/types';

/*
 * A year's recap, from the movements and valuations dated in it. Every
 * movement adds to income, expenses and the accounts alike, so to the cent
 *
 *   income = expenses + invested + saved
 *
 * The market gain is no part of it, since no money moved.
 */

export type FlowRows = {
  accounts: Places['accounts'];
  // At least those dated in the year and the originals of its reversals.
  movements: readonly TransactionRow[];
  // At least those dated up to the year's end.
  valuations: readonly ValuationRow[];
  // Every day with a movement or a valuation, whatever the year.
  days: readonly string[];
};

// The years with a movement or a valuation, latest first.
export const years = ({ days }: Pick<FlowRows, 'days'>): number[] =>
  [...new Set(days.map((day) => Number(day.slice(0, 4))))].sort(
    (a, b) => b - a,
  );

const add = <K>(totals: Map<K, Cents>, key: K, amount: Cents) =>
  totals.set(key, plus(totals.get(key) ?? ZERO, amount));

// Ties by key. What nets to zero is left out.
const largestFirst = <K extends string>(totals: ReadonlyMap<K, Cents>) =>
  [...totals]
    .filter(([, amount]) => amount !== ZERO)
    .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1));

const byCategory = (totals: ReadonlyMap<Category, Cents>) =>
  largestFirst(totals).map(([category, amount]) => ({
    category,
    amount: toEuros(amount),
  }));

// Null when nothing is dated in the year, through `today`.
export function yearFlow(
  year: number,
  today: string,
  rows: FlowRows,
): YearFlow | null {
  const start = `${year}-01-01`;
  const end = `${year}-12-31`;
  const until = today < end ? today : end;
  const inPeriod = (day: string) => day >= start && day <= until;
  if (!rows.days.some(inPeriod)) return null;
  const first = rows.days.reduce((a, b) => (b < a ? b : a));

  const categories = new Map(rows.movements.map((m) => [m.id, m.category]));
  const income = new Map<Category, Cents>();
  const expenses = new Map<Category, Cents>();
  const gained = new Map<string, Cents>();
  for (const movement of rows.movements) {
    if (!inPeriod(movement.occurredAt)) continue;
    const { from, to, amount, type, category, reversalOf } = movement;
    const negative = minus(ZERO, amount);
    if (to) add(gained, to.accountId, amount);
    if (from) add(gained, from.accountId, negative);
    if (type === 'TRANSFER') continue;
    const [own, opposite] =
      type === 'INCOME' ? [income, expenses] : [expenses, income];
    if (reversalOf === null) add(own, category, amount);
    // A reversal has the opposite type of what it undoes.
    else add(opposite, categories.get(reversalOf) ?? category, negative);
  }
  const invests = (id: string) => rows.accounts.get(id)?.type === 'INVESTMENT';

  return {
    year,
    from: first > start ? first : start,
    to: until,
    income: byCategory(income),
    expenses: byCategory(expenses),
    invested: largestFirst(gained)
      .filter(([id]) => invests(id))
      .map(([accountId, amount]) => ({ accountId, amount: toEuros(amount) })),
    saved: toEuros(
      sum([...gained].filter(([id]) => !invests(id)).map(([, a]) => a)),
    ),
    ...market(rows.valuations, start, until),
  };
}

// An account's gap is its latest valuation less the money put in by then.
function market(
  valuations: readonly ValuationRow[],
  start: string,
  until: string,
): Pick<YearFlow, 'marketGain' | 'firstValuedHere'> {
  const before = new Map<string, Cents>();
  const now = new Map<string, Cents>();
  const oldestFirst = valuations
    .filter((row) => row.valuedAt <= until)
    .sort((a, b) =>
      a.valuedAt === b.valuedAt
        ? a.accountId < b.accountId
          ? -1
          : 1
        : a.valuedAt < b.valuedAt
          ? -1
          : 1,
    );
  for (const { accountId, value, invested, valuedAt } of oldestFirst) {
    const gap = minus(value, invested);
    if (valuedAt < start) before.set(accountId, gap);
    now.set(accountId, gap);
  }
  return {
    marketGain: toEuros(minus(sum(now.values()), sum(before.values()))),
    firstValuedHere: [...now.keys()].filter((id) => !before.has(id)),
  };
}
