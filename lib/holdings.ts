import { amountForInput, parseAmount } from '@/lib/format';
import { purposeColor } from '@/lib/palette';
import type {
  Account,
  Asset,
  Line,
  Valuation,
  ValuationUpdate,
} from '@/lib/types';

/*
 * What investment accounts are invested in, over the valuations and assets on
 * the device. Sums are made in whole cents, so a list adds up to its total.
 */

const cents = (value: number | string) => Math.round(Number(value) * 100);
const euros = (value: number) => value / 100;

export const latestOf = (valuations: readonly Valuation[] = []) =>
  valuations.reduce<Valuation | undefined>(
    (latest, item) =>
      !latest || item.valuedAt > latest.valuedAt ? item : latest,
    undefined,
  );

// An asset's value, in euros.
export type Holding = { assetId: string; value: number };

// The larger first; ties by asset, so the order never depends on the input.
const largestFirst = (a: Holding, b: Holding) =>
  b.value - a.value || (a.assetId < b.assetId ? -1 : 1);

// What a value's lines leave of it.
export const restOf = (value: number, lines: readonly Holding[]) =>
  euros(
    cents(value) - lines.reduce((total, line) => total + cents(line.value), 0),
  );

export type Portfolio = {
  value: number;
  gain: number;
  // What had been put in: the value less the gain.
  invested: number;
  cash: number;
  // Largest first, an asset held in several accounts added up. With `rest`,
  // what is not broken down, they make the value.
  holdings: Holding[];
  rest: number;
  // The days the accounts' values are from, oldest and newest.
  from: string;
  to: string;
};

// The accounts together, each at its latest valuation. Null when none has one.
// An account that stopped being an investment one still counts at its last
// value, as it does in the dashboard's market gain.
export function portfolioOf(
  accounts: readonly Account[],
  valuations: Readonly<Record<string, Valuation[]>>,
  assets: readonly Asset[],
): Portfolio | null {
  const latest = accounts.flatMap((account) => {
    const valuation = latestOf(valuations[account.id]);
    return valuation ? [{ account, valuation }] : [];
  });
  if (!latest.length) return null;
  const held = new Map<string, number>();
  let value = 0;
  let invested = 0;
  for (const { account, valuation } of latest) {
    value += cents(valuation.value);
    invested += cents(valuation.invested ?? account.currentAmount);
    for (const line of valuation.lines)
      held.set(line.assetId, (held.get(line.assetId) ?? 0) + cents(line.value));
  }
  const holdings = [...held]
    .map(([assetId, amount]) => ({ assetId, value: euros(amount) }))
    .sort(largestFirst);
  const classOf = new Map(assets.map((item) => [item.id, item.assetClass]));
  const cash = holdings
    .filter((item) => classOf.get(item.assetId) === 'CASH')
    .reduce((total, item) => total + cents(item.value), 0);
  const days = latest.map(({ valuation }) => valuation.valuedAt).sort();
  return {
    value: euros(value),
    gain: euros(value - invested),
    invested: euros(invested),
    cash: euros(cash),
    holdings,
    rest: restOf(euros(value), holdings),
    from: days[0],
    to: days[days.length - 1],
  };
}

// Investment accounts with no value, which the portfolio leaves out.
export const unvalued = (
  accounts: readonly Account[],
  valuations: Readonly<Record<string, Valuation[]>>,
) =>
  accounts.filter(
    (item) => item.type === 'INVESTMENT' && !valuations[item.id]?.length,
  );

// An asset has one colour on every screen: its place in the portfolio. That
// keeps neighbours in the chart on hues that read apart. One held nowhere now
// comes after those that are.
export function assetColors(
  portfolio: Portfolio | null,
  assets: readonly Asset[],
): (assetId: string) => string {
  const order = portfolio?.holdings.map((item) => item.assetId) ?? [];
  const placed = new Set(order);
  for (const { id } of [...assets].sort((a, b) => (a.id < b.id ? -1 : 1)))
    if (!placed.has(id)) order.push(id);
  const index = new Map(order.map((id, place) => [id, place]));
  return (assetId) => purposeColor(index.get(assetId) ?? order.length);
}

/*
 * The form that says what a value is made of. Each part is an asset and its
 * value as typed. Until the person types the value itself, it follows the sum
 * of the parts, plus what was not broken down in the value they started from.
 */
export type Part = { assetId: string; raw: string };
export type Draft = {
  parts: Part[];
  value: string;
  // The value was typed, or is a recorded one: the parts no longer move it.
  typed: boolean;
  // Cents not broken down that the value keeps while it follows the parts.
  rest: number;
};

// What was typed, in cents: zero is an amount too. Null for nothing readable.
export function typedCents(raw: string): number | null {
  const parsed = parseAmount(raw);
  if (parsed) return cents(parsed);
  return /^0([.,]0{0,2})?$/.test(raw.trim()) ? 0 : null;
}

export const partsSum = (parts: readonly Part[]) =>
  parts.reduce((total, part) => total + (typedCents(part.raw) ?? 0), 0);

const shown = (amount: number) => (amount ? amountForInput(euros(amount)) : '');

const partsFrom = (lines: readonly Holding[]): Part[] =>
  lines.map(({ assetId, value }) => ({ assetId, raw: amountForInput(value) }));

const followed = (draft: Draft): Draft =>
  draft.typed || !draft.parts.length
    ? draft
    : { ...draft, value: shown(partsSum(draft.parts) + draft.rest) };

// A new value starts from the assets of the last one.
export function newDraft(last: Valuation | undefined): Draft {
  const lines = last?.lines ?? [];
  return followed({
    parts: partsFrom(lines),
    value: '',
    typed: false,
    rest: last && lines.length ? cents(restOf(last.value, lines)) : 0,
  });
}

// A recorded value, to correct.
export const draftOf = (
  value: number | string,
  lines: readonly (Holding | Line)[],
): Draft => ({
  parts: partsFrom(
    lines.map((line) => ({ ...line, value: Number(line.value) })),
  ),
  value: cents(value) ? amountForInput(value) : '0',
  typed: true,
  rest: 0,
});

// Emptied while there are parts, the value follows them again once one of
// them changes.
export const withValue = (draft: Draft, value: string): Draft => ({
  ...draft,
  value,
  typed: value.trim() !== '',
  rest: 0,
});
export const withPart = (draft: Draft, assetId: string, raw: string): Draft =>
  followed({
    ...draft,
    parts: draft.parts.some((part) => part.assetId === assetId)
      ? draft.parts.map((part) =>
          part.assetId === assetId ? { assetId, raw } : part,
        )
      : [...draft.parts, { assetId, raw }],
  });
// With the last part gone, the value stays as it was.
export function withoutPart(draft: Draft, assetId: string): Draft {
  const parts = draft.parts.filter((part) => part.assetId !== assetId);
  return parts.length
    ? followed({ ...draft, parts })
    : { ...draft, parts, typed: draft.value.trim() !== '', rest: 0 };
}
// The sum of the parts as the value, when they are more than it.
export const withSum = (draft: Draft): Draft =>
  followed({ ...draft, typed: false, rest: 0 });

// The draft's figures in cents, and whether it can be recorded.
export function checkDraft(draft: Draft) {
  const value = typedCents(draft.value);
  const sum = partsSum(draft.parts);
  const over = Math.max(0, sum - (value ?? sum));
  return {
    value,
    sum,
    over,
    rest: value === null ? 0 : Math.max(0, value - sum),
    ready: value !== null && !over,
  };
}

const text = (amount: number) => euros(amount).toFixed(2);

// What the draft records: an asset left empty or at zero is left out.
export const linesOf = (draft: Draft): Line[] =>
  draft.parts.flatMap(({ assetId, raw }) => {
    const amount = typedCents(raw);
    return amount ? [{ assetId, value: text(amount) }] : [];
  });
export const valueOf = (draft: Draft) => text(typedCents(draft.value) ?? 0);

// What correcting a valuation changes: the fields to send, and each asset
// whose value is another one. Null stands for an asset that is not there.
export function correction(valuation: Valuation, draft: Draft) {
  const after = new Map(
    linesOf(draft).map((line) => [line.assetId, Number(line.value)]),
  );
  const before = new Map(
    valuation.lines.map((line) => [line.assetId, Number(line.value)]),
  );
  const changes = [...new Set([...before.keys(), ...after.keys()])]
    .map((assetId) => ({
      assetId,
      before: before.get(assetId) ?? null,
      after: after.get(assetId) ?? null,
    }))
    .filter((item) => item.before !== item.after);
  const body: ValuationUpdate = {};
  if (cents(valueOf(draft)) !== cents(valuation.value))
    body.value = valueOf(draft);
  if (changes.length) body.lines = linesOf(draft);
  return { body, changes };
}
