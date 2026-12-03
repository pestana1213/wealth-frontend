import { describe, expect, it } from 'vitest';
import { day, money, moneyParts, parseAmount } from '@/lib/format';
import { dayLabel } from '@/lib/history';
import { setLanguage } from '@/lib/i18n';

// Intl may group with a (narrow) no-break space; compare with plain spaces.
const plain = (text: string) => text.replace(/\s/g, ' ');

describe('money', () => {
  it('formatsEurosTheEnglishWayByDefault', () => {
    expect(money(1234.5)).toBe('€1,234.50');
  });
  it('formatsEurosThePortugueseWayOnceSwitched', () => {
    setLanguage('pt');
    expect(plain(money(12345.5))).toBe('12 345,50 €');
  });
});

describe('moneyParts', () => {
  it('keepsAPrefixSymbolWithTheWholePart', () => {
    expect(moneyParts(1234.5)).toEqual({
      whole: '€1,234',
      cents: '.50',
      symbol: '',
    });
  });
  it('putsASuffixSymbolAfterTheCents', () => {
    setLanguage('pt');
    const parts = moneyParts(12.5);
    expect({ ...parts, symbol: plain(parts.symbol) }).toEqual({
      whole: '12',
      cents: ',50',
      symbol: ' €',
    });
  });
});

describe('day', () => {
  it('followsTheLanguage', () => {
    expect(day('2026-10-02')).toBe('2 Oct 2026');
    setLanguage('pt');
    // Engines differ on pt-PT short months ("2 de out. de 2026", "2/10/2026").
    expect(day('2026-10-02')).toBe(
      new Date(2026, 9, 2).toLocaleDateString('pt-PT', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
    );
  });
});

describe('dayLabel', () => {
  it('saysTodayInTheCurrentLanguage', () => {
    const today = new Date().toLocaleDateString('en-CA');
    expect(dayLabel(today)).toBe('Today');
    setLanguage('pt');
    expect(dayLabel(today)).toBe('Hoje');
  });
});

describe('parseAmount', () => {
  it.each([
    ['12.50', '12.50'],
    ['1,234.5', '1234.50'],
    ['1,234', '1234.00'],
    ['1,234,567', '1234567.00'],
    ['12,50', '12.50'],
    ['12,5', '12.50'],
    ['€ 7', '7.00'],
    ['0', ''],
    ['abc', ''],
  ])('readsEnglish %s as %s', (raw, expected) => {
    expect(parseAmount(raw)).toBe(expected);
  });
  it.each([
    ['12,50', '12.50'],
    ['1.234,5', '1234.50'],
    ['1 234,5', '1234.50'],
    ['1.234', '1234.00'],
    ['12.50', '12.50'],
    ['12.5', '12.50'],
    ['7 €', '7.00'],
    ['0,00', ''],
  ])('readsPortuguese %s as %s', (raw, expected) => {
    setLanguage('pt');
    expect(parseAmount(raw)).toBe(expected);
  });
});
