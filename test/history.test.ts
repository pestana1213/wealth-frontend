import { describe, expect, it } from 'vitest';
import {
  dayHeading,
  dayNet,
  monthComplete,
  monthTotals,
  recordedElsewhere,
  search,
} from '@/lib/history';
import { t } from '@/lib/i18n';
import type { MovementType, Transaction } from '@/lib/types';

const movement = (
  type: MovementType,
  amount: number,
  occurredAt = '2026-12-13',
  deviceId: string | null = null,
): Transaction => ({
  transactionId: `${type}-${amount}-${occurredAt}`,
  source: null,
  destination: null,
  transactionAmount: amount,
  type,
  category: 'OTHER',
  occurredAt,
  description: null,
  deviceId,
});

const today = new Date(2026, 11, 13);

describe('dayNet', () => {
  it('isIncomeMinusExpensesAndLeavesTransfersOut', () => {
    expect(
      dayNet([
        movement('INCOME', 50),
        movement('EXPENSE', 12.5),
        movement('TRANSFER', 1000),
        movement('EXPENSE', 2.5),
      ]),
    ).toBe(35);
  });
  it('isZeroForADayOfOnlyTransfers', () => {
    expect(dayNet([movement('TRANSFER', 5)])).toBe(0);
  });
});

describe('dayHeading', () => {
  it('givesTheDateNextToTodayAndYesterday', () => {
    expect(dayHeading('2026-12-13', today)).toEqual({
      title: 'Today',
      detail: 'Sunday 13 December',
    });
    expect(dayHeading('2026-12-12', today).title).toBe('Yesterday');
    expect(dayHeading('2026-12-12', today).detail).toBe('Saturday 12 December');
  });
  it('givesTheWeekdayNextToAnOlderDate', () => {
    expect(dayHeading('2026-10-02', today)).toEqual({
      title: '2 October',
      detail: 'Friday',
    });
    expect(dayHeading('2025-10-02', today)).toEqual({
      title: '2 October 2025',
      detail: 'Thursday',
    });
  });
});

describe('monthTotals', () => {
  it('countsOnlyTheCurrentMonth', () => {
    const sum = monthTotals(
      [
        movement('INCOME', 250),
        movement('EXPENSE', 70, '2026-12-01'),
        movement('TRANSFER', 30, '2026-12-05'),
        movement('INCOME', 999, '2026-11-30'),
        movement('EXPENSE', 999, '2025-12-13'),
      ],
      today,
    );
    expect(sum).toEqual({ income: 250, expense: 70, transfer: 30, count: 3 });
  });
});

describe('monthComplete', () => {
  it('isCompleteOnceAnOlderMovementIsLoadedOrTheHistoryEnds', () => {
    const december = [
      movement('INCOME', 1),
      movement('EXPENSE', 1, '2026-12-01'),
    ];
    expect(monthComplete(december, today, true)).toBe(false);
    expect(monthComplete(december, today, false)).toBe(true);
    expect(
      monthComplete(
        [...december, movement('EXPENSE', 1, '2026-11-30')],
        today,
        true,
      ),
    ).toBe(true);
  });
});

describe('recordedElsewhere', () => {
  it('saysOnlyWhenAnotherDeviceRecordedIt', () => {
    expect(
      recordedElsewhere(movement('INCOME', 1, '2026-12-13', 'd1'), 'd1'),
    ).toBe('');
    expect(
      recordedElsewhere(movement('INCOME', 1, '2026-12-13', 'd2'), 'd1'),
    ).toBe(t().history.anotherDevice);
    expect(
      recordedElsewhere(movement('INCOME', 1, '2026-12-13', null), 'd1'),
    ).toBe('');
    expect(
      recordedElsewhere(movement('INCOME', 1, '2026-12-13', 'd2'), null),
    ).toBe('');
  });
});

describe('search', () => {
  it('findsAMovementByTheCategoryNameOnScreen', () => {
    const items = [
      { ...movement('EXPENSE', 1), category: 'TRANSIT' },
      { ...movement('EXPENSE', 2), category: 'FUEL' },
    ];
    expect(search(items, 'public tr', '')).toEqual([items[0]]);
    expect(search(items, 'transit', '')).toEqual([]);
  });
});
