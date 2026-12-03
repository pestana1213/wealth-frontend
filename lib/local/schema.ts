let lastMs = 0;
let counter = 0;

// A UUIDv7 (RFC 9562): 48 bits of Unix milliseconds, then a 12-bit counter
// that restarts at a random value each millisecond, then 62 random bits. The
// counter keeps ids made in the same millisecond in the order they were made;
// when it runs out, the id borrows the next millisecond.
export function uuidv7(): string {
  const now = Date.now();
  if (now > lastMs) {
    lastMs = now;
    counter = Math.floor(Math.random() * 0x800);
  } else if (++counter > 0xfff) {
    lastMs += 1;
    counter = 0;
  }

  const bytes = crypto.getRandomValues(new Uint8Array(16));
  for (let i = 5, ms = lastMs; i >= 0; i--, ms = Math.floor(ms / 256))
    bytes[i] = ms % 256;
  bytes[6] = 0x70 | (counter >> 8);
  bytes[7] = counter & 0xff;
  bytes[8] = 0x80 | (bytes[8] & 0x3f);

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(
    '',
  );
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
