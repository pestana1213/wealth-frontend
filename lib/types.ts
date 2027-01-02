import { t } from '@/lib/i18n';

// The signed-in user: wealth-service's id (from registering after login) and
// the name and email the identity provider gave.
export type Me = { userId: string; name?: string; email?: string };

// A goal is a target over its bucket's balance, not money of its own: every
// goal of a bucket reads the same balance, as stages of the same money.
export type GoalView = {
  id: string;
  goalAmount: number;
  goalObjective: string | null;
};

// A bucket is a slice of one account's balance. Goals come nearest deadline
// first.
export type BucketView = {
  id: string;
  name: string;
  currentAmount: number;
  goals: GoalView[];
};

export type Account = {
  id: string;
  name: string;
  type: AccountType;
  currentAmount: number;
  // Sum of the account's active buckets.
  allocatedAmount: number;
  // currentAmount - allocatedAmount. Negative when the buckets claim more than
  // the account holds: allowed, shown as a warning.
  availableAmount: number;
  // Null on an account with no recorded value; then it is worth its balance.
  marketValue?: number | null;
  investedMoney?: number | null;
  buckets: BucketView[];
};

// What the screens read: buckets and goals flattened, each knowing its parent.
export type Bucket = BucketView & { accountId: string };
export type Goal = GoalView & { bucketId: string };

export type Dashboard = {
  userId: string;
  totalAmount: number;
  allocatedAmount: number;
  availableAmount: number;
  // Optional on purpose: the Android build can outlive the API version it talks
  // to, and an older server sends neither. Then worth is what the accounts hold.
  marketAmount?: number;
  marketGain?: number;
  accounts: Account[];
};

export const emptyDashboard: Dashboard = {
  userId: '',
  totalAmount: 0,
  allocatedAmount: 0,
  availableAmount: 0,
  marketAmount: 0,
  marketGain: 0,
  accounts: [],
};

// Fills in what an older server leaves out, so no screen has to guard it.
export function normalizeDashboard(data: Dashboard): Dashboard {
  return {
    ...data,
    accounts: (data.accounts ?? []).map((account) => {
      const buckets = (account.buckets ?? []).map((bucket) => ({
        ...bucket,
        goals: bucket.goals ?? [],
      }));
      const allocated =
        account.allocatedAmount ??
        buckets.reduce((sum, bucket) => sum + Number(bucket.currentAmount), 0);
      return {
        ...account,
        buckets,
        allocatedAmount: allocated,
        availableAmount:
          account.availableAmount ??
          Number(account.currentAmount) - Number(allocated),
      };
    }),
  };
}

export type Valuation = {
  id: string;
  accountId: string;
  value: number;
  // Money put into the account up to valuedAt; absent on older records.
  invested?: number | null;
  valuedAt: string;
  // What the value is made of, largest first; what they leave of it is not
  // broken down. Empty when nothing is.
  lines: { assetId: string; value: number }[];
  version?: number | null;
};

// Something the money is invested in, such as an ETF. It belongs to the
// person, so one held in two accounts is one asset. Two may share a name.
export type Asset = {
  id: string;
  name: string;
  assetClass: AssetClass;
  version?: number | null;
};
export type AssetInput = { id?: string; name: string; assetClass: AssetClass };
// Omitted fields stay as they are, here and in ValuationUpdate.
export type AssetUpdate = {
  name?: string;
  assetClass?: AssetClass;
  version?: number;
};
// One asset's part of a valuation, as it is sent.
export type Line = { assetId: string; value: string };
export type ValuationInput = {
  id?: string;
  value: string;
  valuedAt: string;
  lines?: Line[];
};
// `lines` replaces every line, so an empty list removes them.
export type ValuationUpdate = {
  value?: string;
  lines?: Line[];
  version?: number;
};

export type AccountType = 'SAVINGS' | 'INVESTMENT';
// `version`: the version the edit is based on; a newer one on the server
// refuses it with 409 and the current record.
export type AccountUpdate = {
  name?: string;
  type?: AccountType;
  version?: number;
};
// accountId moves the bucket to another account; only an empty bucket can move.
export type BucketUpdate = {
  name?: string;
  currentAmount?: string;
  accountId?: string;
  version?: number;
};
// Omitted fields stay as they are; goalObjective: null removes the date.
export type GoalUpdate = {
  goalAmount?: string;
  goalObjective?: string | null;
  version?: number;
};

// Marking a goal as spent. `expense`: the money that leaves the goal's bucket
// on `completedOn`; absent when that spending is recorded already.
// `description` is the bucket's name when absent.
export type Completion = {
  completedOn: string;
  expense?: {
    id?: string;
    amount: string;
    category: Category;
    description?: string;
  };
};
// GET /v1/goals/completed: spent goals, latest first, an archived bucket's
// included.
export type CompletedGoal = {
  id: string;
  bucketId: string;
  bucketName: string;
  bucketArchived: boolean;
  goalAmount: string | number;
  goalObjective: string | null;
  completedOn: string;
  // Null when completing it recorded no expense, or that one was reversed.
  spentAmount: string | number | null;
  // The ids of its photos, oldest first.
  photos: string[];
  version?: number;
};

export type MovementType = 'INCOME' | 'EXPENSE' | 'TRANSFER';
export type MovementEnd = {
  id: string;
  name: string;
  type: 'ACCOUNT' | 'BUCKET';
};
export type Transaction = {
  transactionId: string;
  source: MovementEnd | null;
  destination: MovementEnd | null;
  transactionAmount: number;
  type: MovementType;
  category: string;
  occurredAt: string;
  description: string | null;
  // Set on a reversal: the movement it undoes.
  reversalOf?: string | null;
  // The device that recorded it (X-Device-Id); null when none did, as for
  // the AUTO job or a movement from before devices were tracked.
  deviceId?: string | null;
};
// One page of GET /transactions?page=N, newest first. `page` is zero-based.
export type TransactionPage = {
  content: Transaction[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
};

/*
 * A recurring is a model movement on a schedule. Its sides follow the rules of
 * POST /transactions; a side with a bucket also names the bucket's account.
 */
export type RecurringFrequency = 'WEEKLY' | 'MONTHLY' | 'YEARLY';
// CONFIRM waits for the person on each occurrence; AUTO is recorded by a
// daily job.
export type RecurringMode = 'CONFIRM' | 'AUTO';

// GET /v1/recurring, POST /v1/recurring, PATCH /v1/recurring/{id}
export type Recurring = {
  id: string;
  name: string;
  fromAccountId: string | null;
  fromBucketId: string | null;
  toAccountId: string | null;
  toBucketId: string | null;
  transactionAmount: number;
  type: MovementType;
  category: string;
  frequency: RecurringFrequency;
  // WEEKLY: 1 = Monday … 7 = Sunday. MONTHLY and YEARLY: day of the month,
  // the last day when the month is shorter. YEARLY takes its month from
  // startsOn.
  day: number;
  startsOn: string;
  endsOn: string | null;
  mode: RecurringMode;
  // The next occurrence not yet handled; null once the schedule has ended.
  nextOn: string | null;
};

// GET /v1/recurring/due: occurrences up to today still waiting, oldest first.
// A recurring late by three periods appears three times; only its first is
// actionable, as confirm and skip always take the oldest.
export type DueOccurrence = {
  recurringId: string;
  name: string;
  dueOn: string;
  transactionAmount: number;
  fromAccountId: string | null;
  fromBucketId: string | null;
  toAccountId: string | null;
  toBucketId: string | null;
  type: MovementType;
  category: string;
  // Why wealth-service's AUTO job could not record this occurrence; null or
  // absent for one that waits to be confirmed. Nobody can confirm or skip
  // an automatic one: it is tried again until it is recorded.
  reason?: string | null;
};

// The body of POST /v1/recurring. Each side is an account or a bucket, never
// both; no origin is income, no destination an expense.
export type RecurringInput = {
  name: string;
  fromAccountId: string | null;
  fromBucketId: string | null;
  toAccountId: string | null;
  toBucketId: string | null;
  transactionAmount: string;
  category: string;
  frequency: RecurringFrequency;
  day: number;
  startsOn: string;
  endsOn: string | null;
  mode: RecurringMode;
};
// JSON Merge Patch: an omitted key is left alone. A changed side sends both of
// its keys; endsOn: null removes the end.
// asOf: the day a schedule change counts from, today when absent.
export type RecurringUpdate = Partial<RecurringInput> & {
  asOf?: string;
  version?: number;
};
// Both optional: the recurring's amount, dated on the day it was due.
// occurrenceOn names the occurrence; absent, the oldest one due.
// id: what the movement is called on this device until the server, which
// makes its own, has recorded it. It is never sent.
export type ConfirmBody = {
  id?: string;
  transactionAmount?: string;
  occurredAt?: string;
  occurrenceOn?: string;
};
export type SkipBody = { occurrenceOn?: string };
// The only part of a recorded movement that can change.
export type TransactionUpdate = { category: string };
// The reversal's date; today when absent.
export type ReverseBody = { occurredAt?: string };
// A create may name the id the record gets, so sending it twice makes one.
export type WithId<T> = T & { id?: string };

export const ACCOUNT_TYPES: AccountType[] = ['SAVINGS', 'INVESTMENT'];

export const ASSET_CLASSES = [
  'STOCK',
  'FUND',
  'BOND',
  'CRYPTO',
  'CASH',
  'RETIREMENT',
  'OTHER',
] as const;
export type AssetClass = (typeof ASSET_CLASSES)[number];

export const CATEGORIES = [
  'OTHER',
  'HOUSE',
  'EMERGENCY',
  'CAR',
  'INVESTMENT',
  'SALARY',
  'REFUND',
  'SIDE_INCOME',
  'UTILITIES',
  'HOUSEWARE',
  'GROCERIES',
  'RESTAURANTS',
  'FUEL',
  'TRANSIT',
  'LEISURE',
  'SUBSCRIPTIONS',
  'TRAVEL',
  'CLOTHES',
  'HEALTH',
  'GIFTS',
] as const;
export type Category = (typeof CATEGORIES)[number];

// An unknown category reads as the catch-all one.
export const categoryLabel = (value: string) => {
  const labels: Record<string, string | undefined> = t().categories;
  return labels[value] ?? t().categories.OTHER;
};
