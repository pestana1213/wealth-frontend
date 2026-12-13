import { t } from '@/lib/i18n';
import { OVERFLOW } from '@/lib/palette';

// One slice of money in a bar or legend. Hatched is money with no purpose.
export type Segment = {
  id: string;
  name: string;
  amount: number;
  color: string;
  hatched?: boolean;
  // Only on the "N more" entry: how many it holds and their colours.
  folded?: number;
  colors?: string[];
};

export const MORE_ID = 'more';

// The biggest `keep` slices, then the rest as one "N more" entry, then the
// hatched slices. Empty slices are dropped. One leftover is shown as itself:
// "1 more" would take the same room.
export function foldSegments(segments: Segment[], keep: number): Segment[] {
  const drawn = segments.filter((item) => item.amount > 0);
  const plain = drawn
    .filter((item) => !item.hatched)
    .sort((a, b) => b.amount - a.amount);
  const hatched = drawn.filter((item) => item.hatched);
  if (plain.length <= keep + 1) return [...plain, ...hatched];
  const rest = plain.slice(keep);
  const more: Segment = {
    id: MORE_ID,
    name: t().parts.more(rest.length),
    amount: rest.reduce((sum, item) => sum + item.amount, 0),
    color: OVERFLOW,
    folded: rest.length,
    colors: rest.map((item) => item.color),
  };
  return [...plain.slice(0, keep), more, ...hatched];
}
