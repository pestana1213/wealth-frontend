import type { Movement as MovementBody } from '@/lib/movement';
import type { Category, TransactionUpdate } from '@/lib/types';
import { minus, plus } from '@/lib/local/money';
import {
  all,
  amount,
  category,
  note,
  optionalUuid,
  pastOrPresent,
  uuid,
} from '@/lib/local/rules/input';
import {
  Refusal,
  type AccountRow,
  type BucketRow,
  type Leg,
  type Places,
  type TransactionRow,
} from '@/lib/local/rules/model';

/*
 * The only place that moves money, ported from wealth-service's
 * CreateTransactionAction and Ledger. An account may go below zero; a bucket
 * may not. A movement inside one account moves only its buckets, and one from
 * a bucket to itself is refused.
 */

// A movement waiting to be posted, both sides resolved to an account and an
// optional bucket. Only a reversal sets reversalOf.
export type Movement = Omit<TransactionRow, 'id' | 'type'>;

// What posting writes: the new balances and the history row.
export type Posting = {
  accounts: AccountRow[];
  buckets: BucketRow[];
  transaction: TransactionRow;
};

export type Side = { account: string } | { bucket: string } | null;

function side(accountId: unknown, bucketId: unknown): Side | Refusal {
  const account = optionalUuid(accountId);
  if (account instanceof Refusal) return account;
  const bucket = optionalUuid(bucketId);
  if (bucket instanceof Refusal) return bucket;
  if (account && bucket) return new Refusal(400, 'accountOrBucket');
  return account ? { account } : bucket ? { bucket } : null;
}

// A bucket side is found in the account it is in now. Archived buckets are
// found too; posting refuses them.
function leg(side: Side, places: Places): Leg | null | Refusal {
  if (!side) return null;
  if ('account' in side) return { accountId: side.account, bucketId: null };
  const bucket = places.buckets.get(side.bucket);
  return bucket
    ? { accountId: bucket.accountId, bucketId: bucket.id }
    : new Refusal(400, 'bucketNotFound');
}

// A movement's fields, as the request's validation checks them.
export const movementInput = (body: MovementBody, today: string) =>
  all({
    from: side(body.fromAccountId, body.fromBucketId),
    to: side(body.toAccountId, body.toBucketId),
    amount: amount(body.transactionAmount, 'positive'),
    category: category(body.category),
    occurredAt: pastOrPresent(body.occurredAt, today),
    description: note(body.description),
  });

// POST /transactions: the body checked, its sides resolved, then posted.
export function record(
  body: MovementBody,
  places: Places,
  today: string,
  id: string,
): Posting | Refusal {
  const input = movementInput(body, today);
  if (input instanceof Refusal) return input;
  const from = leg(input.from, places);
  if (from instanceof Refusal) return from;
  const to = leg(input.to, places);
  if (to instanceof Refusal) return to;
  return post({ ...input, from, to, reversalOf: null }, places, id);
}

// PATCH /transactions/{id}: the category a recorded movement gets. It moves
// no money, so nothing is posted, and any movement can change.
export function recategorize(
  id: unknown,
  body: TransactionUpdate,
  stored: TransactionRow | undefined,
): Category | Refusal {
  const input = all({ id: uuid(id), category: category(body.category) });
  if (input instanceof Refusal) return input;
  return stored ? input.category : new Refusal(404, 'transactionNotFound');
}

type End = { account: AccountRow; bucket: BucketRow | null };

// The rows a side names, if it can take a movement.
function endOf(leg: Leg | null, places: Places): End | null | Refusal {
  if (!leg) return null;
  const account = places.accounts.get(leg.accountId);
  if (!account) return new Refusal(400, 'accountNotFound');
  if (leg.bucketId === null) return { account, bucket: null };
  const bucket = places.buckets.get(leg.bucketId);
  if (!bucket || bucket.archived) return new Refusal(400, 'bucketNotFound');
  return { account, bucket };
}

export function post(
  movement: Movement,
  places: Places,
  id: string,
): Posting | Refusal {
  const { from, to, amount } = movement;
  if (!from && !to) return new Refusal(400, 'noSides');
  if (
    from &&
    to &&
    from.accountId === to.accountId &&
    from.bucketId === to.bucketId
  )
    return new Refusal(400, 'sameSides');

  const source = endOf(from, places);
  if (source instanceof Refusal) return source;
  const destination = endOf(to, places);
  if (destination instanceof Refusal) return destination;
  // A side resolved earlier from a bucket that has moved since.
  if (
    [source, destination].some(
      (end) => end?.bucket && end.bucket.accountId !== end.account.id,
    )
  )
    return new Refusal(409, 'bucketElsewhere');

  const accounts: AccountRow[] = [];
  if (source?.account.id !== destination?.account.id) {
    if (source)
      accounts.push({
        ...source.account,
        balance: minus(source.account.balance, amount),
      });
    if (destination)
      accounts.push({
        ...destination.account,
        balance: plus(destination.account.balance, amount),
      });
  }

  const buckets: BucketRow[] = [];
  if (source?.bucket?.id !== destination?.bucket?.id) {
    if (source?.bucket) {
      const left = minus(source.bucket.balance, amount);
      if (left < 0) return new Refusal(400, 'bucketBelowZero');
      buckets.push({ ...source.bucket, balance: left });
    }
    if (destination?.bucket)
      buckets.push({
        ...destination.bucket,
        balance: plus(destination.bucket.balance, amount),
      });
  }

  const type = !from ? 'INCOME' : !to ? 'EXPENSE' : 'TRANSFER';
  return { accounts, buckets, transaction: { ...movement, id, type } };
}
