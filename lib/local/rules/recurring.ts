import type { RecurringFrequency } from '@/lib/types';

/*
 * Recurring movements, ported from wealth-service's Recurring entity and its
 * actions. A schedule repeats weekly on a day of the week (1 = Monday …
 * 7 = Sunday), or monthly or yearly on a day of the month, clamped to the
 * month's last day; yearly takes its month from startsOn. nextOn is the first
 * occurrence not yet handled, and null once the schedule is past endsOn.
 * Dates are yyyy-mm-dd.
 */

export type Schedule = {
  frequency: RecurringFrequency;
  day: number;
  startsOn: string;
  endsOn: string | null;
};

const DAY = 86_400_000;
const time = (date: string) => Date.parse(`${date}T00:00:00Z`);
const addDays = (date: string, days: number) =>
  new Date(time(date) + days * DAY).toISOString().slice(0, 10);
const weekday = (date: string) =>
  ((new Date(time(date)).getUTCDay() + 6) % 7) + 1;
const yearOf = (date: string) => Number(date.slice(0, 4));
const monthOf = (date: string) => Number(date.slice(5, 7));

const LENGTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const leap = (year: number) =>
  year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
const pad = (n: number, width: number) => String(n).padStart(width, '0');

// `day` in the given month (13 is January of the next year), or the month's
// last day when it is shorter.
function dayIn(year: number, month: number, day: number): string {
  if (month > 12) return dayIn(year + 1, month - 12, day);
  const length = month === 2 && leap(year) ? 29 : LENGTHS[month - 1];
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(Math.min(day, length), 2)}`;
}

// The first occurrence on or after `from`, endsOn aside.
const ON_OR_AFTER: Record<
  RecurringFrequency,
  (from: string, schedule: Schedule) => string
> = {
  WEEKLY: (from, { day }) => addDays(from, (day - weekday(from) + 7) % 7),
  MONTHLY: (from, { day }) => {
    const inMonth = dayIn(yearOf(from), monthOf(from), day);
    return inMonth < from
      ? dayIn(yearOf(from), monthOf(from) + 1, day)
      : inMonth;
  },
  YEARLY: (from, { day, startsOn }) => {
    const inYear = dayIn(yearOf(from), monthOf(startsOn), day);
    return inYear < from
      ? dayIn(yearOf(from) + 1, monthOf(startsOn), day)
      : inYear;
  },
};

// The first occurrence on or after `date`, or null when it falls after endsOn.
export function occurrenceOnOrAfter(
  schedule: Schedule,
  date: string,
): string | null {
  const from = date < schedule.startsOn ? schedule.startsOn : date;
  const occurrence = ON_OR_AFTER[schedule.frequency](from, schedule);
  return schedule.endsOn !== null && occurrence > schedule.endsOn
    ? null
    : occurrence;
}

// The occurrence after the one on `date`, or null when the schedule ends.
export const occurrenceAfter = (schedule: Schedule, date: string) =>
  occurrenceOnOrAfter(schedule, addDays(date, 1));

// The occurrences from nextOn through `until`, oldest first.
export function occurrencesThrough(
  recurring: Schedule & { nextOn: string | null },
  until: string,
): string[] {
  const found: string[] = [];
  for (
    let on = recurring.nextOn;
    on !== null && on <= until;
    on = occurrenceAfter(recurring, on)
  )
    found.push(on);
  return found;
}
