import { uuid } from '@/lib/local/rules/input';
import { post, type Posting } from '@/lib/local/rules/ledger';
import {
  Refusal,
  type Places,
  type TransactionRow,
} from '@/lib/local/rules/model';

/*
 * Undoes a movement by posting its mirror, dated today, so the history keeps
 * both the mistake and the correction (wealth-service's
 * ReverseTransactionAction). A movement is reversed at most once, and a
 * reversal never.
 */
export function reverse(
  transactionId: unknown,
  original: TransactionRow | undefined,
  reversed: boolean,
  places: Places,
  today: string,
  id: string,
): Posting | Refusal {
  const checked = uuid(transactionId);
  if (checked instanceof Refusal) return checked;
  if (!original) return new Refusal(404, 'transactionNotFound');
  if (original.reversalOf !== null)
    return new Refusal(409, 'reversalOfReversal');
  if (reversed) return new Refusal(409, 'alreadyReversed');
  // The mirror must touch the same buckets in the same accounts. A bucket
  // archived or moved since makes that impossible for good.
  for (const leg of [original.from, original.to]) {
    if (!leg?.bucketId) continue;
    const bucket = places.buckets.get(leg.bucketId);
    if (!bucket || bucket.archived)
      return new Refusal(409, 'reversalBucketArchived');
    if (bucket.accountId !== leg.accountId)
      return new Refusal(409, 'reversalBucketMoved');
  }
  return post(
    {
      from: original.to,
      to: original.from,
      amount: original.amount,
      category: original.category,
      occurredAt: today,
      description: `Reversal of ${original.id}`,
      reversalOf: original.id,
    },
    places,
    id,
  );
}
