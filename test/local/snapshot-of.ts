import type { Db } from '@/lib/local/db';
import { linesOf } from '@/lib/local/lines';
import type { Snapshot } from '@/lib/local/snapshot';

/*
 * What GET /v1/snapshot would answer for the data in a local database: the
 * same records, amounts as text, no adjustment history. Lets a test build
 * data with LocalStore's rules (which the parity scenarios hold to the
 * server's) and pull it as if from a server.
 */

const text = (cents: number) => {
  const whole = Math.abs(cents);
  return `${cents < 0 ? '-' : ''}${Math.floor(whole / 100)}.${String(whole % 100).padStart(2, '0')}`;
};

const SIDES = `provider_account_id AS fromAccountId, source_bucket_id AS fromBucketId,
  destination_account_id AS toAccountId, destination_bucket_id AS toBucketId`;

export async function snapshotOf(db: Db): Promise<Snapshot> {
  const accounts = await db.query<{
    id: string;
    name: string;
    type: 'SAVINGS' | 'INVESTMENT';
    amount: number;
    version: number;
  }>(
    'SELECT id, name, type, current_amount AS amount, COALESCE(version, 0) AS version FROM accounts',
  );
  const buckets = await db.query<{
    id: string;
    accountId: string;
    name: string;
    amount: number;
    archived: number;
    version: number;
  }>(
    'SELECT id, account_id AS accountId, name, current_amount AS amount, archived, COALESCE(version, 0) AS version FROM buckets',
  );
  const goals = await db.query<{
    id: string;
    bucketId: string;
    amount: number;
    goalObjective: string | null;
    completedOn: string | null;
    spentTransactionId: string | null;
    version: number;
  }>(
    `SELECT id, bucket_id AS bucketId, goal_amount AS amount, goal_objective AS goalObjective,
       completed_on AS completedOn, spent_transaction_id AS spentTransactionId,
       COALESCE(version, 0) AS version FROM goals WHERE deleted_at IS NULL`,
  );
  const goalPhotos = await db.query<
    NonNullable<Snapshot['goalPhotos']>[number]
  >(
    'SELECT id, goal_id AS goalId, created_at AS createdAt FROM goal_photos WHERE deleted_at IS NULL ORDER BY created_at, id',
  );
  const transactions = await db.query<
    Omit<Snapshot['transactions'][number], 'transactionAmount'> & {
      amount: number;
    }
  >(
    `SELECT id, ${SIDES}, transaction_amount AS amount, type, category,
       occurred_at AS occurredAt, description, reversal_of AS reversalOf,
       recurring_id AS recurringId, occurrence_on AS occurrenceOn,
       device_id AS deviceId, created_at AS createdAt
     FROM transactions`,
  );
  const valuations = await db.query<{
    id: string;
    accountId: string;
    value: number;
    invested: number;
    valuedAt: string;
    lines: string | null;
    version: number;
  }>(
    'SELECT id, account_id AS accountId, value, invested_money AS invested, valued_at AS valuedAt, lines, COALESCE(version, 0) AS version FROM account_valuations',
  );
  const assets = await db.query<NonNullable<Snapshot['assets']>[number]>(
    'SELECT id, name, asset_class AS assetClass, COALESCE(version, 0) AS version FROM assets',
  );
  const recurring = await db.query<
    Omit<Snapshot['recurring'][number], 'transactionAmount' | 'type'> & {
      amount: number;
    }
  >(
    `SELECT id, name, ${SIDES}, transaction_amount AS amount, category,
       frequency, day, starts_on AS startsOn, ends_on AS endsOn, mode,
       next_on AS nextOn, COALESCE(version, 0) AS version
     FROM recurring WHERE deleted_at IS NULL`,
  );
  const skips = await db.query<Snapshot['skips'][number]>(
    'SELECT recurring_id AS recurringId, occurrence_on AS occurrenceOn FROM recurring_skips WHERE deleted_at IS NULL',
  );
  return {
    accounts: accounts.map(({ amount, ...row }) => ({
      ...row,
      currentAmount: text(amount),
    })),
    buckets: buckets.map(({ amount, archived, ...row }) => ({
      ...row,
      currentAmount: text(amount),
      archived: archived === 1,
    })),
    goals: goals.map(({ amount, ...row }) => ({
      ...row,
      goalAmount: text(amount),
    })),
    goalPhotos,
    transactions: transactions.map(({ amount, ...row }) => ({
      ...row,
      transactionAmount: text(amount),
    })),
    assets,
    valuations: valuations.map(({ value, invested, lines, ...row }) => ({
      ...row,
      lines: linesOf(lines).map((line) => ({
        assetId: line.assetId,
        value: text(line.value),
      })),
      value: text(value),
      investedMoney: text(invested),
    })),
    recurring: recurring.map(({ amount, ...row }) => ({
      ...row,
      transactionAmount: text(amount),
      type: !row.fromAccountId
        ? 'INCOME'
        : !row.toAccountId
          ? 'EXPENSE'
          : 'TRANSFER',
    })),
    skips,
  };
}
