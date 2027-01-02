// A small seeded generator (mulberry32), so a failing seed can be replayed.
export function generator(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const below = (n: number) => Math.floor(next() * n);
  return {
    below,
    pick: <T>(items: T[]) => items[below(items.length)],
    amount: (max: number) => (below(max * 100) / 100 + 0.01).toFixed(2),
  };
}
