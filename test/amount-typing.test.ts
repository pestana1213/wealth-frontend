import { describe, expect, it } from 'vitest';
import { amountSymbol, caretFor, parseAmount, typedAmount } from '@/lib/format';
import { setLanguage } from '@/lib/i18n';

// Intl may group with a (narrow) no-break space; compare with plain spaces.
const plain = (text: string) => text.replace(/\s/g, ' ');

describe('typedAmount in English', () => {
  it.each([
    ['', ''],
    ['7', '7'],
    ['007', '7'],
    ['1234', '1,234'],
    ['1234567', '1,234,567'],
    ['1,2345', '12,345'],
    ['1234.', '1,234.'],
    ['1234.5', '1,234.5'],
    ['1234.567', '1,234.56'],
    ['.5', '0.5'],
    // A comma typed last is the decimal mark the keypad had.
    ['12,', '12.'],
    ['1,234,', '1,234.'],
    // A deleted digit regroups, it does not become a decimal.
    ['12,34', '1,234'],
    ['1.2.3', '1.23'],
    ['€ 12a', '12'],
  ])('shows %j as %j', (raw, shown) => {
    expect(typedAmount(raw)).toBe(shown);
  });
  it('isReadBackByParseAmount', () => {
    expect(parseAmount(typedAmount('1234567.8'))).toBe('1234567.80');
  });
});

describe('typedAmount in Portuguese', () => {
  it.each([
    ['1234', '1234'],
    ['12345', '12 345'],
    ['12345,5', '12 345,5'],
    ['12.', '12,'],
    ['10,00', '10,00'],
    ['1234567,891', '1 234 567,89'],
  ])('shows %j as %j', (raw, shown) => {
    setLanguage('pt');
    expect(plain(typedAmount(raw))).toBe(shown);
  });
  it('isReadBackByParseAmount', () => {
    setLanguage('pt');
    expect(parseAmount(typedAmount('12345,5'))).toBe('12345.50');
  });
});

describe('amountSymbol', () => {
  it('goesBeforeTheNumberInEnglish', () => {
    expect(amountSymbol()).toEqual({ symbol: '€', before: true });
  });
  it('goesAfterTheNumberInPortuguese', () => {
    setLanguage('pt');
    expect(amountSymbol()).toEqual({ symbol: '€', before: false });
  });
});

describe('caretFor', () => {
  it('staysAtTheEndWhenTypingAtTheEnd', () => {
    expect(caretFor('1,2345', 6, '12,345')).toBe(6);
  });
  it('keepsItsPlaceAmongTheDigits', () => {
    // "1,2|34" after deleting a digit reads "12|34", shown "1,2|34".
    expect(caretFor('12,34', 2, '1,234')).toBe(3);
    // A 9 typed after the first digit of 1,234 regroups to 19,234.
    expect(caretFor('19,234', 2, '19,234')).toBe(2);
    expect(caretFor('1,9234', 3, '19,234')).toBe(2);
  });
  it('stepsPastTheDecimalMarkJustTyped', () => {
    expect(caretFor('12,', 3, '12.')).toBe(3);
  });
});

describe('amountForInput', () => {
  it('startsTheFieldGrouped', async () => {
    const { amountForInput } = await import('@/lib/format');
    expect(amountForInput(1234.5)).toBe('1,234.50');
    expect(amountForInput(0)).toBe('0.00');
    setLanguage('pt');
    expect(plain(amountForInput('12345.5'))).toBe('12 345,50');
  });
});
