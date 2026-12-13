import { describe, expect, it } from 'vitest';
import type { Segment } from '@/components/parts';
import { foldSegments } from '@/lib/breakdown';

const bucket = (id: string, amount: number): Segment => ({
  id,
  name: id,
  amount,
  color: `c-${id}`,
});
const free = (amount: number): Segment => ({
  id: 'free',
  name: 'Unallocated',
  amount,
  color: 'grey',
  hatched: true,
});

describe('foldSegments', () => {
  it('keepsTheBiggestAndFoldsTheRestIntoOne', () => {
    const items = Array.from({ length: 20 }, (_, index) =>
      bucket(`b${index}`, 100 + index),
    );
    const folded = foldSegments([...items, free(500)], 5);
    expect(folded.map((item) => item.id)).toEqual([
      'b19',
      'b18',
      'b17',
      'b16',
      'b15',
      'more',
      'free',
    ]);
    const more = folded[5];
    expect(more.amount).toBe(
      items.slice(0, 15).reduce((sum, item) => sum + item.amount, 0),
    );
    expect(more.folded).toBe(15);
    expect(more.colors).toHaveLength(15);
  });
  it('foldsNothingWhenOnlyOneWouldBeFolded', () => {
    const items = Array.from({ length: 6 }, (_, index) =>
      bucket(`b${index}`, 10),
    );
    expect(foldSegments(items, 5).map((item) => item.id)).toEqual(
      items.map((item) => item.id),
    );
  });
  it('dropsEmptyItemsAndKeepsOrderOfEqualAmounts', () => {
    const folded = foldSegments(
      [bucket('a', 5), bucket('zero', 0), bucket('b', 5), free(0)],
      5,
    );
    expect(folded.map((item) => item.id)).toEqual(['a', 'b']);
  });
  it('returnsNothingForNothing', () => {
    expect(foldSegments([], 5)).toEqual([]);
  });
});
