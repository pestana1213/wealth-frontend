import { locale } from '@/lib/i18n';

const FORMATS = {
  currency: { style: 'currency', currency: 'EUR' },
  compact: {
    style: 'currency',
    currency: 'EUR',
    notation: 'compact',
    maximumFractionDigits: 1,
  },
} satisfies Record<string, Intl.NumberFormatOptions>;

// One formatter per locale and kind, built on first use: the language can
// change while the app runs.
const formatters = new Map<string, Intl.NumberFormat>();
function formatter(kind: keyof typeof FORMATS) {
  const key = `${locale()} ${kind}`;
  let found = formatters.get(key);
  if (!found) {
    found = new Intl.NumberFormat(locale(), FORMATS[kind]);
    formatters.set(key, found);
  }
  return found;
}

export const money = (value: number | string) =>
  formatter('currency').format(Number(value) || 0);
export const compact = (value: number) => formatter('compact').format(value);
export const signed = (value: number) =>
  `${value < 0 ? '−' : '+'} ${money(Math.abs(value))}`;
export const percent = (part: number, whole: number) =>
  whole > 0 ? (Number(part) / Number(whole)) * 100 : 0;

// Splits a formatted amount so the cents can be drawn smaller. The symbol
// stays with the whole part where the locale puts it first (€1,234.56).
export function moneyParts(value: number) {
  const parts = formatter('currency').formatToParts(Number(value) || 0);
  const join = (list: Intl.NumberFormatPart[]) =>
    list.map((part) => part.value).join('');
  const decimal = parts.findIndex((part) => part.type === 'decimal');
  if (decimal < 0) return { whole: join(parts), cents: '', symbol: '' };
  return {
    whole: join(parts.slice(0, decimal)),
    cents: join(parts.slice(decimal, decimal + 2)),
    symbol: join(parts.slice(decimal + 2)),
  };
}

// API dates are plain yyyy-mm-dd; noon avoids timezone day shifts.
export const dateOf = (value: string) => new Date(`${value}T12:00:00`);
export const day = (value: string) =>
  dateOf(value).toLocaleDateString(locale(), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
export const monthYear = (value: string) =>
  dateOf(value).toLocaleDateString(locale(), {
    month: 'short',
    year: 'numeric',
  });
// An instant (ISO 8601) as a day and time of day.
export const moment = (value: string) =>
  new Date(value).toLocaleString(locale(), {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
export const today = () => new Date().toLocaleDateString('en-CA');
export const yesterday = () => {
  const date = new Date();
  date.setDate(date.getDate() - 1);
  return date.toLocaleDateString('en-CA');
};

// The language's decimal mark; the other mark groups thousands.
const decimalMark = () =>
  formatter('currency')
    .formatToParts(0.5)
    .find((part) => part.type === 'decimal')?.value ?? '.';

// Reads what a person types and returns the decimal string the API wants.
// The language's own decimal mark wins; the other mark is a decimal too when
// it is the only one and ends the number with one or two digits, so "12,50"
// reads as 12.50 in English and "12.5" as 12.50 in Portuguese, while "1,234"
// and "1.234" stay thousands.
export function parseAmount(raw: string): string {
  const clean = raw.replace(/\s|€/g, '');
  const decimal = decimalMark();
  const group = decimal === ',' ? '.' : ',';
  const lone = new RegExp(`^\\d*\\${group}\\d{1,2}$`).test(clean);
  const normal = lone
    ? clean.replace(group, '.')
    : clean.split(group).join('').replace(decimal, '.');
  const value = Number(normal);
  return Number.isFinite(value) && value > 0 ? value.toFixed(2) : '';
}

// An amount as the person would type it, to start an input with.
export const amountForInput = (value: number | string) =>
  Number(value).toFixed(2).replace('.', decimalMark());

export const initial = (name?: string) =>
  (name || '?').trim().slice(0, 1).toUpperCase();
