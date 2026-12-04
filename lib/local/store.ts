import { ApiError } from '@/lib/api';
import { t } from '@/lib/i18n';
import type { Db } from '@/lib/local/db';
import { migrate } from '@/lib/local/migrate';
import { createAccount, updateAccount } from '@/lib/local/rules/accounts';
import {
  archiveBucket,
  createBucket,
  updateBucket,
} from '@/lib/local/rules/buckets';
import { dashboard } from '@/lib/local/rules/dashboard';
import { createGoal, deleteGoal, updateGoal } from '@/lib/local/rules/goals';
import { historyPage, PAGE_SIZE } from '@/lib/local/rules/history';
import { record, type Posting } from '@/lib/local/rules/ledger';
import {
  Refusal,
  type AccountRow,
  type Adjustment,
  type BucketRow,
  type GoalRow,
  type Leg,
  type Places,
  type TransactionRow,
  type ValuationRow,
} from '@/lib/local/rules/model';
import {
  catchUp,
  confirm,
  createRecurring,
  deleteRecurring,
  dueOccurrences,
  listRecurring,
  skip,
  updateRecurring,
  type Occurrence,
  type Recorded,
  type RecurringRow,
  type Stuck,
} from '@/lib/local/rules/recurring';
import { reverse } from '@/lib/local/rules/reversal';
import {
  listValuations,
  recordValuation,
  valuationInput,
  valuationView,
} from '@/lib/local/rules/valuations';
import { uuidv7 } from '@/lib/local/schema';
import type { WealthStore } from '@/lib/store/types';

/*
 * The store over SQLite on this device. Each method is one transaction: it
 * loads rows, hands them to a rule in lib/local/rules, and writes what the
 * rule returns. A refusal is thrown as the ApiError wealth-service would
 * answer, in the person's language.
 */

// A refusal becomes the error the screens already handle.
function check<T>(result: T | Refusal): T {
  if (!(result instanceof Refusal)) return result;
  throw new ApiError(result.status, {
    status: result.status,
    detail: t().errors.refused[result.key],
  });
}

const now = () => new Date().toISOString();

async function deviceId(tx: Db): Promise<string> {
  const [row] = await tx.query<{ value: string }>(
    "SELECT value FROM meta WHERE key = 'device_id'",
  );
  return row.value;
}

async function loadPlaces(tx: Db): Promise<Places> {
  const accounts = await tx.query<AccountRow>(
    'SELECT id, name, type, current_amount AS balance FROM accounts WHERE deleted_at IS NULL',
  );
  const buckets = await tx.query<
    Omit<BucketRow, 'archived'> & { archived: number }
  >(
    'SELECT id, account_id AS accountId, name, current_amount AS balance, archived FROM buckets WHERE deleted_at IS NULL',
  );
  return {
    accounts: new Map(accounts.map((row) => [row.id, row])),
    buckets: new Map(
      buckets.map((row) => [row.id, { ...row, archived: row.archived === 1 }]),
    ),
  };
}

// The four columns a movement's sides are kept in, in transactions and in
// recurring alike, read and written as two legs.
const SIDES = `provider_account_id AS fromAccount, source_bucket_id AS fromBucket,
  destination_account_id AS toAccount, destination_bucket_id AS toBucket`;
type SideColumns = {
  fromAccount: string | null;
  fromBucket: string | null;
  toAccount: string | null;
  toBucket: string | null;
};

const withLegs = <T extends SideColumns>({
  fromAccount,
  fromBucket,
  toAccount,
  toBucket,
  ...row
}: T) => ({
  ...row,
  from:
    fromAccount === null
      ? null
      : { accountId: fromAccount, bucketId: fromBucket },
  to: toAccount === null ? null : { accountId: toAccount, bucketId: toBucket },
});

const sideValues = ({ from, to }: { from: Leg | null; to: Leg | null }) => [
  from?.accountId ?? null,
  from?.bucketId ?? null,
  to?.accountId ?? null,
  to?.bucketId ?? null,
];

const TRANSACTION = `id, ${SIDES}, transaction_amount AS amount, type, category,
  occurred_at AS occurredAt, description, reversal_of AS reversalOf`;

// `rest` follows the WHERE: more conditions, an ORDER BY, a LIMIT.
async function loadTransactions(
  tx: Db,
  rest: string,
  params: (string | number)[],
): Promise<TransactionRow[]> {
  const rows = await tx.query<
    Omit<TransactionRow, 'from' | 'to'> & SideColumns
  >(
    `SELECT ${TRANSACTION} FROM transactions WHERE deleted_at IS NULL ${rest}`,
    params,
  );
  return rows.map(withLegs);
}

const RECURRING = `id, name, ${SIDES}, transaction_amount AS amount, category,
  frequency, day, starts_on AS startsOn, ends_on AS endsOn, mode,
  next_on AS nextOn`;

// Recurrings are deleted softly: a deleted one is never loaded.
async function loadRecurrings(
  tx: Db,
  rest = '',
  params: string[] = [],
): Promise<RecurringRow[]> {
  const rows = await tx.query<Omit<RecurringRow, 'from' | 'to'> & SideColumns>(
    `SELECT ${RECURRING} FROM recurring WHERE deleted_at IS NULL ${rest}`,
    params,
  );
  return rows.map(withLegs);
}

async function loadRecurring(
  tx: Db,
  id: string,
): Promise<RecurringRow | undefined> {
  const [recurring] = await loadRecurrings(tx, 'AND id = ?', [id]);
  return recurring;
}

const GOAL =
  'id, bucket_id AS bucketId, goal_amount AS amount, goal_objective AS objective';

async function loadGoal(tx: Db, id: string): Promise<GoalRow | undefined> {
  const [goal] = await tx.query<GoalRow>(
    `SELECT ${GOAL} FROM goals WHERE id = ? AND deleted_at IS NULL`,
    [id],
  );
  return goal;
}

async function loadValuations(
  tx: Db,
  accountId?: string,
): Promise<ValuationRow[]> {
  return tx.query<ValuationRow>(
    `SELECT id, account_id AS accountId, value, invested_money AS invested, valued_at AS valuedAt
     FROM account_valuations WHERE deleted_at IS NULL AND (? IS NULL OR account_id = ?)`,
    [accountId ?? null, accountId ?? null],
  );
}

async function insertAdjustment(tx: Db, adjustment: Adjustment) {
  const at = now();
  const { target } = adjustment;
  await tx.run(
    `INSERT INTO balance_adjustments
       (id, account_id, bucket_id, amount, previous_amount, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      uuidv7(),
      'account' in target ? target.account : null,
      'bucket' in target ? target.bucket : null,
      adjustment.amount,
      adjustment.previous,
      at,
      at,
    ],
  );
}

async function insertAccount(tx: Db, account: AccountRow) {
  const at = now();
  await tx.run(
    'INSERT INTO accounts (id, name, type, current_amount, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    [account.id, account.name, account.type, account.balance, at, at],
  );
}

async function saveAccount(tx: Db, account: AccountRow) {
  await tx.run(
    'UPDATE accounts SET name = ?, type = ?, current_amount = ?, updated_at = ? WHERE id = ?',
    [account.name, account.type, account.balance, now(), account.id],
  );
}

async function insertBucket(tx: Db, bucket: BucketRow) {
  const at = now();
  await tx.run(
    'INSERT INTO buckets (id, account_id, name, current_amount, archived, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [
      bucket.id,
      bucket.accountId,
      bucket.name,
      bucket.balance,
      Number(bucket.archived),
      at,
      at,
    ],
  );
}

async function saveBucket(tx: Db, bucket: BucketRow) {
  await tx.run(
    'UPDATE buckets SET account_id = ?, name = ?, current_amount = ?, archived = ?, updated_at = ? WHERE id = ?',
    [
      bucket.accountId,
      bucket.name,
      bucket.balance,
      Number(bucket.archived),
      now(),
      bucket.id,
    ],
  );
}

// `occurrence` links a movement to the recurring occurrence it records.
async function writePosting(
  tx: Db,
  posting: Posting,
  occurrence: Occurrence | null = null,
) {
  for (const account of posting.accounts) await saveAccount(tx, account);
  for (const bucket of posting.buckets) await saveBucket(tx, bucket);
  const { transaction: row } = posting;
  const at = now();
  await tx.run(
    `INSERT INTO transactions
       (id, provider_account_id, source_bucket_id, destination_account_id,
        destination_bucket_id, transaction_amount, type, category, occurred_at,
        description, reversal_of, recurring_id, occurrence_on, created_at,
        updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.id,
      ...sideValues(row),
      row.amount,
      row.type,
      row.category,
      row.occurredAt,
      row.description,
      row.reversalOf,
      occurrence?.recurringId ?? null,
      occurrence?.on ?? null,
      at,
      at,
    ],
  );
}

async function insertRecurring(tx: Db, recurring: RecurringRow) {
  const at = now();
  await tx.run(
    `INSERT INTO recurring
       (id, name, provider_account_id, source_bucket_id,
        destination_account_id, destination_bucket_id, transaction_amount,
        category, frequency, day, starts_on, ends_on, mode, next_on,
        created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      recurring.id,
      recurring.name,
      ...sideValues(recurring),
      recurring.amount,
      recurring.category,
      recurring.frequency,
      recurring.day,
      recurring.startsOn,
      recurring.endsOn,
      recurring.mode,
      recurring.nextOn,
      at,
      at,
    ],
  );
}

async function saveRecurring(tx: Db, recurring: RecurringRow) {
  await tx.run(
    `UPDATE recurring SET name = ?, provider_account_id = ?,
       source_bucket_id = ?, destination_account_id = ?,
       destination_bucket_id = ?, transaction_amount = ?, category = ?,
       frequency = ?, day = ?, starts_on = ?, ends_on = ?, mode = ?,
       next_on = ?, updated_at = ?
     WHERE id = ?`,
    [
      recurring.name,
      ...sideValues(recurring),
      recurring.amount,
      recurring.category,
      recurring.frequency,
      recurring.day,
      recurring.startsOn,
      recurring.endsOn,
      recurring.mode,
      recurring.nextOn,
      now(),
      recurring.id,
    ],
  );
}

async function writeRecorded(tx: Db, recorded: Recorded) {
  await writePosting(tx, recorded.posting, recorded.occurrence);
  await saveRecurring(tx, recorded.recurring);
}

async function insertGoal(tx: Db, goal: GoalRow) {
  const at = now();
  await tx.run(
    'INSERT INTO goals (id, bucket_id, goal_amount, goal_objective, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    [goal.id, goal.bucketId, goal.amount, goal.objective, at, at],
  );
}

export type LocalStore = WealthStore & {
  // Records every AUTO occurrence due through today, which the server's daily
  // job would. Run it when the app opens and when it comes back to the
  // foreground; a second run records nothing. Resolves the recurrings the
  // ledger refused, which stay pending until a run can record them.
  catchUpAuto(): Promise<Stuck[]>;
};

// Opens the store on a database, bringing its schema up to date first.
// `today` is the date the store believes it is (yyyy-mm-dd).
export async function openLocalStore(
  db: Db,
  today: () => string,
): Promise<LocalStore> {
  await migrate(db);
  const inTransaction = <T>(work: (tx: Db) => Promise<T>) =>
    db.transaction(work);

  return {
    register: () => inTransaction(async (tx) => ({ id: await deviceId(tx) })),

    dashboard: () =>
      inTransaction(async (tx) =>
        dashboard(
          await deviceId(tx),
          await loadPlaces(tx),
          await tx.query<GoalRow>(
            `SELECT ${GOAL} FROM goals WHERE deleted_at IS NULL`,
          ),
          await loadValuations(tx),
        ),
      ),

    transactions: (page) =>
      inTransaction(async (tx) => {
        const rows = await loadTransactions(
          tx,
          'ORDER BY occurred_at DESC, created_at DESC, id DESC LIMIT ? OFFSET ?',
          [PAGE_SIZE, page * PAGE_SIZE],
        );
        const [{ total }] = await tx.query<{ total: number }>(
          'SELECT COUNT(*) AS total FROM transactions WHERE deleted_at IS NULL',
        );
        return historyPage(rows, total, page, await loadPlaces(tx));
      }),

    createTransaction: (input) =>
      inTransaction(async (tx) => {
        const places = await loadPlaces(tx);
        await writePosting(tx, check(record(input, places, today(), uuidv7())));
      }),

    reverseTransaction: (id) =>
      inTransaction(async (tx) => {
        const [original] = await loadTransactions(tx, 'AND id = ?', [id]);
        const reversals = await loadTransactions(tx, 'AND reversal_of = ?', [
          id,
        ]);
        const places = await loadPlaces(tx);
        await writePosting(
          tx,
          check(
            reverse(
              id,
              original,
              reversals.length > 0,
              places,
              today(),
              uuidv7(),
            ),
          ),
        );
      }),

    createAccount: (input) =>
      inTransaction(async (tx) => {
        const made = check(createAccount(input, uuidv7()));
        await insertAccount(tx, made.account);
        await insertAdjustment(tx, made.adjustment);
      }),

    updateAccount: (id, body) =>
      inTransaction(async (tx) => {
        await saveAccount(
          tx,
          check(updateAccount(id, body, await loadPlaces(tx))),
        );
      }),

    valuations: (accountId, from) =>
      inTransaction(async (tx) =>
        check(
          listValuations(
            accountId,
            from,
            await loadPlaces(tx),
            await loadValuations(tx, accountId),
          ),
        ),
      ),

    createValuation: (accountId, body) =>
      inTransaction(async (tx) => {
        const input = check(valuationInput(accountId, body, today()));
        const row = check(
          recordValuation(
            input,
            await loadPlaces(tx),
            await loadValuations(tx, input.accountId),
            await loadTransactions(
              tx,
              'AND (provider_account_id = ? OR destination_account_id = ?) AND occurred_at > ?',
              [input.accountId, input.accountId, input.valuedAt],
            ),
            uuidv7(),
          ),
        );
        const at = now();
        await tx.run(
          `INSERT INTO account_valuations
             (id, account_id, value, invested_money, valued_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            row.id,
            row.accountId,
            row.value,
            row.invested,
            row.valuedAt,
            at,
            at,
          ],
        );
        return valuationView(row);
      }),

    createBucket: (input) =>
      inTransaction(async (tx) => {
        const made = check(createBucket(input, await loadPlaces(tx), uuidv7()));
        await insertBucket(tx, made.bucket);
        await insertAdjustment(tx, made.adjustment);
        return { id: made.bucket.id };
      }),

    updateBucket: (id, body) =>
      inTransaction(async (tx) => {
        const made = check(updateBucket(id, body, await loadPlaces(tx)));
        await saveBucket(tx, made.bucket);
        if (made.adjustment) await insertAdjustment(tx, made.adjustment);
      }),

    archiveBucket: (id) =>
      inTransaction(async (tx) => {
        const archived = check(archiveBucket(id, await loadPlaces(tx)));
        if (archived) await saveBucket(tx, archived);
      }),

    createGoal: (input) =>
      inTransaction(async (tx) => {
        await insertGoal(
          tx,
          check(createGoal(input, await loadPlaces(tx), uuidv7())),
        );
      }),

    updateGoal: (id, body) =>
      inTransaction(async (tx) => {
        const goal = check(updateGoal(id, body, await loadGoal(tx, id)));
        await tx.run(
          'UPDATE goals SET goal_amount = ?, goal_objective = ?, updated_at = ? WHERE id = ?',
          [goal.amount, goal.objective, now(), goal.id],
        );
      }),

    // Soft: the row keeps a deleted_at, so a later sync can pass it on.
    deleteGoal: (id) =>
      inTransaction(async (tx) => {
        const goal = check(deleteGoal(id, await loadGoal(tx, id)));
        const at = now();
        await tx.run(
          'UPDATE goals SET deleted_at = ?, updated_at = ? WHERE id = ?',
          [at, at, goal.id],
        );
      }),

    recurring: () =>
      inTransaction(async (tx) => listRecurring(await loadRecurrings(tx))),

    dueOccurrences: () =>
      inTransaction(async (tx) =>
        dueOccurrences(await loadRecurrings(tx), today()),
      ),

    createRecurring: (body) =>
      inTransaction(async (tx) => {
        await insertRecurring(
          tx,
          check(createRecurring(body, await loadPlaces(tx), uuidv7())),
        );
      }),

    updateRecurring: (id, body) =>
      inTransaction(async (tx) => {
        await saveRecurring(
          tx,
          check(
            updateRecurring(
              id,
              body,
              await loadRecurring(tx, id),
              await loadPlaces(tx),
              today(),
            ),
          ),
        );
      }),

    // Soft, as for goals. Its skips go with it, as the service's cascade
    // removes them; the movements it recorded stay.
    deleteRecurring: (id) =>
      inTransaction(async (tx) => {
        const recurring = check(
          deleteRecurring(id, await loadRecurring(tx, id)),
        );
        const at = now();
        await tx.run(
          'UPDATE recurring SET deleted_at = ?, updated_at = ? WHERE id = ?',
          [at, at, recurring.id],
        );
        await tx.run(
          'UPDATE recurring_skips SET deleted_at = ?, updated_at = ? WHERE recurring_id = ? AND deleted_at IS NULL',
          [at, at, recurring.id],
        );
      }),

    confirmOccurrence: (id, body = {}) =>
      inTransaction(async (tx) => {
        await writeRecorded(
          tx,
          check(
            confirm(
              id,
              body,
              await loadRecurring(tx, id),
              await loadPlaces(tx),
              today(),
              uuidv7(),
            ),
          ),
        );
      }),

    skipOccurrence: (id) =>
      inTransaction(async (tx) => {
        const skipped = check(skip(id, await loadRecurring(tx, id), today()));
        const at = now();
        await tx.run(
          'INSERT INTO recurring_skips (id, recurring_id, occurrence_on, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
          [
            uuidv7(),
            skipped.occurrence.recurringId,
            skipped.occurrence.on,
            at,
            at,
          ],
        );
        await saveRecurring(tx, skipped.recurring);
      }),

    catchUpAuto: () =>
      inTransaction(async (tx) => {
        const places = await loadPlaces(tx);
        const recurrings = await loadRecurrings(tx);
        const { recorded, stuck } = catchUp(
          recurrings,
          places,
          today(),
          uuidv7,
        );
        for (const item of recorded) await writeRecorded(tx, item);
        return stuck;
      }),
  };
}
