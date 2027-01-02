import type { LineRow } from '@/lib/local/rules/model';

/*
 * A valuation's lines as account_valuations.lines keeps them: JSON text with
 * the values in cents, or null for none. Always in one order, largest first
 * and then by asset, so two equal breakdowns are the same text.
 */

export const ordered = (lines: readonly LineRow[]): LineRow[] =>
  lines
    .map(({ assetId, value }) => ({ assetId, value }))
    .sort((a, b) => b.value - a.value || (a.assetId < b.assetId ? -1 : 1));

export const linesText = (lines: readonly LineRow[]): string | null =>
  lines.length ? JSON.stringify(ordered(lines)) : null;

export const linesOf = (text: string | null): LineRow[] =>
  text === null ? [] : (JSON.parse(text) as LineRow[]);
