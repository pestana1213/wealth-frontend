import { Refusal, type Leg } from '@/lib/local/rules/model';

/*
 * A create that names its own id (plan 3, S1), so a resent create lands once:
 * the same content again changes nothing, other content is refused with 409
 * (wealth-service's RepeatedCreate). A repeat is compared with the record as
 * it is now, as the service compares it.
 */

export function repeated<T>(
  existing: T | undefined,
  same: (row: T) => boolean,
): 'new' | 'repeat' | Refusal {
  if (existing === undefined) return 'new';
  return same(existing) ? 'repeat' : new Refusal(409, 'clientIdTaken');
}

// A request names an account or a bucket, while a stored side keeps the
// bucket's account too, so a bucket is compared alone (RepeatedCreate.sameSide).
export function sameSide(
  account: string | null,
  bucket: string | null,
  stored: Leg | null,
): boolean {
  if (bucket !== null)
    return account === null && bucket === (stored?.bucketId ?? null);
  return account === (stored?.accountId ?? null) && !stored?.bucketId;
}
