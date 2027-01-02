import { expect, it } from 'vitest';
import { ringPaths } from '@/lib/donut';

const RING = { cx: 100, cy: 100, outer: 90, inner: 60 };
const shapes = (path: string) => path.match(/M[^Z]+Z/g) ?? [];
// Where each shape starts on the outer edge, in degrees from the top.
const starts = (path: string) =>
  shapes(path).map((shape) => {
    const [x, y] = shape.slice(1).split('A')[0].split(',').map(Number);
    return ((Math.atan2(x - RING.cx, RING.cy - y) * 180) / Math.PI + 360) % 360;
  });

it('goesRoundFromTheTopInOrder', () => {
  const paths = ringPaths(RING, [{ amount: 1 }, { amount: 1 }, { amount: 2 }]);
  expect(paths.map((path) => Math.round(starts(path)[0] / 10) * 10)).toEqual([
    0, 90, 180,
  ]);
  for (const path of paths) expect(shapes(path)).toHaveLength(1);
});

it('drawsAWholeRingForOnePart', () => {
  const [path] = ringPaths(RING, [{ amount: 5 }]);
  expect(shapes(path)).toHaveLength(2);
  expect(path).not.toContain('NaN');
});

it('keepsAThinPartInSightAndLeavesOutNothing', () => {
  const [, thin, none] = ringPaths(RING, [
    { amount: 100_000 },
    { amount: 1 },
    { amount: 0 },
  ]);
  expect(shapes(thin)).toHaveLength(1);
  expect(none).toBe('');
  expect(ringPaths(RING, [{ amount: 0 }])).toEqual(['']);
});

it('stripesWhatIsHatchedWithinItsOwnPart', () => {
  const [, hatched] = ringPaths(RING, [
    { amount: 3 },
    { amount: 1, hatched: true },
  ]);
  const at = starts(hatched);
  expect(at.length).toBeGreaterThan(5);
  for (const angle of at) expect(angle).toBeGreaterThan(270);
});
