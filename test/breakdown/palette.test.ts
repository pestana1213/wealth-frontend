import { describe, expect, it } from 'vitest';
import { placeColor, purposeColor } from '@/lib/palette';

const first = (count: number, color: (index: number) => string) =>
  Array.from({ length: count }, (_, index) => color(index));

describe('palette', () => {
  it('givesTheFirst24BucketsDistinctColours', () => {
    expect(new Set(first(24, purposeColor)).size).toBe(24);
  });
  it('givesTheFirst24AccountsDistinctColours', () => {
    expect(new Set(first(24, placeColor)).size).toBe(24);
  });
  it('givesAnItemTheSameColourEveryTime', () => {
    expect(first(30, purposeColor)).toEqual(first(30, purposeColor));
    expect(purposeColor(11)).toBe(purposeColor(11));
  });
});
