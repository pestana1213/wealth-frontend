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
  | 'recurring'
  | 'dueOccurrences';

export type WriteCall = Exclude<keyof WealthStore, Read>;

export const WRITE_CALLS: readonly WriteCall[] = [
  'createTransaction',
  'reverseTransaction',
  'createAccount',
  'updateAccount',
  'createValuation',
  'createBucket',
  'updateBucket',
  'archiveBucket',
  'createGoal',
  'updateGoal',
  'deleteGoal',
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
  table: 'accounts' | 'buckets' | 'goals' | 'recurring',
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

// The args of `call` with every implicit value made explicit: an id for each
// create, a date for a reversal, the occurrence for confirm and skip, asOf
// for a recurring's edit, and the version each edit is based on. Values the
// call gives are kept. Reads the copy through `tx` and changes nothing.
export async function makeExplicit(
  tx: Db,
  call: WriteCall,
  args: unknown[],
  today: string,
): Promise<unknown[]> {
  const [first, second] = args;
  switch (call) {
    case 'createTransaction':
    case 'createAccount':
    case 'createBucket':
    case 'createGoal':
    case 'createRecurring':
      return [withId(first), ...args.slice(1)];
    case 'createValuation':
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
    case 'skipOccurrence':
      return [first, await withOccurrence(tx, first, bodyOf(second), today)];
    case 'archiveBucket':
    case 'deleteGoal':
    case 'deleteRecurring':
      return args;
  }
}
