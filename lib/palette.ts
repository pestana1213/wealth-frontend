// Colours resolve through CSS variables so each theme uses its own validated
// steps (see the --purpose-* and --place-* tokens in globals.css).

// Purposes (buckets) carry identity, so they get the validated categorical
// order. A ninth bucket folds into neutral rather than generating a new hue.
const PURPOSE_SLOTS = 8;
// Places (accounts) are containers, so they stay in one ink hue.
const PLACE_SLOTS = 4;
export const OVERFLOW = 'var(--purpose-other)';

export const purposeColor = (index: number) =>
  index < PURPOSE_SLOTS ? `var(--purpose-${index + 1})` : OVERFLOW;
export const placeColor = (index: number) =>
  `var(--place-${(index % PLACE_SLOTS) + 1})`;
