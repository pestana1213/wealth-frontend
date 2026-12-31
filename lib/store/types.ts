import type { Movement } from '@/lib/movement';
import type {
  AccountType,
  AccountUpdate,
  BucketUpdate,
  CompletedGoal,
  Completion,
  ConfirmBody,
  Dashboard,
  DueOccurrence,
  GoalUpdate,
  Recurring,
  RecurringInput,
  RecurringUpdate,
  ReverseBody,
  SkipBody,
  TransactionPage,
  Valuation,
  WithId,
} from '@/lib/types';

// Everything the app reads and writes. Screens talk to this, never to the
// transport behind it.
export interface WealthStore {
  register(): Promise<{ id: string }>;
  dashboard(): Promise<Dashboard>; // already normalized
  transactions(page: number): Promise<TransactionPage>;
  createTransaction(input: WithId<Movement>): Promise<void>;
  reverseTransaction(id: string, body?: ReverseBody): Promise<void>;
  createAccount(input: {
    id?: string;
    name: string;
    type: AccountType;
    currentAmount: string;
  }): Promise<void>;
  updateAccount(id: string, body: AccountUpdate): Promise<void>;
  valuations(accountId: string, from?: string): Promise<Valuation[]>;
  createValuation(
    accountId: string,
    input: { id?: string; value: string; valuedAt: string },
  ): Promise<Valuation>;
  createBucket(input: {
    id?: string;
    accountId: string;
    name: string;
    currentAmount: string;
  }): Promise<{ id: string }>;
  updateBucket(id: string, body: BucketUpdate): Promise<void>;
  archiveBucket(id: string): Promise<void>;
  createGoal(input: {
    id?: string;
    bucketId: string;
    goalAmount: string;
    goalObjective: string | null;
  }): Promise<void>;
  updateGoal(id: string, body: GoalUpdate): Promise<void>;
  deleteGoal(id: string): Promise<void>;
  completedGoals(): Promise<CompletedGoal[]>;
  completeGoal(goalId: string, body: Completion): Promise<void>;
  // `on` dates the reversal of its expense; today when absent.
  reopenGoal(goalId: string, body?: { on?: string }): Promise<void>;
  // The photo's row only: its bytes are in PhotoFiles, saved before this.
  createGoalPhoto(goalId: string, input: { id?: string }): Promise<void>;
  deleteGoalPhoto(goalId: string, photoId: string): Promise<void>;
  recurring(): Promise<Recurring[]>;
  dueOccurrences(): Promise<DueOccurrence[]>;
  createRecurring(body: WithId<RecurringInput>): Promise<void>;
  updateRecurring(id: string, body: RecurringUpdate): Promise<void>;
  deleteRecurring(id: string): Promise<void>;
  confirmOccurrence(id: string, body?: ConfirmBody): Promise<void>;
  skipOccurrence(id: string, body?: SkipBody): Promise<void>;
}
