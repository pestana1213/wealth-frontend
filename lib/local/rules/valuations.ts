import { minus, plus, toEuros, ZERO } from '@/lib/local/money';
import {
  all,
  amount,
  optionalDate,
  pastOrPresent,
  uuid,
} from '@/lib/local/rules/input';
import {
  Refusal,
  type Places,
  type TransactionRow,
  type ValuationRow,
} from '@/lib/local/rules/model';
import type { Valuation } from '@/lib/types';

/*
 * What an investment account is worth on a date, one value per date
 * (wealth-service's valuation actions). Beside it is kept what had been put
 * in by then: the account's balance at the end of that date.
 */

export function valuationInput(
  accountId: unknown,
  input: { value: string; valuedAt: string },
  today: string,
) {
  return all({
    accountId: uuid(accountId),
    value: amount(input.value, 'notNegative'),
    valuedAt: pastOrPresent(input.valuedAt, today),
  });
}

// POST /accounts/{id}/valuations. `recorded` are the account's valuations so
// far, `later` its movements dated after the new one.
export function recordValuation(
  input: Exclude<ReturnType<typeof valuationInput>, Refusal>,
  places: Places,
  recorded: ValuationRow[],
  later: TransactionRow[],
  id: string,
): ValuationRow | Refusal {
  const account = places.accounts.get(input.accountId);
  if (!account) return new Refusal(404, 'accountNotFound');
  if (account.type !== 'INVESTMENT')
    return new Refusal(400, 'valuationNotInvestment');
  if (recorded.some((valuation) => valuation.valuedAt === input.valuedAt))
    return new Refusal(409, 'valuationExists');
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
  };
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
});
