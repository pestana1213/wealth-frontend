import type { Messages } from '@/lib/i18n';
import type { Cents } from '@/lib/local/money';
import type {
  AccountType,
  AssetClass,
  Category,
  MovementType,
} from '@/lib/types';

/*
 * The rows the rules read and return, money in cents. The rules are pure: they
 * take rows, and give back the rows to write or a Refusal. LocalStore loads
 * and writes them, one SQLite transaction per call.
 */

// `version` mirrors the server's optimistic-locking version: null in local
// mode, where there is no server to compare with.
export type Version = number | null;

export type AccountRow = {
  id: string;
  name: string;
  type: AccountType;
  balance: Cents;
  version: Version;
};

export type BucketRow = {
  id: string;
  accountId: string;
  name: string;
  balance: Cents;
  archived: boolean;
  version: Version;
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
  // The day it was marked as spent; null while it is open.
  completedOn: string | null;
  // The expense that recorded the spending, if completing it recorded one.
  spentTransactionId: string | null;
  version: Version;
};

export type PhotoRow = { id: string; goalId: string };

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
  // The device that recorded it; null when none did (the AUTO job) or it
  // was recorded before devices were tracked.
  deviceId?: string | null;
};

export type AssetRow = {
  id: string;
  name: string;
  assetClass: AssetClass;
  version: Version;
};

// One asset's part of a valuation.
export type LineRow = { assetId: string; value: Cents };

export type ValuationRow = {
  id: string;
  accountId: string;
  value: Cents;
  // The account's balance at the end of valuedAt.
  invested: Cents;
  valuedAt: string;
  // Each asset once, largest first, together at most `value`.
  lines: LineRow[];
  version: Version;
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
// why, as a key of the errors.refused catalog. `stale`: an edit based on a
// version the record has moved past, which the server answers with the
// record itself.
export class Refusal {
  constructor(
    readonly status: 400 | 404 | 409,
    readonly key: RefusalKey | 'stale',
  ) {}
}

// The check S3 puts on every edit: a version sent must be the record's.
export const stale = (sent: Version, current: Version) =>
  sent !== null && sent !== current;
