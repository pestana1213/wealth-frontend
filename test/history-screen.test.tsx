import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HistoryScreen } from '@/components/screens';
import { t } from '@/lib/i18n';
import type { MovementType, Transaction } from '@/lib/types';
import type { Wealth } from '@/lib/use-wealth';

// The History tab over a fake Wealth: only what the list reads.

const pad = (value: number) => String(value).padStart(2, '0');
const now = new Date();
const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

const movement = (
  index: number,
  type: MovementType,
  amount: number,
  extra: Partial<Transaction> = {},
): Transaction => ({
  transactionId: `t${index}`,
  source: { id: 'a1', name: 'Everyday', type: 'ACCOUNT' },
  destination: null,
  transactionAmount: amount,
  type,
  category: 'OTHER',
  occurredAt: today,
  description: `Movement ${index}`,
  deviceId: 'd-this',
  ...extra,
});

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

function mount(transactions: Transaction[], more = false) {
  const w = {
    transactions,
    historyTotal: transactions.length,
    hasMoreHistory: more,
    historyLoading: false,
    historyMoreError: '',
    historyError: '',
    loadMoreHistory: vi.fn(async () => {}),
    loaded: { history: true, recurring: true, valuations: true },
    want: () => () => {},
    recurring: [],
    due: [],
    device: 'd-this',
    summary: { accountOf: () => undefined },
  } as unknown as Wealth;
  act(() =>
    root.render(<HistoryScreen w={w} open={vi.fn()} go={vi.fn()} view="" />),
  );
}

const rows = () => host.querySelectorAll('.tx');
const button = (text: string) =>
  [...host.querySelectorAll('button')].find(
    (item) => item.textContent?.trim() === text,
  )!;
const type = (value: string) => {
  const input = host.querySelector<HTMLInputElement>('input[type=search]')!;
  act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const cards = () =>
  [...host.querySelectorAll('.totals > div')].map((item) => item.textContent);
const month = () => now.toLocaleDateString('en-GB', { month: 'long' });

it('rendersOnlyTheFirstPageOfALongHistory', () => {
  mount(
    Array.from({ length: 5000 }, (_, index) => movement(index, 'EXPENSE', 1)),
  );
  expect(rows().length).toBe(50);
  act(() => button(t().historyScreen.showMore).click());
  expect(rows().length).toBe(100);
});

it('headsEachDayWithItsDateAndNet', () => {
  mount([
    movement(1, 'INCOME', 50),
    movement(2, 'EXPENSE', 12.5),
    movement(3, 'TRANSFER', 1000),
  ]);
  const head = host.querySelector('.day-head')!;
  expect(head.textContent).toContain('Today');
  expect(head.textContent).toContain(
    now.toLocaleDateString('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    }),
  );
  expect(head.querySelector('.day-net')!.textContent).toBe('+€37.50');
});

it('saysThePeriodOfTheTotalsAndFollowsTheFilterAndSearch', () => {
  mount([
    movement(1, 'INCOME', 250, { description: 'Salary' }),
    movement(2, 'EXPENSE', 70, { description: 'Lunch' }),
    movement(3, 'TRANSFER', 30, { description: 'Savings' }),
  ]);
  expect(cards()).toEqual([
    `${t().historyScreen.incomeIn(month())}+€250.00`,
    `${t().historyScreen.expensesIn(month())}−€70.00`,
  ]);
  type('lunch');
  expect(cards()).toEqual([
    `${t().historyScreen.incomeIn(month())}€0.00`,
    `${t().historyScreen.expensesIn(month())}−€70.00`,
  ]);
  type('salary');
  expect(cards()).toEqual([
    `${t().historyScreen.incomeIn(month())}+€250.00`,
    `${t().historyScreen.expensesIn(month())}€0.00`,
  ]);
  type('');
  act(() => button(t().historyScreen.transfers).click());
  expect(cards()).toEqual([`${t().historyScreen.transfersIn(month())}€30.00`]);
});

it('saysWhatWasSearchedWhenNothingMatchesAndClearsIt', () => {
  mount([movement(1, 'EXPENSE', 5)]);
  type('pizza');
  expect(rows().length).toBe(0);
  expect(host.querySelector('.empty')!.textContent).toContain(
    t().historyScreen.noMatchFor('pizza'),
  );
  act(() => button(t().historyScreen.clearSearch).click());
  expect(rows().length).toBe(1);
  expect(host.querySelector<HTMLInputElement>('input')!.value).toBe('');
});

it('saysTheDeviceOnlyWhenAnotherRecordedTheMovement', () => {
  mount([
    movement(1, 'EXPENSE', 5),
    movement(2, 'EXPENSE', 5, { deviceId: 'd-other' }),
  ]);
  const subtitles = [...rows()].map(
    (item) => item.querySelector('small')!.textContent,
  );
  expect(subtitles[0]).toBe('Everyday');
  expect(subtitles[1]).toContain(t().history.anotherDevice);
});
