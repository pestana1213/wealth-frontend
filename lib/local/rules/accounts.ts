import { ZERO } from '@/lib/local/money';
import {
  accountType,
  all,
  amount,
  name,
  optionalName,
  optionalVersion,
  uuid,
} from '@/lib/local/rules/input';
import {
  Refusal,
  stale,
  type AccountRow,
  type Adjustment,
  type Places,
  type Version,
} from '@/lib/local/rules/model';
import type { AccountType, AccountUpdate } from '@/lib/types';

// POST /accounts. The opening amount may be below zero (an overdraft or a
// credit card) and is a balance set by hand, so it is also an adjustment.
// `version` is what a new record starts at.
export function createAccount(
  input: { name: string; type?: AccountType; currentAmount?: string },
  id: string,
  version: Version,
): { account: AccountRow; adjustment: Adjustment } | Refusal {
  const fields = all({
    id,
    name: name(input.name),
    type: input.type == null ? 'SAVINGS' : accountType(input.type),
    balance:
      input.currentAmount == null ? ZERO : amount(input.currentAmount, 'any'),
  });
  if (fields instanceof Refusal) return fields;
  const account = { ...fields, version };
  return {
    account,
    adjustment: {
      target: { account: id },
      amount: account.balance,
      previous: ZERO,
    },
  };
}

// PATCH /accounts/{id}: omitted fields stay as they are.
export function updateAccount(
  accountId: unknown,
  body: AccountUpdate,
  places: Places,
): AccountRow | Refusal {
  const input = all({
    id: uuid(accountId),
    name: optionalName(body.name),
    type: body.type == null ? null : accountType(body.type),
    version: optionalVersion(body.version),
  });
  if (input instanceof Refusal) return input;
  const account = places.accounts.get(input.id);
  if (!account) return new Refusal(404, 'accountNotFound');
  if (stale(input.version, account.version)) return new Refusal(409, 'stale');
  return {
    ...account,
    name: input.name ?? account.name,
    type: input.type ?? account.type,
  };
}
