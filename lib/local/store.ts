import { ApiError, type Problem } from '@/lib/api';
import { t } from '@/lib/i18n';
import type { Db, SqlValue } from '@/lib/local/db';
import { linesOf, linesText } from '@/lib/local/lines';
import { migrate } from '@/lib/local/migrate';
import { toEuros, type Cents } from '@/lib/local/money';
import { createAccount, updateAccount } from '@/lib/local/rules/accounts';
import { createAsset, listAssets, updateAsset } from '@/lib/local/rules/assets';
import {
  archiveBucket,
  bucketInput,
  createBucket,
  updateBucket,
} from '@/lib/local/rules/buckets';
import {
  completeGoal,
  listCompleted,
  reopenGoal,
} from '@/lib/local/rules/completion';
import { dashboard } from '@/lib/local/rules/dashboard';
import {
  createGoal,
  deleteGoal,
  goalInput,
  updateGoal,
} from '@/lib/local/rules/goals';
import { historyPage, PAGE_SIZE } from '@/lib/local/rules/history';
import { uuid } from '@/lib/local/rules/input';
import {
  movementInput,
  recategorize,
  record,
  type Posting,
} from '@/lib/local/rules/ledger';
import {
  Refusal,
  type AccountRow,
  type Adjustment,
  type AssetRow,
  type BucketRow,
  type GoalRow,
  type Leg,
  type PhotoRow,
  type Places,
  type TransactionRow,
  type ValuationRow,
  type Version,
} from '@/lib/local/rules/model';
import { createGoalPhoto, deleteGoalPhoto } from '@/lib/local/rules/photos';
import {
  catchUp,
  confirm,
  createRecurring,
  deleteRecurring,
  dueOccurrences,
  listRecurring,
  recurringInput,
  skip,
  updateRecurring,
  type Handled,
  type Occurrence,
  type Recorded,
  type RecurringRow,
  type Stuck,
} from '@/lib/local/rules/recurring';
import { repeated, sameSide } from '@/lib/local/rules/repeat';
import { reverse } from '@/lib/local/rules/reversal';
import {
  listValuations,
  recordValuation,
  sameLines,
  updateValuation,
  valuationInput,
  valuationView,
  valuedAccount,
} from '@/lib/local/rules/valuations';
import { yearFlow, years } from '@/lib/local/rules/year';
import { uuidv7 } from '@/lib/local/schema';
import type { DeviceStore } from '@/lib/store/types';

/*
 * The store over SQLite on this device. Each method is one transaction: it
 * loads rows, hands them to a rule in lib/local/rules, and writes what the
 * rule returns. A refusal is thrown as the ApiError wealth-service would
 * answer, in the person's language.
 */

// A refusal becomes the error the screens already handle. A key the catalog
// does not word yet leaves the status's general message.
function check<T>(result: T | Refusal): T {
  if (!(result instanceof Refusal)) return result;
  const words: Partial<Record<string, string>> = t().errors.refused;
  throw new ApiError(result.status, {
    status: result.status,
    detail: words[result.key],
  });
}

// As check, for an edit: one based on a stale version is refused as the
// server refuses it, 409 with the current record as the body.
async function checkFresh<T>(
  result: T | Refusal,
  current: () => Promise<object>,
): Promise<T> {
  if (result instanceof Refusal && result.key === 'stale')
    throw new ApiError(409, (await current()) as Problem);
  return check(result);
}

const now = () => new Date().toISOString();

async function deviceId(tx: Db): Promise<string> {
  const [row] = await tx.query<{ value: string }>(
    "SELECT value FROM meta WHERE key = 'device_id'",
  );
  return row.value;
}

// A server copy holds whose data it is; a device in local mode has none.
async function copyUser(tx: Db): Promise<string | null> {
  const [row] = await tx.query<{ value: string }>(
    "SELECT value FROM meta WHERE key = 'copy_user_id'",
  );
  return row?.value ?? null;
}

// What a record made here starts at: 0 in a server copy, as on the server,
// and null in local mode.
const newVersion = async (tx: Db): Promise<Version> =>
  (await copyUser(tx)) === null ? null : 0;

async function loadPlaces(tx: Db): Promise<Places> {
  const accounts = await tx.query<AccountRow>(
    'SELECT id, name, type, current_amount AS balance, version FROM accounts WHERE deleted_at IS NULL',
  );
  const buckets = await tx.query<
    Omit<BucketRow, 'archived'> & { archived: number }
  >(
    'SELECT id, account_id AS accountId, name, current_amount AS balance, archived, version FROM buckets WHERE deleted_at IS NULL',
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
  occurred_at AS occurredAt, description, reversal_of AS reversalOf,
  device_id AS deviceId`;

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
  next_on AS nextOn, version, pending_reason AS pendingReason`;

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

const GOAL = `id, bucket_id AS bucketId, goal_amount AS amount,
  goal_objective AS objective, completed_on AS completedOn,
  spent_transaction_id AS spentTransactionId, version`;

async function loadGoal(tx: Db, id: string): Promise<GoalRow | undefined> {
  const [goal] = await tx.query<GoalRow>(
    `SELECT ${GOAL} FROM goals WHERE id = ? AND deleted_at IS NULL`,
    [id],
  );
  return goal;
}

async function loadPhoto(tx: Db, id: string): Promise<PhotoRow | undefined> {
  const [photo] = await tx.query<PhotoRow>(
    'SELECT id, goal_id AS goalId FROM goal_photos WHERE id = ? AND deleted_at IS NULL',
    [id],
  );
  return photo;
}

// `rest` follows the WHERE, as in loadTransactions.
async function loadValuations(
  tx: Db,
  rest = '',
  params: string[] = [],
): Promise<ValuationRow[]> {
  const rows = await tx.query<
    Omit<ValuationRow, 'lines'> & { lines: string | null }
  >(
    `SELECT id, account_id AS accountId, value, invested_money AS invested,
       valued_at AS valuedAt, lines, version
     FROM account_valuations WHERE deleted_at IS NULL ${rest}`,
    params,
  );
  return rows.map((row) => ({ ...row, lines: linesOf(row.lines) }));
}

async function loadValuation(
  tx: Db,
  id: string,
): Promise<ValuationRow | undefined> {
  const [valuation] = await loadValuations(tx, 'AND id = ?', [id]);
  return valuation;
}

const loadAssets = (tx: Db): Promise<AssetRow[]> =>
  tx.query<AssetRow>(
    'SELECT id, name, asset_class AS assetClass, version FROM assets WHERE deleted_at IS NULL',
  );

const assetIds = async (tx: Db): Promise<ReadonlySet<string>> =>
  new Set((await loadAssets(tx)).map((asset) => asset.id));

// Every day something is dated on, in no order.
async function recordedDays(tx: Db): Promise<string[]> {
  const rows = await tx.query<{ day: string }>(
    `SELECT occurred_at AS day FROM transactions WHERE deleted_at IS NULL
     UNION SELECT valued_at FROM account_valuations WHERE deleted_at IS NULL`,
  );
  return rows.map((row) => row.day);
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

/*
 * Saving a row raises its version by one when the row changes, and leaves an
 * unchanged row alone, as Hibernate's @Version does on the server. In local
 * mode the version is null and stays null.
 */

// Sets `columns` to `values` in the row with `id`, if any differs.
async function save(
  tx: Db,
  table: string,
  id: string,
  columns: string[],
  values: SqlValue[],
) {
  await tx.run(
    `UPDATE ${table} SET ${columns.map((column) => `${column} = ?`).join(', ')},
       updated_at = ?, version = version + 1
     WHERE id = ? AND (${columns.map((column) => `${column} IS NOT ?`).join(' OR ')})`,
    [...values, now(), id, ...values],
  );
}

async function insertAccount(tx: Db, account: AccountRow) {
  const at = now();
  await tx.run(
    'INSERT INTO accounts (id, name, type, current_amount, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [
      account.id,
      account.name,
      account.type,
      account.balance,
      account.version,
      at,
      at,
    ],
  );
}

async function saveAccount(tx: Db, account: AccountRow) {
  await save(
    tx,
    'accounts',
    account.id,
    ['name', 'type', 'current_amount'],
    [account.name, account.type, account.balance],
  );
}

async function insertBucket(tx: Db, bucket: BucketRow) {
  const at = now();
  await tx.run(
    'INSERT INTO buckets (id, account_id, name, current_amount, archived, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [
      bucket.id,
      bucket.accountId,
      bucket.name,
      bucket.balance,
      Number(bucket.archived),
      bucket.version,
      at,
      at,
    ],
  );
}

async function saveBucket(tx: Db, bucket: BucketRow) {
  await save(
    tx,
    'buckets',
    bucket.id,
    ['account_id', 'name', 'current_amount', 'archived'],
    [bucket.accountId, bucket.name, bucket.balance, Number(bucket.archived)],
  );
}

// `occurrence` links a movement to the recurring occurrence it records;
// `device` is the device that recorded it, null for the AUTO job.
async function writePosting(
  tx: Db,
  posting: Posting,
  device: string | null,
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
        description, reversal_of, recurring_id, occurrence_on, device_id,
        created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      device,
      at,
      at,
    ],
  );
}

const RECURRING_COLUMNS = [
  'name',
  'provider_account_id',
  'source_bucket_id',
  'destination_account_id',
  'destination_bucket_id',
  'transaction_amount',
  'category',
  'frequency',
  'day',
  'starts_on',
  'ends_on',
  'mode',
  'next_on',
];
const recurringValues = (recurring: RecurringRow): SqlValue[] => [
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
];

// The server deletes a recurring outright, so its id can be created again;
// here the deleted row is brought back with the new content.
async function insertRecurring(tx: Db, recurring: RecurringRow) {
  const at = now();
  await tx.run(
    `INSERT INTO recurring
       (id, ${RECURRING_COLUMNS.join(', ')}, version, created_at, updated_at)
     VALUES (?, ${RECURRING_COLUMNS.map(() => '?').join(', ')}, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET
       ${RECURRING_COLUMNS.map((column) => `${column} = excluded.${column}`).join(', ')},
       version = excluded.version, created_at = excluded.created_at,
       updated_at = excluded.updated_at, deleted_at = NULL`,
    [recurring.id, ...recurringValues(recurring), recurring.version, at, at],
  );
}

async function saveRecurring(tx: Db, recurring: RecurringRow) {
  await save(
    tx,
    'recurring',
    recurring.id,
    RECURRING_COLUMNS,
    recurringValues(recurring),
  );
}

async function writeRecorded(
  tx: Db,
  recorded: Recorded,
  device: string | null,
) {
  await writePosting(tx, recorded.posting, device, recorded.occurrence);
  await saveRecurring(tx, recorded.recurring);
}

// As for recurrings, a deleted goal's id can be created again.
async function insertGoal(tx: Db, goal: GoalRow) {
  const at = now();
  await tx.run(
    `INSERT INTO goals (id, bucket_id, goal_amount, goal_objective, version, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET bucket_id = excluded.bucket_id,
       goal_amount = excluded.goal_amount,
       goal_objective = excluded.goal_objective, version = excluded.version,
       created_at = excluded.created_at, updated_at = excluded.updated_at,
       completed_on = NULL, spent_transaction_id = NULL,
       deleted_at = NULL`,
    [goal.id, goal.bucketId, goal.amount, goal.objective, goal.version, at, at],
  );
}

// What completing or reopening a goal changed: the money first, if any moved.
async function writeCompletion(
  tx: Db,
  { goal, posting }: { goal: GoalRow; posting: Posting | null },
) {
  if (posting) await writePosting(tx, posting, await deviceId(tx));
  await save(
    tx,
    'goals',
    goal.id,
    ['completed_on', 'spent_transaction_id'],
    [goal.completedOn, goal.spentTransactionId],
  );
}

// The record a stale edit is answered with, as the server's create
// responses and RecurringResponse give it.
async function accountView(tx: Db, account: AccountRow) {
  return {
    id: account.id,
    userId: (await copyUser(tx)) ?? (await deviceId(tx)),
    name: account.name,
    currentAmount: toEuros(account.balance),
    type: account.type,
    version: account.version,
  };
}

async function bucketView(tx: Db, bucket: BucketRow) {
  return {
    id: bucket.id,
    userId: (await copyUser(tx)) ?? (await deviceId(tx)),
    accountId: bucket.accountId,
    name: bucket.name,
    currentAmount: toEuros(bucket.balance),
    version: bucket.version,
  };
}

const goalView = (goal: GoalRow) => ({
  id: goal.id,
  bucketId: goal.bucketId,
  goalAmount: toEuros(goal.amount),
  goalObjective: goal.objective,
  completedOn: goal.completedOn,
  spentTransactionId: goal.spentTransactionId,
  version: goal.version,
});

const recurringView = (recurring: RecurringRow) => ({
  ...listRecurring([recurring])[0],
  version: recurring.version,
});

// The client id a create names, or a new one.
const idFor = (input: { id?: string }) =>
  input.id == null ? uuidv7() : check(uuid(input.id));

// How the occurrence a confirm or skip names was handled, if it was.
async function handled(
  tx: Db,
  recurringId: string,
  on: unknown,
): Promise<Handled> {
  if (typeof on !== 'string') return null;
  const [recorded] = await tx.query(
    'SELECT 1 FROM transactions WHERE recurring_id = ? AND occurrence_on = ? AND deleted_at IS NULL',
    [recurringId, on],
  );
  if (recorded) return 'recorded';
  const [skipped] = await tx.query(
    'SELECT 1 FROM recurring_skips WHERE recurring_id = ? AND occurrence_on = ? AND deleted_at IS NULL',
    [recurringId, on],
  );
  return skipped ? 'skipped' : null;
}

export type LocalStore = DeviceStore & {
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
        const id = idFor(input);
        if (input.id != null) {
          const body = check(movementInput(input, today()));
          const [stored] = await tx.query<
            Omit<TransactionRow, 'from' | 'to'> &
              SideColumns & { recurringId: string | null }
          >(
            `SELECT ${TRANSACTION}, recurring_id AS recurringId FROM transactions WHERE id = ? AND deleted_at IS NULL`,
            [id],
          );
          // A reversal or a confirmed occurrence is never what a create made.
          // The category may have changed since, so it is not compared.
          const outcome = repeated(
            stored && withLegs(stored),
            (row) =>
              row.reversalOf === null &&
              row.recurringId === null &&
              sameSide(input.fromAccountId, input.fromBucketId, row.from) &&
              sameSide(input.toAccountId, input.toBucketId, row.to) &&
              row.amount === body.amount &&
              row.occurredAt === body.occurredAt &&
              row.description === body.description,
          );
          if (check(outcome) === 'repeat') return;
        }
        const places = await loadPlaces(tx);
        await writePosting(
          tx,
          check(record(input, places, today(), id)),
          await deviceId(tx),
        );
      }),

    updateTransaction: (id, body) =>
      inTransaction(async (tx) => {
        const [stored] = await loadTransactions(tx, 'AND id = ?', [id]);
        const category = check(recategorize(id, body, stored));
        await tx.run(
          'UPDATE transactions SET category = ?, updated_at = ? WHERE id = ? AND category <> ?',
          [category, now(), id, category],
        );
      }),

    reverseTransaction: (id, body = {}) =>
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
              body,
              original,
              reversals.length > 0,
              places,
              today(),
              uuidv7(),
            ),
          ),
          await deviceId(tx),
        );
      }),

    createAccount: (input) =>
      inTransaction(async (tx) => {
        const id = idFor(input);
        const made = check(createAccount(input, id, await newVersion(tx)));
        if (input.id != null) {
          const outcome = repeated(
            (await loadPlaces(tx)).accounts.get(id),
            (row) =>
              row.name === made.account.name &&
              row.balance === made.account.balance &&
              row.type === made.account.type,
          );
          if (check(outcome) === 'repeat') return;
        }
        await insertAccount(tx, made.account);
        await insertAdjustment(tx, made.adjustment);
      }),

    updateAccount: (id, body) =>
      inTransaction(async (tx) => {
        const places = await loadPlaces(tx);
        await saveAccount(
          tx,
          await checkFresh(updateAccount(id, body, places), () =>
            accountView(tx, places.accounts.get(id)!),
          ),
        );
      }),

    valuations: (accountId, from) =>
      inTransaction(async (tx) =>
        check(
          listValuations(
            accountId,
            from,
            await loadPlaces(tx),
            await loadValuations(tx, 'AND account_id = ?', [accountId]),
          ),
        ),
      ),

    createValuation: (accountId, body) =>
      inTransaction(async (tx) => {
        const sent = check(valuationInput(accountId, body, today()));
        const id = idFor(body);
        const places = await loadPlaces(tx);
        const input = check(valuedAccount(sent, places));
        // A repeat has the date the first send took, so it is checked before
        // the one-per-date rule.
        const stored =
          body.id == null ? undefined : await loadValuation(tx, id);
        if (stored) {
          const outcome = repeated(
            stored,
            (row) =>
              row.accountId === input.accountId &&
              row.value === input.value &&
              row.valuedAt === input.valuedAt &&
              sameLines(row.lines, input.lines),
          );
          if (check(outcome) === 'repeat') return valuationView(stored);
        }
        const row = check(
          recordValuation(
            input,
            places,
            await loadValuations(tx, 'AND account_id = ?', [input.accountId]),
            await loadTransactions(
              tx,
              'AND (provider_account_id = ? OR destination_account_id = ?) AND occurred_at > ?',
              [input.accountId, input.accountId, input.valuedAt],
            ),
            await assetIds(tx),
            id,
            await newVersion(tx),
          ),
        );
        const at = now();
        await tx.run(
          `INSERT INTO account_valuations
             (id, account_id, value, invested_money, valued_at, lines, version,
              created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            row.id,
            row.accountId,
            row.value,
            row.invested,
            row.valuedAt,
            linesText(row.lines),
            row.version,
            at,
            at,
          ],
        );
        return valuationView(row);
      }),

    updateValuation: (accountId, id, body) =>
      inTransaction(async (tx) => {
        const stored = await loadValuation(tx, id);
        const valuation = await checkFresh(
          updateValuation(accountId, id, body, stored, await assetIds(tx)),
          async () => valuationView(stored!),
        );
        await save(
          tx,
          'account_valuations',
          valuation.id,
          ['value', 'lines'],
          [valuation.value, linesText(valuation.lines)],
        );
      }),

    assets: () => inTransaction(async (tx) => listAssets(await loadAssets(tx))),

    createAsset: (input) =>
      inTransaction(async (tx) => {
        const id = idFor(input);
        const made = check(createAsset(input, id, await newVersion(tx)));
        const outcome = repeated(
          (await loadAssets(tx)).find((asset) => asset.id === id),
          (row) => row.name === made.name && row.assetClass === made.assetClass,
        );
        if (check(outcome) === 'repeat') return;
        const at = now();
        await tx.run(
          'INSERT INTO assets (id, name, asset_class, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
          [made.id, made.name, made.assetClass, made.version, at, at],
        );
      }),

    updateAsset: (id, body) =>
      inTransaction(async (tx) => {
        const stored = (await loadAssets(tx)).find((asset) => asset.id === id);
        const asset = await checkFresh(
          updateAsset(id, body, stored),
          async () => stored!,
        );
        await save(
          tx,
          'assets',
          asset.id,
          ['name', 'asset_class'],
          [asset.name, asset.assetClass],
        );
      }),

    years: () =>
      inTransaction(async (tx) => years({ days: await recordedDays(tx) })),

    yearFlow: (year) =>
      inTransaction(async (tx) => {
        const bounds = [`${year}-01-01`, `${year}-12-31`];
        return yearFlow(year, today(), {
          accounts: (await loadPlaces(tx)).accounts,
          movements: await loadTransactions(
            tx,
            `AND (occurred_at BETWEEN ? AND ? OR id IN (
               SELECT reversal_of FROM transactions
               WHERE deleted_at IS NULL AND occurred_at BETWEEN ? AND ?))`,
            [...bounds, ...bounds],
          ),
          valuations: await loadValuations(tx),
          days: await recordedDays(tx),
        });
      }),

    createBucket: (input) =>
      inTransaction(async (tx) => {
        const id = idFor(input);
        const places = await loadPlaces(tx);
        if (input.id != null) {
          const fields = check(bucketInput(input));
          const outcome = repeated(
            places.buckets.get(id),
            (row) =>
              row.accountId === fields.accountId &&
              row.name === fields.name &&
              row.balance === fields.balance,
          );
          if (check(outcome) === 'repeat') return { id };
        }
        const made = check(
          createBucket(input, places, id, await newVersion(tx)),
        );
        await insertBucket(tx, made.bucket);
        await insertAdjustment(tx, made.adjustment);
        return { id: made.bucket.id };
      }),

    updateBucket: (id, body) =>
      inTransaction(async (tx) => {
        const places = await loadPlaces(tx);
        const made = await checkFresh(updateBucket(id, body, places), () =>
          bucketView(tx, places.buckets.get(id)!),
        );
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
        const id = idFor(input);
        if (input.id != null) {
          const fields = check(goalInput(input));
          const outcome = repeated(
            await loadGoal(tx, id),
            (row) =>
              row.bucketId === fields.bucketId &&
              row.amount === fields.amount &&
              row.objective === fields.objective,
          );
          if (check(outcome) === 'repeat') return;
        }
        await insertGoal(
          tx,
          check(
            createGoal(input, await loadPlaces(tx), id, await newVersion(tx)),
          ),
        );
      }),

    updateGoal: (id, body) =>
      inTransaction(async (tx) => {
        const stored = await loadGoal(tx, id);
        const goal = await checkFresh(updateGoal(id, body, stored), async () =>
          goalView(stored!),
        );
        await save(
          tx,
          'goals',
          goal.id,
          ['goal_amount', 'goal_objective'],
          [goal.amount, goal.objective],
        );
      }),

    // Soft: the row keeps a deleted_at, so a later sync can pass it on. Its
    // photos go with it, as the service's cascade removes them; the expense
    // that completed it stays.
    deleteGoal: (id) =>
      inTransaction(async (tx) => {
        const goal = check(deleteGoal(id, await loadGoal(tx, id)));
        const at = now();
        await tx.run(
          'UPDATE goals SET deleted_at = ?, updated_at = ? WHERE id = ?',
          [at, at, goal.id],
        );
        await tx.run(
          'UPDATE goal_photos SET deleted_at = ?, updated_at = ? WHERE goal_id = ? AND deleted_at IS NULL',
          [at, at, goal.id],
        );
      }),

    completedGoals: () =>
      inTransaction(async (tx) => {
        const goals = await tx.query<GoalRow>(
          `SELECT ${GOAL} FROM goals WHERE completed_on IS NOT NULL AND deleted_at IS NULL
           ORDER BY completed_on DESC, id`,
        );
        const spent = await tx.query<{ id: string; amount: Cents }>(
          `SELECT t.id, t.transaction_amount AS amount
           FROM goals g JOIN transactions t ON t.id = g.spent_transaction_id
           WHERE t.deleted_at IS NULL AND NOT EXISTS (
             SELECT 1 FROM transactions r WHERE r.reversal_of = t.id AND r.deleted_at IS NULL)`,
        );
        const photos = new Map<string, string[]>();
        for (const { id, goalId } of await tx.query<PhotoRow>(
          'SELECT id, goal_id AS goalId FROM goal_photos WHERE deleted_at IS NULL ORDER BY created_at, id',
        ))
          photos.set(goalId, [...(photos.get(goalId) ?? []), id]);
        return listCompleted(
          goals,
          await loadPlaces(tx),
          new Map(spent.map((row) => [row.id, row.amount])),
          photos,
        );
      }),

    completeGoal: (id, body) =>
      inTransaction(async (tx) => {
        const expenseId = body.expense?.id;
        const taken =
          expenseId != null &&
          (await loadTransactions(tx, 'AND id = ?', [expenseId])).length > 0;
        const completed = check(
          completeGoal(
            id,
            body,
            await loadGoal(tx, id),
            taken,
            await loadPlaces(tx),
            today(),
            uuidv7(),
          ),
        );
        if (completed) await writeCompletion(tx, completed);
      }),

    reopenGoal: (id, body = {}) =>
      inTransaction(async (tx) => {
        const goal = await loadGoal(tx, id);
        const spentId = goal?.spentTransactionId ?? '';
        const [expense] = await loadTransactions(tx, 'AND id = ?', [spentId]);
        const reversals = await loadTransactions(tx, 'AND reversal_of = ?', [
          spentId,
        ]);
        const reopened = check(
          reopenGoal(
            id,
            body.on,
            goal,
            expense,
            reversals.length > 0,
            await loadPlaces(tx),
            today(),
            uuidv7(),
          ),
        );
        if (reopened) await writeCompletion(tx, reopened);
      }),

    // As for goals, a deleted photo's id can be created again.
    createGoalPhoto: (goalId, input) =>
      inTransaction(async (tx) => {
        const id = idFor(input);
        const [{ count }] = await tx.query<{ count: number }>(
          'SELECT COUNT(*) AS count FROM goal_photos WHERE goal_id = ? AND deleted_at IS NULL',
          [goalId],
        );
        const photo = check(
          createGoalPhoto(
            goalId,
            id,
            await loadGoal(tx, goalId),
            await loadPhoto(tx, id),
            count,
          ),
        );
        if (!photo) return;
        const at = now();
        await tx.run(
          `INSERT INTO goal_photos (id, goal_id, created_at, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET goal_id = excluded.goal_id,
             created_at = excluded.created_at, updated_at = excluded.updated_at,
             deleted_at = NULL`,
          [photo.id, photo.goalId, at, at],
        );
      }),

    deleteGoalPhoto: (goalId, photoId) =>
      inTransaction(async (tx) => {
        const photo = check(
          deleteGoalPhoto(
            goalId,
            photoId,
            await loadGoal(tx, goalId),
            await loadPhoto(tx, photoId),
          ),
        );
        const at = now();
        await tx.run(
          'UPDATE goal_photos SET deleted_at = ?, updated_at = ? WHERE id = ?',
          [at, at, photo.id],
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
        const id = idFor(body);
        if (body.id != null) {
          const input = check(recurringInput(body));
          // The name as written: the service keeps it so.
          const outcome = repeated(
            await loadRecurring(tx, id),
            (row) =>
              row.name === input.name &&
              sameSide(input.fromAccountId, input.fromBucketId, row.from) &&
              sameSide(input.toAccountId, input.toBucketId, row.to) &&
              row.amount === input.amount &&
              row.category === input.category &&
              row.frequency === input.frequency &&
              row.day === input.day &&
              row.startsOn === input.startsOn &&
              row.endsOn === input.endsOn &&
              row.mode === input.mode,
          );
          if (check(outcome) === 'repeat') return;
        }
        await insertRecurring(
          tx,
          check(
            createRecurring(
              body,
              await loadPlaces(tx),
              id,
              await newVersion(tx),
            ),
          ),
        );
      }),

    updateRecurring: (id, body) =>
      inTransaction(async (tx) => {
        const stored = await loadRecurring(tx, id);
        const updated = updateRecurring(
          id,
          body,
          stored,
          await loadPlaces(tx),
          today(),
        );
        await saveRecurring(
          tx,
          await checkFresh(updated, async () => recurringView(stored!)),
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
        const recorded = check(
          confirm(
            id,
            body,
            await loadRecurring(tx, id),
            await handled(tx, id, body.occurrenceOn),
            await loadPlaces(tx),
            today(),
            idFor(body),
          ),
        );
        if (recorded) await writeRecorded(tx, recorded, await deviceId(tx));
      }),

    skipOccurrence: (id, body = {}) =>
      inTransaction(async (tx) => {
        const skipped = check(
          skip(
            id,
            body,
            await loadRecurring(tx, id),
            await handled(tx, id, body.occurrenceOn),
            today(),
          ),
        );
        if (!skipped) return;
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
        for (const item of recorded) await writeRecorded(tx, item, null);
        return stuck;
      }),
  };
}
