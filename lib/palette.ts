// Colours resolve through CSS variables so each theme uses its own validated
// steps (see the --purpose-* and --place-* tokens in globals.css).

// Each list has eight base hues. Past eight, the hues repeat in two more tones,
// one toward the ink and one toward the card, so 24 items in a row stay
// distinct. The tones lean to --tone-deep and --tone-light (ink and card;
// swapped on the dark hero), so they follow the theme.
// An item's colour is its place in the list, so it matches on every screen.
const SLOTS = 8;
const TONES = 3;

function toned(token: string, index: number) {
  const slot = index % (SLOTS * TONES);
  const base = `var(--${token}-${(slot % SLOTS) + 1})`;
  const tone = Math.floor(slot / SLOTS);
  if (tone === 0) return base;
  return tone === 1
    ? `color-mix(in oklab, ${base} 62%, var(--tone-deep, var(--ink)))`
    : `color-mix(in oklab, ${base} 55%, var(--tone-light, var(--surface)))`;
}

// Purposes (buckets) carry identity: the validated categorical hues.
export const purposeColor = (index: number) => toned('purpose', index);
// Places (accounts) are containers: muted, ink-leaning hues.
export const placeColor = (index: number) => toned('place', index);
// Money without a purpose, and buckets folded into "N more".
export const OVERFLOW = 'var(--purpose-other)';
