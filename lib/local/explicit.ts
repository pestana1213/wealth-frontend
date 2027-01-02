import type { Db } from '@/lib/local/db';
import { oldestDue, type RecurringRow } from '@/lib/local/rules/recurring';
import { Refusal } from '@/lib/local/rules/model';
import { uuidv7 } from '@/lib/local/schema';
import type { WealthStore } from '@/lib/store/types';

/*
 * An outbox entry is applied to the copy now and sent to the server later,
 * so its args must mean the same thing on both, whenever it is sent: every
 * value the server would otherwise fill in on arrival is filled in from the
 * copy first (plan 3, F2).
 */

type Read =
  | 'register'
  | 'dashboard'
  | 'transactions'
  | 'valuations'
  | 'assets'
  | 'completedGoals'
  | 'recurring'
  | 'dueOccurrences';

export type WriteCall = Exclude<keyof WealthStore, Read>;

export const WRITE_CALLS: readonly WriteCall[] = [
  'createTransaction',
  'updateTransaction',
  'reverseTransaction',
  'createAccount',
  'updateAccount',
  'createAsset',
  'updateAsset',
  'createValuation',
  'updateValuation',
  'createBucket',
  'updateBucket',
  'archiveBucket',
  'createGoal',
  'updateGoal',
  'deleteGoal',
  'completeGoal',
  'reopenGoal',
  'createGoalPhoto',
  'deleteGoalPhoto',
  'createRecurring',
  'updateRecurring',
  'deleteRecurring',
  'confirmOccurrence',
  'skipOccurrence',
];

type Body = Record<string, unknown>;
const bodyOf = (value: unknown): Body =>
  value !== null && typeof value === 'object' ? (value as Body) : {};

const withId = (body: unknown): Body => {
  const given = bodyOf(body);
  return given.id == null ? { ...given, id: uuidv7() } : given;
};

// The version on the copy, which is the version the person saw. None for a
// record that is not there (the call refuses it) or in local mode.
async function withVersion(
  tx: Db,
  table:
    | 'accounts'
    | 'buckets'
    | 'goals'
    | 'recurring'
    | 'assets'
    | 'account_valuations',
  id: unknown,
  body: Body,
): Promise<Body> {
  if (body.version !== undefined || typeof id !== 'string') return body;
  const [row] = await tx.query<{ version: number | null }>(
    `SELECT version FROM ${table} WHERE id = ? AND deleted_at IS NULL`,
    [id],
  );
  return row?.version == null ? body : { ...body, version: row.version };
}

// The oldest occurrence due, as the server would take it; none when nothing
// is due, so the call refuses here as it would there.
async function withOccurrence(
  tx: Db,
  id: unknown,
  body: Body,
  today: string,
): Promise<Body> {
  if (body.occurrenceOn != null || typeof id !== 'string') return body;
  const [recurring] = await tx.query<Pick<RecurringRow, 'mode' | 'nextOn'>>(
    'SELECT mode, next_on AS nextOn FROM recurring WHERE id = ? AND deleted_at IS NULL',
    [id],
  );
  if (!recurring) return body;
  const due = oldestDue(recurring as RecurringRow, today);
  return due instanceof Refusal ? body : { ...body, occurrenceOn: due };
}

// The expense that completing the goal `id` records, under an id of its own
// and named after the goal's bucket, as the server names it; none when the
// spending is recorded already.
async function withExpense(tx: Db, id: unknown, body: Body): Promise<Body> {
  if (body.expense == null) return body;
  const expense = withId(body.expense);
  if (expense.description != null || typeof id !== 'string')
    return { ...body, expense };
  const [bucket] = await tx.query<{ name: string }>(
    `SELECT b.name FROM goals g JOIN buckets b ON b.id = g.bucket_id
     WHERE g.id = ? AND g.deleted_at IS NULL`,
    [id],
  );
  return {
    ...body,
    expense: bucket ? { ...expense, description: bucket.name } : expense,
  };
}

// The args of `call` with every implicit value made explicit: an id for each
// create, for a confirmed movement and for a completed goal's expense, a date for a reversal and for a
// goal's reopening, the occurrence for confirm and skip, asOf
// for a recurring's edit, and the version each edit is based on. Values the
// call gives are kept. Reads the copy through `tx` and changes nothing.
export async function makeExplicit(
  tx: Db,
  call: WriteCall,
  args: unknown[],
  today: string,
): Promise<unknown[]> {
  const [first, second, third] = args;
  switch (call) {
    case 'createTransaction':
    case 'createAccount':
    case 'createAsset':
    case 'createBucket':
    case 'createGoal':
    case 'createRecurring':
      return [withId(first), ...args.slice(1)];
    case 'createValuation':
    case 'createGoalPhoto':
      return [first, withId(second), ...args.slice(2)];
    case 'reverseTransaction': {
      const body = bodyOf(second);
      return [
        first,
        body.occurredAt == null ? { ...body, occurredAt: today } : body,
      ];
    }
    case 'updateAccount':
      return [first, await withVersion(tx, 'accounts', first, bodyOf(second))];
    case 'updateAsset':
      return [first, await withVersion(tx, 'assets', first, bodyOf(second))];
    case 'updateValuation':
      return [
        first,
        second,
        await withVersion(tx, 'account_valuations', second, bodyOf(third)),
      ];
    case 'updateBucket':
      return [first, await withVersion(tx, 'buckets', first, bodyOf(second))];
    case 'updateGoal':
      return [first, await withVersion(tx, 'goals', first, bodyOf(second))];
    case 'updateRecurring': {
      const body = bodyOf(second);
      const dated = body.asOf == null ? { ...body, asOf: today } : body;
      return [first, await withVersion(tx, 'recurring', first, dated)];
    }
    case 'confirmOccurrence':
      return [
        first,
        withId(await withOccurrence(tx, first, bodyOf(second), today)),
      ];
    case 'skipOccurrence':
      return [first, await withOccurrence(tx, first, bodyOf(second), today)];
    case 'completeGoal':
      return [first, await withExpense(tx, first, bodyOf(second))];
    case 'reopenGoal': {
      const body = bodyOf(second);
      return [first, body.on == null ? { ...body, on: today } : body];
    }
    case 'updateTransaction':
    case 'archiveBucket':
    case 'deleteGoal':
    case 'deleteGoalPhoto':
    case 'deleteRecurring':
      return args;
  }
}
