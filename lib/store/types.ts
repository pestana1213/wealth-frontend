import type { Movement } from '@/lib/movement';
import type {
  AccountType,
  AccountUpdate,
  BucketUpdate,
  ConfirmBody,
  Dashboard,
  DueOccurrence,
  GoalUpdate,
  Recurring,
  RecurringInput,
  RecurringUpdate,
  TransactionPage,
  Valuation,
} from '@/lib/types';

// Everything the app reads and writes. Screens talk to this, never to the
// transport behind it.
export interface WealthStore {
  register(): Promise<{ id: string }>;
  dashboard(): Promise<Dashboard>; // already normalized
  transactions(page: number): Promise<TransactionPage>;
  createTransaction(input: Movement): Promise<void>;
  reverseTransaction(id: string): Promise<void>;
  createAccount(input: {
    name: string;
    type: AccountType;
    currentAmount: string;
  }): Promise<void>;
  updateAccount(id: string, body: AccountUpdate): Promise<void>;
  valuations(accountId: string, from?: string): Promise<Valuation[]>;
  createValuation(
    accountId: string,
    input: { value: string; valuedAt: string },
  ): Promise<Valuation>;
  createBucket(input: {
    accountId: string;
    name: string;
    currentAmount: string;
  }): Promise<{ id: string }>;
  updateBucket(id: string, body: BucketUpdate): Promise<void>;
  archiveBucket(id: string): Promise<void>;
  createGoal(input: {
    bucketId: string;
    goalAmount: string;
    goalObjective: string | null;
  }): Promise<void>;
  updateGoal(id: string, body: GoalUpdate): Promise<void>;
  deleteGoal(id: string): Promise<void>;
  recurring(): Promise<Recurring[]>;
  dueOccurrences(): Promise<DueOccurrence[]>;
  createRecurring(body: RecurringInput): Promise<void>;
  updateRecurring(id: string, body: RecurringUpdate): Promise<void>;
  deleteRecurring(id: string): Promise<void>;
  confirmOccurrence(id: string, body?: ConfirmBody): Promise<void>;
  skipOccurrence(id: string): Promise<void>;
}
