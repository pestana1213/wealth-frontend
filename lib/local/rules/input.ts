import { parseCents, type Cents } from '@/lib/local/money';
import { Refusal } from '@/lib/local/rules/model';
import {
  ACCOUNT_TYPES,
  ASSET_CLASSES,
  CATEGORIES,
  type AccountType,
  type AssetClass,
  type Category,
} from '@/lib/types';

/*
 * What wealth-service checks on a request before any rule runs (its bean
 * validation and JSON parsing), each answering 400. A parser takes what the
 * store was given, which may be anything, and returns the typed value or a
 * Refusal. Absent optional fields (undefined or null) are the caller's to
 * default.
 */

const invalid = (key: Refusal['key']) => new Refusal(400, key);

// Validates every field, as the server does, and gives the first refusal or
// the typed fields.
export function all<T extends Record<string, unknown>>(
  fields: T,
): { [K in keyof T]: Exclude<T[K], Refusal> } | Refusal {
  for (const value of Object.values(fields))
    if (value instanceof Refusal) return value;
  return fields as { [K in keyof T]: Exclude<T[K], Refusal> };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const uuid = (value: unknown): string | Refusal =>
  typeof value === 'string' && UUID.test(value) ? value : invalid('id');

export const optionalUuid = (value: unknown): string | null | Refusal =>
  value == null ? null : uuid(value);

// @Digits(integer = 17, fraction = 2), plus @Positive or @PositiveOrZero.
export function amount(
  value: unknown,
  sign: 'any' | 'notNegative' | 'positive',
): Cents | Refusal {
  const cents = parseCents(value);
  if (cents === null) return invalid('amount');
  if (sign === 'positive' && cents <= 0) return invalid('amountPositive');
  if (sign === 'notNegative' && cents < 0) return invalid('amountNotNegative');
  return cents;
}

export const optionalAmount = (
  value: unknown,
  sign: 'any' | 'notNegative' | 'positive',
): Cents | null | Refusal => (value == null ? null : amount(value, sign));

const MAX_TEXT = 255;

// @NotBlank @Size(max = 255), stored without the spaces around it.
export function name(value: unknown): string | Refusal {
  if (typeof value !== 'string' || !value.trim()) return invalid('name');
  if (value.length > MAX_TEXT) return invalid('tooLong');
  return value.trim();
}

export const optionalName = (value: unknown): string | null | Refusal =>
  value == null ? null : name(value);

// @Size(max = 255), kept as written.
export function note(
  value: string | null | undefined,
): string | null | Refusal {
  if (value == null) return null;
  return value.length > MAX_TEXT ? invalid('tooLong') : value;
}

// A calendar date, yyyy-mm-dd.
export function date(value: unknown): string | Refusal {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return invalid('date');
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().startsWith(value)
    ? value
    : invalid('date');
}

export const optionalDate = (value: unknown): string | null | Refusal =>
  value == null ? null : date(value);

// @PastOrPresent, against the store's today.
export function pastOrPresent(value: unknown, today: string): string | Refusal {
  const day = date(value);
  if (day instanceof Refusal) return day;
  return day > today ? invalid('futureDate') : day;
}

// The version an edit is based on: a whole number, or null to skip the check.
export const optionalVersion = (value: unknown): number | null | Refusal =>
  value == null
    ? null
    : Number.isSafeInteger(value)
      ? (value as number)
      : invalid('version');

export const category = (value: unknown): Category | Refusal =>
  CATEGORIES.find((known) => known === value) ?? invalid('category');

export const accountType = (value: unknown): AccountType | Refusal =>
  ACCOUNT_TYPES.find((known) => known === value) ?? invalid('accountType');

export const assetClass = (value: unknown): AssetClass | Refusal =>
  ASSET_CLASSES.find((known) => known === value) ?? invalid('assetClass');
