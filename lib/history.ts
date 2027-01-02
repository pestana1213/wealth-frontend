import { locale, t } from '@/lib/i18n';
import { categoryLabel, type Transaction } from '@/lib/types';

/**
 * occurredAt is a plain date, so it is parsed as a local calendar day. Going
 * through `new Date('2026-10-02')` would read it as UTC and shift it a day west
 * of Greenwich.
 */
export function parseDay(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  if (!match) return null;
  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );
  return Number.isNaN(date.getTime()) ? null : date;
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

// Days from `iso` to `now`, both as calendar days.
function daysAgo(date: Date, now: Date): number {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  return Math.round((start.getTime() - date.getTime()) / 86400000);
}

export function dayLabel(iso: string, now = new Date()): string {
  const date = parseDay(iso);
  if (!date) return iso;
  const days = daysAgo(date, now);
  if (days === 0) return t().history.today;
  if (days === 1) return t().history.yesterday;
  if (days > 1 && days < 7)
    return capital(date.toLocaleDateString(locale(), { weekday: 'long' }));
  return date.toLocaleDateString(locale(), {
    day: 'numeric',
    month: 'long',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

// A day's header: the label the list has always used, and what it leaves
// out. A recent day ("Today", "Tuesday") gets its date; an older one, already
// a date, gets its weekday.
export function dayHeading(
  iso: string,
  now = new Date(),
): { title: string; detail: string } {
  const title = dayLabel(iso, now);
  const date = parseDay(iso);
  if (!date) return { title, detail: '' };
  const days = daysAgo(date, now);
  const detail =
    days >= 0 && days < 7
      ? date.toLocaleDateString(locale(), {
          weekday: days > 1 ? undefined : 'long',
          day: 'numeric',
          month: 'long',
        })
      : date.toLocaleDateString(locale(), { weekday: 'long' });
  return { title, detail: capital(detail) };
}

export type Totals = {
  income: number;
  expense: number;
  transfer: number;
  count: number;
};

// Transfers move money that already exists, so they add to neither income
// nor expenses; they are summed on their own.
export function totals(items: Transaction[]): Totals {
  return items.reduce<Totals>(
    (acc, item) => {
      const amount = Number(item.transactionAmount) || 0;
      if (item.type === 'INCOME') acc.income += amount;
      else if (item.type === 'EXPENSE') acc.expense += amount;
      else acc.transfer += amount;
      acc.count += 1;
      return acc;
    },
    { income: 0, expense: 0, transfer: 0, count: 0 },
  );
}

// What a day changed: income minus expenses. Transfers and allocations only
// move money around, so they leave it as it is.
export function dayNet(items: Transaction[]): number {
  const sum = totals(items);
  return sum.income - sum.expense;
}

// The first day of `now`'s month, as occurredAt writes it.
const monthStart = (now: Date) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;

// The totals of the movements in `now`'s calendar month.
export function monthTotals(items: Transaction[], now = new Date()): Totals {
  const start = monthStart(now);
  const month = start.slice(0, 7);
  return totals(items.filter((item) => item.occurredAt.startsWith(month)));
}

// Whether the history loaded so far holds the whole month: either a movement
// from before it is loaded (pages come newest first), or there is no more.
export function monthComplete(
  loaded: Transaction[],
  now: Date,
  more: boolean,
): boolean {
  if (!more) return true;
  const start = monthStart(now);
  return loaded.some((item) => item.occurredAt < start);
}

export function search(items: Transaction[], query: string, type: string) {
  const needle = query.trim().toLowerCase();
  return items.filter((item) => {
    if (type && item.type !== type) return false;
    if (!needle) return true;
    return [
      item.description ?? '',
      categoryLabel(item.category),
      item.source?.name ?? '',
      item.destination?.name ?? '',
    ]
      .join(' ')
      .toLowerCase()
      .includes(needle);
  });
}

export type DayGroup = { day: string; label: string; items: Transaction[] };

// Stable sort, so same-day movements keep the order the API gave them.
export function groupByDay(items: Transaction[]): DayGroup[] {
  const groups: DayGroup[] = [];
  const sorted = [...items].sort((a, b) =>
    b.occurredAt.localeCompare(a.occurredAt),
  );
  for (const item of sorted) {
    const last = groups.at(-1);
    if (last && last.day === item.occurredAt) last.items.push(item);
    else
      groups.push({
        day: item.occurredAt,
        label: dayLabel(item.occurredAt),
        items: [item],
      });
  }
  return groups;
}

// Which device recorded a movement, as the history says it: this one or
// another. Empty when that is not known (recorded before devices were
// tracked, or by the server's AUTO job) and in local mode, where `device`
// is null and every movement is this device's.
export function recordedOn(item: Transaction, device: string | null): string {
  if (device === null || item.deviceId == null) return '';
  return item.deviceId === device
    ? t().history.thisDevice
    : t().history.anotherDevice;
}

// The device a movement came from, said only when it is not this one: on
// this device's own movements it would be on every row. The movement's
// sheet still says it either way (recordedOn).
export function recordedElsewhere(
  item: Transaction,
  device: string | null,
): string {
  const said = recordedOn(item, device);
  return said === t().history.anotherDevice ? said : '';
}

// Ids of movements that a later reversal already undid.
export const reversedIds = (items: Transaction[]) =>
  new Set(
    items
      .map((item) => item.reversalOf)
      .filter((id): id is string => Boolean(id)),
  );
