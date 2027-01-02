import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MovementFlow,
  NewAccount,
  recordedText,
  RecurringSheet,
  TransactionSheet,
} from '@/components/flows';
import { categoriesFor } from '@/lib/categories';
import { setLanguage, t } from '@/lib/i18n';
import {
  categoryLabel,
  type Account,
  type Bucket,
  type Recurring,
  type Transaction,
} from '@/lib/types';
import type { Wealth } from '@/lib/use-wealth';

const plain = (text: string | null | undefined) =>
  (text ?? '').replace(/\s/g, ' ');

const bucket = (id: string, name: string, amount: number): Bucket =>
  ({ id, name, accountId: 'a1', currentAmount: amount }) as Bucket;
const groceries = bucket('b1', 'Groceries', 50);
const trips = bucket('b2', 'Trips', 900);
const account = (id: string, name: string, buckets: Bucket[]): Account =>
  ({
    id,
    name,
    currentAmount: 1000,
    allocatedAmount: 0,
    availableAmount: 1000,
    buckets,
  }) as unknown as Account;
const accounts = [
  account('a1', 'Bank', [groceries, trips]),
  account('a2', 'Broker', []),
];

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const record = vi.fn(async () => true);
const close = vi.fn();

function render() {
  const w = {
    places: { accounts, buckets: [groceries, trips] },
    data: { accounts },
    buckets: [groceries, trips],
    busy: false,
    error: '',
    record,
  } as unknown as Wealth;
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <MovementFlow w={w} open={() => {}} close={close} preset="EXPENSE" />,
    ),
  );
}
const button = (text: string) =>
  [...host.querySelectorAll('button')].find((item) =>
    item.textContent?.includes(text),
  );
const picker = (legend: string) =>
  [...host.querySelectorAll('fieldset')].find(
    (item) => item.querySelector('legend')?.textContent === legend,
  )!;
function type(text: string) {
  const input = host.querySelector<HTMLInputElement>('input[inputmode]')!;
  act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  return input;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  setLanguage('en');
  if (host?.isConnected) {
    act(() => root.unmount());
    host.remove();
  }
  localStorage.clear();
  record.mockClear();
  close.mockClear();
  vi.useRealTimers();
});

describe('recordedText', () => {
  it('saysWhatWasRecordedAndHowMuch', () => {
    expect(recordedText('EXPENSE', '10')).toBe('Expense of €10.00 recorded');
    expect(recordedText('ALLOCATE', '1234.5')).toBe(
      'Allocation of €1,234.50 recorded',
    );
  });
  it('speaksPortuguese', () => {
    setLanguage('pt');
    expect(plain(recordedText('EXPENSE', '10'))).toBe(
      'Saída de 10,00 € registada',
    );
  });
});

describe('the movement form', () => {
  it('groupsTheAmountAsItIsTyped', () => {
    render();
    expect(type('1234').value).toBe('1,234');
  });

  it('confirmsWhatWasRecordedThenCloses', async () => {
    render();
    type('10');
    act(() => button('Bank')!.click());
    await act(async () => button('Save')!.click());
    expect(record).toHaveBeenCalled();
    expect(host.querySelector('output')?.textContent).toBe(
      'Expense of €10.00 recorded',
    );
    expect(button('Save')).toBeUndefined();
    expect(close).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(close).toHaveBeenCalledOnce();
  });

  it('foldsAChosenSideAwayAndOpensItAgain', () => {
    render();
    const to = picker('To');
    // Expense starts "to outside": only that choice shows, with a way back.
    expect(to.querySelectorAll('.chip')).toHaveLength(1);
    act(() =>
      [...to.querySelectorAll('button')]
        .find((item) => item.textContent === 'Change')!
        .click(),
    );
    expect(picker('To').querySelectorAll('.chip').length).toBeGreaterThan(1);
  });

  it('saysNextToFromThatTheBucketIsShortAndWhatToDo', () => {
    render();
    type('80');
    act(() => button('Groceries')!.click());
    expect(picker('From').querySelector('[role="alert"]')?.textContent).toBe(
      'Groceries only has €50.00. Lower the amount or take it from somewhere else.',
    );
  });

  it('offersTheLastUsedSideFirst', async () => {
    render();
    type('10');
    act(() => button('Trips')!.click());
    await act(async () => button('Save')!.click());
    act(() => root.unmount());
    host.remove();
    render();
    const first = picker('From').querySelector('.chip');
    expect(first?.textContent).toContain('Trips');
  });
});

describe('the new account form', () => {
  it('confirmsTheAccountByName', async () => {
    const createAccount = vi.fn(async () => true);
    const w = { busy: false, error: '', createAccount } as unknown as Wealth;
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => root.render(<NewAccount w={w} open={() => {}} close={close} />));
    const name = host.querySelector<HTMLInputElement>('input.input')!;
    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!.call(name, 'Piggy bank');
      name.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => button('Create account')!.click());
    expect(host.querySelector('output')?.textContent).toBe(
      'Account “Piggy bank” created',
    );
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(close).toHaveBeenCalledOnce();
  });
});

const offered = () =>
  [...picker(t().common.category).querySelectorAll('.chip')].map(
    (item) => item.textContent,
  );
const labels = (type: 'INCOME' | 'EXPENSE', ...also: string[]) =>
  categoriesFor(type, ...also).map(categoryLabel);
const chosen = () =>
  picker(t().common.category).querySelector('[aria-pressed="true"]')
    ?.textContent;

describe('the categories a form offers', () => {
  const draw = (node: React.ReactNode) => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => root.render(node));
  };
  const base = {
    places: { accounts, buckets: [groceries, trips] },
    data: { accounts },
    buckets: [groceries, trips],
    busy: false,
    error: '',
    device: 'd1',
    summary: { accountOf: () => undefined },
    loaded: {},
    want: () => () => {},
    setError: () => {},
  };
  const movement = (extra: Partial<Transaction> = {}): Transaction => ({
    transactionId: 'm1',
    source: { id: 'a1', name: 'Bank', type: 'ACCOUNT' },
    destination: null,
    transactionAmount: 12,
    type: 'EXPENSE',
    category: 'OTHER',
    occurredAt: '2026-12-01',
    description: 'Lunch',
    deviceId: 'd1',
    ...extra,
  });
  const recategorize = vi.fn(async () => true);
  const sheet = (item: Transaction) =>
    draw(
      <TransactionSheet
        w={
          {
            ...base,
            transactions: [item],
            recategorize,
          } as unknown as Wealth
        }
        open={() => {}}
        close={close}
        id="m1"
      />,
    );

  it('areThoseOfTheMovementsType', () => {
    for (const [preset, type] of [
      ['EXPENSE', 'EXPENSE'],
      ['INCOME', 'INCOME'],
    ] as const) {
      draw(
        <MovementFlow
          w={{ ...base, record } as unknown as Wealth}
          open={() => {}}
          close={close}
          preset={preset}
        />,
      );
      act(() => button(t().movementForm.noteAndCategory)!.click());
      // The form starts at Other, which both lists have.
      expect(offered()).toEqual(labels(type));
      act(() => root.unmount());
      host.remove();
    }
  });

  it('keepARecurringsOwnCategoryOutsideItsType', () => {
    const item = {
      id: 'r1',
      name: 'Dividends',
      fromAccountId: null,
      fromBucketId: null,
      toAccountId: 'a2',
      toBucketId: null,
      transactionAmount: 5,
      type: 'INCOME',
      category: 'CAR',
      frequency: 'MONTHLY',
      day: 1,
      startsOn: '2026-10-01',
      endsOn: null,
      mode: 'CONFIRM',
      nextOn: '2027-01-01',
    } as Recurring;
    draw(
      <RecurringSheet
        w={{ ...base, recurring: [item], due: [] } as unknown as Wealth}
        open={() => {}}
        close={close}
        id="r1"
      />,
    );
    act(() => button(t().recurringSheet.edit)!.click());
    expect(offered()).toEqual(labels('INCOME', 'CAR'));
    expect(chosen()).toBe('Car');
  });

  it('changeAPastMovementsAndCloseItsSheet', async () => {
    recategorize.mockClear();
    sheet(movement({ type: 'INCOME', category: 'HOUSE' }));
    act(() => button(t().transactionSheet.changeCategory)!.click());
    expect(offered()).toEqual(labels('INCOME', 'HOUSE'));
    expect(chosen()).toBe('Housing');
    act(() => button('Salary')!.click());
    // The one it had can still be picked again.
    expect(offered()).toContain('Housing');
    await act(async () => button(t().common.save)!.click());
    expect(recategorize).toHaveBeenCalledWith('m1', 'SALARY', undefined);
    expect(close).toHaveBeenCalledOnce();
  });

  it('sendNothingWhenTheCategoryStaysAndForgetAChoiceOnCancel', async () => {
    recategorize.mockClear();
    sheet(movement());
    const change = () =>
      act(() => button(t().transactionSheet.changeCategory)!.click());
    change();
    act(() => button('Fuel')!.click());
    act(() => button(t().common.cancel)!.click());
    change();
    expect(chosen()).toBe('Other');
    await act(async () => button(t().common.save)!.click());
    expect(recategorize).not.toHaveBeenCalled();
  });

  it('areNotOfferedOnAReversal', () => {
    sheet(movement({ reversalOf: 'm0' }));
    expect(button(t().transactionSheet.changeCategory)).toBeUndefined();
  });
});
