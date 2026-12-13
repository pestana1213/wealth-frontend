import { ZERO } from '@/lib/local/money';
import {
  all,
  amount,
  name,
  optionalAmount,
  optionalName,
  optionalUuid,
  optionalVersion,
  uuid,
} from '@/lib/local/rules/input';
import {
  Refusal,
  stale,
  type Adjustment,
  type BucketRow,
  type Places,
  type Version,
} from '@/lib/local/rules/model';
import type { BucketUpdate } from '@/lib/types';

/*
 * A bucket is a share of one account's balance (wealth-service's bucket
 * actions). Its amount is set by hand when it opens and when corrected,
 * without a movement and without touching the account; each of those is an
 * adjustment. It cannot go below zero, moves to another account or is
 * archived only when empty, and once archived it is frozen.
 */

const set = (bucket: BucketRow, previous: BucketRow): Adjustment => ({
  target: { bucket: bucket.id },
  amount: bucket.balance,
  previous: previous.balance,
});

type BucketInput = { accountId: string; name: string; currentAmount?: string };

// A new bucket's fields, as the request's validation checks them.
export const bucketInput = (input: BucketInput) =>
  all({
    accountId: uuid(input.accountId),
    name: name(input.name),
    balance:
      input.currentAmount == null
        ? ZERO
        : amount(input.currentAmount, 'notNegative'),
  });

// POST /buckets
export function createBucket(
  input: BucketInput,
  places: Places,
  id: string,
  version: Version,
): { bucket: BucketRow; adjustment: Adjustment } | Refusal {
  const fields = bucketInput(input);
  if (fields instanceof Refusal) return fields;
  if (!places.accounts.has(fields.accountId))
    return new Refusal(404, 'accountNotFound');
  const bucket = { id, ...fields, archived: false, version };
  return {
    bucket,
    adjustment: set(bucket, { ...bucket, balance: ZERO }),
  };
}

// PATCH /buckets/{id}: omitted fields stay as they are. A new amount is a
// correction, not a movement.
export function updateBucket(
  bucketId: unknown,
  body: BucketUpdate,
  places: Places,
): { bucket: BucketRow; adjustment: Adjustment | null } | Refusal {
  const input = all({
    id: uuid(bucketId),
    accountId: optionalUuid(body.accountId),
    name: optionalName(body.name),
    balance: optionalAmount(body.currentAmount, 'notNegative'),
    version: optionalVersion(body.version),
  });
  if (input instanceof Refusal) return input;
  const bucket = places.buckets.get(input.id);
  if (!bucket) return new Refusal(404, 'bucketNotFound');
  if (stale(input.version, bucket.version)) return new Refusal(409, 'stale');
  if (bucket.archived) return new Refusal(409, 'bucketArchived');
  let next = bucket;
  if (input.accountId !== null && input.accountId !== bucket.accountId) {
    if (!places.accounts.has(input.accountId))
      return new Refusal(404, 'accountNotFound');
    // Its money is a share of the old account: moving it would move the
    // claim without the money.
    if (bucket.balance !== 0) return new Refusal(409, 'moveNotEmpty');
    next = { ...next, accountId: input.accountId };
  }
  if (input.name !== null) next = { ...next, name: input.name };
  if (input.balance === null) return { bucket: next, adjustment: null };
  next = { ...next, balance: input.balance };
  return { bucket: next, adjustment: set(next, bucket) };
}

// DELETE /buckets/{id}. The row stays, so the history can still name it.
// Archiving twice changes nothing: null.
export function archiveBucket(
  bucketId: unknown,
  places: Places,
): BucketRow | null | Refusal {
  const id = uuid(bucketId);
  if (id instanceof Refusal) return id;
  const bucket = places.buckets.get(id);
  if (!bucket) return new Refusal(404, 'bucketNotFound');
  if (bucket.balance !== 0) return new Refusal(409, 'archiveNotEmpty');
  return bucket.archived ? null : { ...bucket, archived: true };
}
