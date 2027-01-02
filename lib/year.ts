import { locale } from '@/lib/i18n';
import type { YearFlow } from '@/lib/store/types';

// The year Home offers: last year through January, when it is prominent, and
// otherwise this one, or the latest with data. `years` is latest first.
export function featuredYear(
  years: readonly number[],
  today: string,
  // The last year whose card was opened or closed: it stays as a row.
  seen = 0,
): { year: number; prominent: boolean } | null {
  const now = Number(today.slice(0, 4));
  if (today.slice(5, 7) === '01' && years.includes(now - 1))
    return { year: now - 1, prominent: seen < now - 1 };
  const year = years.includes(now) ? now : years[0];
  return year === undefined ? null : { year, prominent: false };
}

const add = (rows: { amount: number }[]) =>
  Math.round(rows.reduce((sum, row) => sum + row.amount, 0) * 100) / 100;

// The part of the income not spent, in percent. Null without income.
export function savingsRate(flow: YearFlow): number | null {
  const income = add(flow.income);
  return income > 0 ? ((income - add(flow.expenses)) / income) * 100 : null;
}

// What percentages are of: the income, or the total when there is none.
export function percentBase(flow: YearFlow, total: number) {
  const income = add(flow.income);
  return income > 0
    ? { amount: income, ofIncome: true }
    : { amount: total, ofIncome: false };
}

export const startsLate = (flow: YearFlow) =>
  flow.from !== `${flow.year}-01-01`;

const tenths = (value: number) =>
  value.toLocaleString(locale(), { maximumFractionDigits: 1 });

// To a tenth of a percent, never '0%' for something that is there.
export function percentText(value: number): string {
  const size = Math.abs(value);
  const text =
    size > 0 && size < 0.05 ? `< ${tenths(0.1)}%` : `${tenths(size)}%`;
  return value <= -0.05 ? `−${text}` : text;
}
