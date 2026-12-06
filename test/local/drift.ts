import type { Db } from '@/lib/local/db';

// Each account and bucket whose cached balance differs from its history: the
// sum of (amount - previous) over its balance_adjustments, plus the movements
// into it, minus the movements out of it.
const history = (column: string, into: string, out: string) => `
  (SELECT COALESCE(SUM(amount - previous_amount), 0) FROM balance_adjustments WHERE ${column} = o.id)
  + (SELECT COALESCE(SUM(transaction_amount), 0) FROM transactions WHERE ${into} = o.id)
  - (SELECT COALESCE(SUM(transaction_amount), 0) FROM transactions WHERE ${out} = o.id)`;

export const drift = (db: Db) =>
  db.query<{ id: string; cached: number; rebuilt: number }>(`
    SELECT * FROM (
      SELECT id, current_amount AS cached,
        ${history('account_id', 'destination_account_id', 'provider_account_id')} AS rebuilt
      FROM accounts o
      UNION ALL
      SELECT id, current_amount,
        ${history('bucket_id', 'destination_bucket_id', 'source_bucket_id')}
      FROM buckets o
    ) WHERE cached <> rebuilt`);
