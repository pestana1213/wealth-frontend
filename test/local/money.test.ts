import { describe, expect, it } from 'vitest';
import { parseCents, toEuros, type Cents } from '@/lib/local/money';

describe('parseCents', () => {
  it.each([
    ['0', 0],
    ['12', 1200],
    ['12.5', 1250],
    ['12.50', 1250],
    ['1.', 100],
    ['.5', 50],
    ['+3.40', 340],
    ['-3.40', -340],
    ['-0.00', 0],
    ['0.07', 7],
    ['90071992547409.91', 9007199254740991],
  ])('reads %s as %i cents', (text, cents) => {
    expect(parseCents(text)).toBe(cents);
  });

  it.each([
    '1.001',
    '1.100',
    '',
    '.',
    '-',
    '1,5',
    '1e3',
    ' 1',
    'abc',
    '90071992547409.92',
    '12345678901234567',
  ])('refuses %j', (text) => {
    expect(parseCents(text)).toBeNull();
  });

  it('refuses what is not a string', () => {
    expect(parseCents(12)).toBeNull();
    expect(parseCents(null)).toBeNull();
  });
});

it('gives euros as JSON gives the service decimals', () => {
  expect(toEuros(16550 as Cents)).toBe(JSON.parse('165.50'));
  expect(toEuros(-4000 as Cents)).toBe(-40);
  expect(toEuros(7 as Cents)).toBe(0.07);
});
