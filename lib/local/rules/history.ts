import { toEuros } from '@/lib/local/money';
import type { Leg, Places, TransactionRow } from '@/lib/local/rules/model';
import type { MovementEnd, Transaction, TransactionPage } from '@/lib/types';

// GET /transactions, as wealth-service's ListTransactions answers it: ten at
// a time, by date, newest first, and the later recorded first on one date.
export const PAGE_SIZE = 10;

export function historyPage(
  rows: TransactionRow[],
  total: number,
  page: number,
  places: Places,
): TransactionPage {
  return {
    content: rows.map((row) => historyItem(row, places)),
    page,
    size: PAGE_SIZE,
    totalElements: total,
    totalPages: Math.ceil(total / PAGE_SIZE),
  };
}

// Each side is shown as its bucket when it has one, else as its account.
function historyItem(row: TransactionRow, places: Places): Transaction {
  const end = (leg: Leg | null): MovementEnd | null => {
    if (!leg) return null;
    if (leg.bucketId !== null) {
      const bucket = places.buckets.get(leg.bucketId);
      if (!bucket) throw new Error(`Missing bucket ${leg.bucketId}`);
      return { id: bucket.id, name: bucket.name, type: 'BUCKET' };
    }
    const account = places.accounts.get(leg.accountId);
    if (!account) throw new Error(`Missing account ${leg.accountId}`);
    return { id: account.id, name: account.name, type: 'ACCOUNT' };
  };
  return {
    transactionId: row.id,
    source: end(row.from),
    destination: end(row.to),
    transactionAmount: toEuros(row.amount),
    type: row.type,
    category: row.category,
    occurredAt: row.occurredAt,
    description: row.description,
    reversalOf: row.reversalOf,
    deviceId: row.deviceId ?? null,
  };
}
