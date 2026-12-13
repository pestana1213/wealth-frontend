// Small pure helpers behind the app's motion, kept apart so they can be tested.

// Which way a tab change moves: 1 to a tab further right in the dock, -1 to
// one further left, 0 when it stays or the tab is unknown.
export function tabDirection(
  order: readonly string[],
  from: string,
  to: string,
): -1 | 0 | 1 {
  const a = order.indexOf(from);
  const b = order.indexOf(to);
  if (a < 0 || b < 0 || a === b) return 0;
  return b > a ? 1 : -1;
}

// How far the sheet moves for a finger that moved `raw` px down. Down it
// follows the finger; up it gives a little and stops, as a sheet has nowhere
// to go above its top.
export function dragOffset(raw: number): number {
  if (raw >= 0) return raw;
  const limit = 16;
  return -limit * (1 - 1 / (1 + -raw / limit / 2));
}

export type DragSample = { y: number; t: number };

// Speed in px per ms over the last 100 ms of the drag; 0 if the finger rested.
export function flickVelocity(samples: DragSample[], now: number): number {
  const recent = samples.filter((sample) => now - sample.t <= 100);
  if (recent.length < 2) return 0;
  const first = recent[0];
  const last = recent[recent.length - 1];
  const time = last.t - first.t;
  return time > 0 ? (last.y - first.y) / time : 0;
}

// On release: close past a third of the sheet (at most 140 px), or on a fast
// flick down; a flick back up always keeps it open.
export function sheetRelease({
  dy,
  velocity,
  height,
}: {
  dy: number;
  velocity: number;
  height: number;
}): 'close' | 'stay' {
  if (velocity <= -0.3) return 'stay';
  if (velocity >= 0.5 && dy > 12) return 'close';
  return dy > Math.min(140, height / 3) ? 'close' : 'stay';
}
