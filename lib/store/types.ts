import type { Movement } from '@/lib/movement';
import type {
  AccountType,
  AccountUpdate,
  Asset,
  AssetInput,
  AssetUpdate,
  BucketUpdate,
  Category,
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
  TransactionUpdate,
  Valuation,
  ValuationInput,
  ValuationUpdate,
  WithId,
} from '@/lib/types';

// Everything the app reads and writes. Screens talk to this, never to the
// transport behind it.
export interface WealthStore {
  register(): Promise<{ id: string }>;
  dashboard(): Promise<Dashboard>; // already normalized
  transactions(page: number): Promise<TransactionPage>;
  createTransaction(input: WithId<Movement>): Promise<void>;
  // Changes the category and nothing else; the last change wins.
  updateTransaction(id: string, body: TransactionUpdate): Promise<void>;
  reverseTransaction(id: string, body?: ReverseBody): Promise<void>;
  createAccount(input: {
    id?: string;
    name: string;
    type: AccountType;
    currentAmount: string;
  }): Promise<void>;
  updateAccount(id: string, body: AccountUpdate): Promise<void>;
  valuations(accountId: string, from?: string): Promise<Valuation[]>;
  createValuation(accountId: string, input: ValuationInput): Promise<Valuation>;
  // Replaces the value, the lines or both; the date and what was invested by
  // then stay, and no history is kept.
  updateValuation(
    accountId: string,
    id: string,
    body: ValuationUpdate,
  ): Promise<void>;
  assets(): Promise<Asset[]>; // by name
  createAsset(input: AssetInput): Promise<void>;
  updateAsset(id: string, body: AssetUpdate): Promise<void>;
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

// What came in, went out and stayed in one year, in euros, over the days
// `from` to `to`: in = out + what each account gained, to the cent.
export type YearFlow = {
  year: number;
  from: string; // 1 January, or the first recorded day if later
  to: string; // 31 December, or today if earlier
  // Largest first. Negative when a reversal undoes more than was recorded.
  income: { category: Category; amount: number }[];
  expenses: { category: Category; amount: number }[];
  // Per investment account, largest first; negative: money came out of it.
  invested: { accountId: string; amount: number }[];
  saved: number; // the other accounts together
  marketGain: number;
  firstValuedHere: string[]; // accounts whose first valuation is in the year
};

// Answered by the device's database in both modes. Apart from WealthStore
// because wealth-service has no such call.
export interface DeviceReads {
  years(): Promise<number[]>; // with a movement or a valuation, latest first
  yearFlow(year: number): Promise<YearFlow | null>; // null: nothing in it
}

// What the app's store answers in either mode.
export type DeviceStore = WealthStore & DeviceReads;
