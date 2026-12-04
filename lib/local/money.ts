// Money on the device: whole cents, so sums are exact. A Cents is made only
// by parseCents (from what the store receives) or by arithmetic here, and
// leaves as euros through toEuros.
export type Cents = number & { readonly cents: unique symbol };

export const ZERO = 0 as Cents;

// Amounts arrive as decimal strings ("12", "12.5", "-3.40"). wealth-service
// takes at most two decimals and 17 digits before the point; here the cents
// must also be an exact JavaScript integer, which still allows ninety
// trillion euros.
export function parseCents(text: unknown): Cents | null {
  if (typeof text !== 'string') return null;
  const match = /^([+-]?)(\d*)(?:\.(\d{0,2}))?$/.exec(text);
  if (!match || !(match[2] + (match[3] ?? ''))) return null;
  const [, sign, whole, fraction = ''] = match;
  const cents =
    Number(whole || '0') * 100 + Number(fraction.padEnd(2, '0') || '0');
  if (!Number.isSafeInteger(cents)) return null;
  return (sign === '-' && cents ? -cents : cents) as Cents;
}

export const plus = (a: Cents, b: Cents) => (a + b) as Cents;
export const minus = (a: Cents, b: Cents) => (a - b) as Cents;
export const sum = (values: Iterable<Cents>) => {
  let total = ZERO;
  for (const value of values) total = plus(total, value);
  return total;
};

// What the API answers with: euros as a number, as JSON gives wealth-service's
// decimals.
export const toEuros = (cents: Cents) => cents / 100;
