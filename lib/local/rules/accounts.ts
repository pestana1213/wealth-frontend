import { ZERO } from '@/lib/local/money';
import {
  accountType,
  all,
  amount,
  name,
  optionalName,
  uuid,
} from '@/lib/local/rules/input';
import {
  Refusal,
  type AccountRow,
  type Adjustment,
  type Places,
} from '@/lib/local/rules/model';
import type { AccountType, AccountUpdate } from '@/lib/types';

// POST /accounts. The opening amount may be below zero (an overdraft or a
// credit card) and is a balance set by hand, so it is also an adjustment.
export function createAccount(
  input: { name: string; type?: AccountType; currentAmount?: string },
  id: string,
): { account: AccountRow; adjustment: Adjustment } | Refusal {
  const account = all({
    id,
    name: name(input.name),
    type: input.type == null ? 'SAVINGS' : accountType(input.type),
    balance:
      input.currentAmount == null ? ZERO : amount(input.currentAmount, 'any'),
  });
  if (account instanceof Refusal) return account;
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
  });
  if (input instanceof Refusal) return input;
  const account = places.accounts.get(input.id);
  if (!account) return new Refusal(404, 'accountNotFound');
  return {
    ...account,
    name: input.name ?? account.name,
    type: input.type ?? account.type,
  };
}
