import { afterEach, describe, expect, it, vi } from 'vitest';
import { uuidv7 } from '@/lib/local/schema';

const msOf = (id: string) => parseInt(id.replace(/-/g, '').slice(0, 12), 16);
const made = (count: number) => Array.from({ length: count }, uuidv7);

afterEach(() => vi.useRealTimers());

describe('uuidv7', () => {
  it('is a version 7, RFC 9562 variant UUID', () => {
    for (const id of made(100))
      expect(id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
  });

  it('starts with the time it was made', () => {
    const at = Date.UTC(3000, 0, 1);
    vi.useFakeTimers({ now: at });
    expect(msOf(uuidv7())).toBe(at);
  });

  it('sorts in the order ids were made, across milliseconds', () => {
    const ids: string[] = [];
    vi.useFakeTimers({ now: Date.UTC(3001, 0, 1) });
    for (let ms = 0; ms < 50; ms++) {
      ids.push(...made(3));
      vi.advanceTimersByTime(1);
    }
    expect([...ids].sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('sorts in the order ids were made within one millisecond', () => {
    vi.useFakeTimers({ now: Date.UTC(3002, 0, 1) });
    // More than the 12-bit counter holds, so the overflow is covered too.
    const ids = made(10_000);
    expect([...ids].sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
