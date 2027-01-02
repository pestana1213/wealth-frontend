import { linesText, ordered } from '@/lib/local/lines';
import { minus, plus, sum, toEuros, ZERO, type Cents } from '@/lib/local/money';
import {
  all,
  amount,
  optionalAmount,
  optionalDate,
  optionalVersion,
  pastOrPresent,
  uuid,
} from '@/lib/local/rules/input';
import {
  Refusal,
  stale,
  type LineRow,
  type Places,
  type TransactionRow,
  type ValuationRow,
  type Version,
} from '@/lib/local/rules/model';
import type { Valuation, ValuationInput, ValuationUpdate } from '@/lib/types';

/*
 * What an investment account is worth on a date, one value per date
 * (wealth-service's valuation actions). Beside it is kept what had been put
 * in by then, the account's balance at the end of that date, and what the
 * value is made of: a part of it per asset.
 */

// The lines as sent: ids and amounts, before any rule.
function sentLines(given: unknown): LineRow[] | Refusal {
  if (!Array.isArray(given)) return new Refusal(400, 'lines');
  const lines: LineRow[] = [];
  for (const item of given as unknown[]) {
    const { assetId, value } = (item ?? {}) as Record<string, unknown>;
    const line = all({ assetId: uuid(assetId), value: amount(value, 'any') });
    if (line instanceof Refusal) return line;
    lines.push(line);
  }
  return lines;
}

const allPositive = (lines: readonly LineRow[]) =>
  lines.every((line) => line.value > 0);
const allOwned = (lines: readonly LineRow[], assets: ReadonlySet<string>) =>
  lines.every((line) => assets.has(line.assetId));

// Each asset once, together at most `value` (the server's Breakdown).
function breakdown(lines: LineRow[], value: Cents): LineRow[] | Refusal {
  if (!allPositive(lines)) return new Refusal(400, 'linePositive');
  if (new Set(lines.map((line) => line.assetId)).size < lines.length)
    return new Refusal(400, 'lineTwice');
  if (sum(lines.map((line) => line.value)) > value)
    return new Refusal(400, 'linesOverValue');
  return ordered(lines);
}

export const sameLines = (a: readonly LineRow[], b: readonly LineRow[]) =>
  linesText(a) === linesText(b);

export function valuationInput(
  accountId: unknown,
  input: ValuationInput,
  today: string,
) {
  return all({
    accountId: uuid(accountId),
    value: amount(input.value, 'notNegative'),
    valuedAt: pastOrPresent(input.valuedAt, today),
    lines: input.lines == null ? [] : sentLines(input.lines),
  });
}

type Input = Exclude<ReturnType<typeof valuationInput>, Refusal>;

// What a create names, checked before a repeat is looked for.
export function valuedAccount(input: Input, places: Places): Input | Refusal {
  if (!places.accounts.has(input.accountId))
    return new Refusal(404, 'accountNotFound');
  const lines = breakdown(input.lines, input.value);
  return lines instanceof Refusal ? lines : { ...input, lines };
}

// POST /accounts/{id}/valuations, for what valuedAccount gave. `recorded` are
// the account's valuations so far, `later` its movements dated after the new
// one, `assets` the ids there are.
export function recordValuation(
  input: Input,
  places: Places,
  recorded: ValuationRow[],
  later: TransactionRow[],
  assets: ReadonlySet<string>,
  id: string,
  version: Version,
): ValuationRow | Refusal {
  const account = places.accounts.get(input.accountId);
  if (!account) return new Refusal(404, 'accountNotFound');
  if (account.type !== 'INVESTMENT')
    return new Refusal(400, 'valuationNotInvestment');
  if (recorded.some((valuation) => valuation.valuedAt === input.valuedAt))
    return new Refusal(409, 'valuationExists');
  if (!allOwned(input.lines, assets)) return new Refusal(404, 'assetNotFound');
  // Today's balance less what came in since, net of what left. A move
  // between two buckets of the account counts both ways and nets to zero.
  let inflow = ZERO;
  for (const movement of later) {
    if (movement.to?.accountId === account.id)
      inflow = plus(inflow, movement.amount);
    if (movement.from?.accountId === account.id)
      inflow = minus(inflow, movement.amount);
  }
  return {
    id,
    accountId: account.id,
    value: input.value,
    invested: minus(account.balance, inflow),
    valuedAt: input.valuedAt,
    lines: input.lines,
    version,
  };
}

// PATCH /accounts/{id}/valuations/{valuationId}: omitted fields stay as they
// are, and so do the date and what was invested by then.
export function updateValuation(
  accountId: unknown,
  valuationId: unknown,
  body: ValuationUpdate,
  valuation: ValuationRow | undefined,
  assets: ReadonlySet<string>,
): ValuationRow | Refusal {
  const input = all({
    accountId: uuid(accountId),
    id: uuid(valuationId),
    value: optionalAmount(body.value, 'notNegative'),
    lines: body.lines == null ? null : sentLines(body.lines),
    version: optionalVersion(body.version),
  });
  if (input instanceof Refusal) return input;
  if (!valuation || valuation.accountId !== input.accountId)
    return new Refusal(404, 'valuationNotFound');
  if (stale(input.version, valuation.version)) return new Refusal(409, 'stale');
  if (input.lines) {
    if (!allPositive(input.lines)) return new Refusal(400, 'linePositive');
    if (!allOwned(input.lines, assets))
      return new Refusal(404, 'assetNotFound');
  }
  const value = input.value ?? valuation.value;
  const lines = breakdown(input.lines ?? valuation.lines, value);
  if (lines instanceof Refusal) return lines;
  return { ...valuation, value, lines };
}

// GET /accounts/{id}/valuations?from=: newest first, from a date on.
export function listValuations(
  accountId: unknown,
  from: unknown,
  places: Places,
  recorded: ValuationRow[],
): Valuation[] | Refusal {
  const input = all({ accountId: uuid(accountId), from: optionalDate(from) });
  if (input instanceof Refusal) return input;
  if (!places.accounts.has(input.accountId))
    return new Refusal(404, 'accountNotFound');
  return recorded
    .filter((row) => input.from === null || row.valuedAt >= input.from)
    .sort((a, b) => (a.valuedAt < b.valuedAt ? 1 : -1))
    .map(valuationView);
}

export const valuationView = (row: ValuationRow): Valuation => ({
  id: row.id,
  accountId: row.accountId,
  value: toEuros(row.value),
  invested: toEuros(row.invested),
  valuedAt: row.valuedAt,
  lines: row.lines.map(({ assetId, value }) => ({
    assetId,
    value: toEuros(value),
  })),
  version: row.version,
});
