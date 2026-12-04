import type { Messages } from '@/lib/i18n';
import type { Cents } from '@/lib/local/money';
import type { AccountType, Category, MovementType } from '@/lib/types';

/*
 * The rows the rules read and return, money in cents. The rules are pure: they
 * take rows, and give back the rows to write or a Refusal. LocalStore loads
 * and writes them, one SQLite transaction per call.
 */

export type AccountRow = {
  id: string;
  name: string;
  type: AccountType;
  balance: Cents;
};

export type BucketRow = {
  id: string;
  accountId: string;
  name: string;
  balance: Cents;
  archived: boolean;
};

// Every account and bucket, archived buckets included: what a movement can
// name, and what the history names.
export type Places = {
  accounts: ReadonlyMap<string, AccountRow>;
  buckets: ReadonlyMap<string, BucketRow>;
};

export type GoalRow = {
  id: string;
  bucketId: string;
  amount: Cents;
  objective: string | null;
};

// One side of a movement: the account the money is in and, optionally, the
// bucket within it.
export type Leg = { accountId: string; bucketId: string | null };

export type TransactionRow = {
  id: string;
  from: Leg | null;
  to: Leg | null;
  amount: Cents;
  type: MovementType;
  category: Category;
  occurredAt: string;
  description: string | null;
  reversalOf: string | null;
};

export type ValuationRow = {
  id: string;
  accountId: string;
  value: Cents;
  // The account's balance at the end of valuedAt.
  invested: Cents;
  valuedAt: string;
};

// A balance set directly instead of by a movement: an opening amount, or a
// bucket's amount corrected by hand. Kept so every balance can be rebuilt
// from history: the sum of (amount - previous) over its adjustments plus its
// movements.
export type Adjustment = {
  target: { account: string } | { bucket: string };
  amount: Cents;
  previous: Cents;
};

export type RefusalKey = keyof Messages['errors']['refused'];

// A change wealth-service would refuse, with the status it would answer and
// why, as a key of the errors.refused catalog.
export class Refusal {
  constructor(
    readonly status: 400 | 404 | 409,
    readonly key: RefusalKey,
  ) {}
}
