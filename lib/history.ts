import { locale, t } from '@/lib/i18n';
import type { Transaction } from '@/lib/types';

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

export function dayLabel(iso: string): string {
  const date = parseDay(iso);
  if (!date) return iso;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const days = Math.round((now.getTime() - date.getTime()) / 86400000);
  if (days === 0) return t().history.today;
  if (days === 1) return t().history.yesterday;
  if (days > 1 && days < 7) {
    const weekday = date.toLocaleDateString(locale(), { weekday: 'long' });
    return weekday.charAt(0).toUpperCase() + weekday.slice(1);
  }
  return date.toLocaleDateString(locale(), {
    day: 'numeric',
    month: 'long',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

export type Totals = { income: number; expense: number; count: number };

// Transfers move money that already exists, so they add to neither side.
export function totals(items: Transaction[]): Totals {
  return items.reduce<Totals>(
    (acc, item) => {
      const amount = Number(item.transactionAmount) || 0;
      if (item.type === 'INCOME') acc.income += amount;
      else if (item.type === 'EXPENSE') acc.expense += amount;
      acc.count += 1;
      return acc;
    },
    { income: 0, expense: 0, count: 0 },
  );
}

export function search(items: Transaction[], query: string, type: string) {
  const needle = query.trim().toLowerCase();
  return items.filter((item) => {
    if (type && item.type !== type) return false;
    if (!needle) return true;
    return [
      item.description ?? '',
      item.category,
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

// Ids of movements that a later reversal already undid.
export const reversedIds = (items: Transaction[]) =>
  new Set(
    items
      .map((item) => item.reversalOf)
      .filter((id): id is string => Boolean(id)),
  );
