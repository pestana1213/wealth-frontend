import { describe, expect, it } from 'vitest';
import { money } from '@/lib/format';

describe('money', () => {
  it('formats an amount in euros', () => {
    // Intl may group with a (narrow) no-break space, or not group at all.
    const text = money(1234.5).replace(/\s/g, ' ');
    expect(text).toMatch(/1 ?234/);
    expect(text).toContain('€');
  });
});
