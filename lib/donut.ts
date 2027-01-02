/*
 * The shapes of a ring chart as SVG paths, in absolute coordinates so that
 * lib/share-image.ts can paint the same ones. Angles run clockwise from the
 * top, in radians.
 */

export type Ring = { cx: number; cy: number; outer: number; inner: number };

const TURN = Math.PI * 2;
const GAP = 2; // between two slices, in pixels

const at = ({ cx, cy }: Ring, radius: number, angle: number) =>
  `${(cx + radius * Math.sin(angle)).toFixed(2)},${(cy - radius * Math.cos(angle)).toFixed(2)}`;

// A slice from `start` to `end`. An arc cannot end where it starts, so a
// whole turn is two halves.
function slice(ring: Ring, start: number, end: number, gap: number): string {
  if (end - start >= TURN - 1e-6)
    return [
      slice(ring, start, start + Math.PI, 0),
      slice(ring, start + Math.PI, start + TURN, 0),
    ].join('');
  // The gap is as wide inside as outside, and leaves a thin slice in sight.
  const pad = (radius: number) =>
    Math.min(gap / 2 / radius, (end - start) * 0.3);
  const [o1, o2] = [start + pad(ring.outer), end - pad(ring.outer)];
  const [i1, i2] = [start + pad(ring.inner), end - pad(ring.inner)];
  const large = o2 - o1 > Math.PI ? 1 : 0;
  return (
    `M${at(ring, ring.outer, o1)}` +
    `A${ring.outer},${ring.outer} 0 ${large} 1 ${at(ring, ring.outer, o2)}` +
    `L${at(ring, ring.inner, i2)}` +
    `A${ring.inner},${ring.inner} 0 ${large} 0 ${at(ring, ring.inner, i1)}Z`
  );
}

const STRIPE = 0.055; // as wide as the space after it

// The slice in stripes, for what is there but not accounted for.
function striped(ring: Ring, start: number, end: number): string {
  const count = Math.max(1, Math.round((end - start) / (STRIPE * 2)));
  const step = (end - start) / count;
  return Array.from({ length: count }, (_, index) => {
    const middle = start + (index + 0.5) * step;
    return slice(ring, middle - step / 4, middle + step / 4, 0);
  }).join('');
}

// One path per part, in order. A part of nothing is an empty path.
export function ringPaths(
  ring: Ring,
  parts: readonly { amount: number; hatched?: boolean }[],
): string[] {
  const total = parts.reduce((sum, part) => sum + part.amount, 0);
  let angle = 0;
  return parts.map(({ amount, hatched }) => {
    if (total <= 0 || amount <= 0) return '';
    const start = angle;
    angle += (amount / total) * TURN;
    return hatched
      ? striped(ring, start, angle)
      : slice(ring, start, angle, GAP);
  });
}
