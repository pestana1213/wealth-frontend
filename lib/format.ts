const currency = new Intl.NumberFormat('pt-PT', {
  style: 'currency',
  currency: 'EUR',
});
const compactCurrency = new Intl.NumberFormat('pt-PT', {
  style: 'currency',
  currency: 'EUR',
  notation: 'compact',
  maximumFractionDigits: 1,
});

export const money = (value: number | string) =>
  currency.format(Number(value) || 0);
export const compact = (value: number) => compactCurrency.format(value);
export const signed = (value: number) =>
  `${value < 0 ? '−' : '+'} ${money(Math.abs(value))}`;
export const percent = (part: number, whole: number) =>
  whole > 0 ? (Number(part) / Number(whole)) * 100 : 0;

// Splits a formatted amount so the cents can be drawn smaller.
export function moneyParts(value: number) {
  const text = money(value);
  const match = /^(.*?)([,.]\d{2})(\s?€)$/.exec(text);
  return match
    ? { whole: match[1], cents: match[2], symbol: match[3] }
    : { whole: text, cents: '', symbol: '' };
}

// API dates are plain yyyy-mm-dd; noon avoids timezone day shifts.
export const dateOf = (value: string) => new Date(`${value}T12:00:00`);
export const day = (value: string) =>
  dateOf(value).toLocaleDateString('pt-PT', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
export const monthYear = (value: string) =>
  dateOf(value).toLocaleDateString('pt-PT', {
    month: 'short',
    year: 'numeric',
  });
export const today = () => new Date().toLocaleDateString('en-CA');
export const yesterday = () => {
  const date = new Date();
  date.setDate(date.getDate() - 1);
  return date.toLocaleDateString('en-CA');
};

// Accepts "1 234,5" or "1234.50" and returns the decimal string the API wants.
export function parseAmount(raw: string): string {
  const clean = raw.replace(/\s|€/g, '');
  const normal = clean.includes(',')
    ? clean.replace(/\./g, '').replace(',', '.')
    : clean;
  const value = Number(normal);
  return Number.isFinite(value) && value > 0 ? value.toFixed(2) : '';
}

export const initial = (name?: string) =>
  (name || '?').trim().slice(0, 1).toUpperCase();
