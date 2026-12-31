import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import type { WealthStore } from '@/lib/store';
import { emptyDashboard, type Transaction } from '@/lib/types';
import { runScenario, type Scenario } from './run';

// Just enough of a store for the runner: accounts and transactions it records
// as they are created, and calls it can watch.
function fakeStore() {
  const accounts: { id: string; name: string }[] = [];
  const history: Transaction[] = [];
  const store = {
    register: vi.fn(async () => ({ id: 'user-1' })),
    dashboard: vi.fn(async () => ({
      ...emptyDashboard,
      userId: 'user-1',
      accounts: accounts.map((account) => ({
        ...account,
        currentAmount: 0,
        allocatedAmount: 0,
        availableAmount: 0,
        buckets: [],
      })),
    })),
    createAccount: vi.fn(async ({ name }: { name: string }) => {
      accounts.push({ id: `acc-${accounts.length + 1}`, name });
    }),
    createTransaction: vi.fn(async (input: { description?: string }) => {
      history.unshift({
        transactionId: `tx-${history.length + 1}`,
        description: input.description ?? null,
      } as Transaction);
    }),
    reverseTransaction: vi.fn(async (id: string) => {
      if (id !== 'tx-1') throw new ApiError(404, {});
      history.unshift({
        transactionId: `tx-${history.length + 1}`,
        description: `Reversal of ${id}`,
        reversalOf: id,
      } as Transaction);
    }),
    transactions: vi.fn(async (page: number) => ({
      content: history.slice(page * 10, page * 10 + 10),
      page,
      size: 10,
      totalElements: history.length,
      totalPages: Math.ceil(history.length / 10),
    })),
  };
  return store as typeof store & WealthStore;
}

const run = (store: WealthStore, scenario: Omit<Scenario, 'name'>) =>
  runScenario({ name: 'test', ...scenario }, { store, today: '2026-03-02' });

describe('runScenario', () => {
  it('makes one new id per @new name and shows it by that name', async () => {
    const store = fakeStore();
    await run(store, {
      steps: [
        {
          call: 'createTransaction',
          args: [{ id: '@new:Gift', description: '@new:Gift' }],
        },
        {
          call: 'transactions',
          args: [0],
          returns: { content: [{ description: '@new:Gift' }] },
        },
        { call: 'createTransaction', args: [{ id: '@new:Other' }] },
      ],
    });
    const [[gift], [other]] = store.createTransaction.mock.calls as unknown as {
      id: string;
      description?: string;
    }[][];
    expect(gift.id).toMatch(/^[0-9a-f]{8}-/);
    expect(gift.description).toBe(gift.id);
    expect(other.id).not.toBe(gift.id);
  });

  it('counts dates and weekdays from today and fills in the defaults', async () => {
    const store = fakeStore();
    await run(store, {
      steps: [
        { call: 'createAccount', args: [{ name: 'Main' }] },
        {
          call: 'createTransaction',
          args: [
            {
              toAccountId: '@account:Main',
              transactionAmount: '1.00',
              occurredAt: '@today-2',
              description: '@weekday+6',
            },
          ],
        },
      ],
    });
    expect(store.createAccount).toHaveBeenCalledWith({
      name: 'Main',
      type: 'SAVINGS',
      currentAmount: '0.00',
    });
    expect(store.createTransaction).toHaveBeenCalledWith({
      fromAccountId: null,
      fromBucketId: null,
      toAccountId: 'acc-1',
      toBucketId: null,
      transactionAmount: '1.00',
      category: 'OTHER',
      occurredAt: '2026-02-28', // across the end of February
      description: 7, // 2026-03-08 is a Sunday
    });
  });

  it('names what a step creates and writes ids back as names, in text too', async () => {
    const store = fakeStore();
    await run(store, {
      steps: [
        { call: 'createAccount', args: [{ name: 'Main' }] },
        {
          call: 'createTransaction',
          args: [{ toAccountId: '@account:Main', transactionAmount: '1.00' }],
          as: 'Pay',
        },
        { call: 'reverseTransaction', args: ['@transaction:Pay'], as: 'Undo' },
        {
          call: 'transactions',
          args: [0],
          returns: {
            content: [
              {
                transactionId: '@transaction:Undo',
                description: 'Reversal of @transaction:Pay',
                reversalOf: '@transaction:Pay',
              },
              { transactionId: '@transaction:Pay' },
            ],
          },
        },
      ],
      dashboard: {
        ...emptyDashboard,
        userId: '@user',
        accounts: [
          {
            id: '@account:Main',
            name: 'Main',
            currentAmount: 0,
            allocatedAmount: 0,
            availableAmount: 0,
            buckets: [],
          },
        ],
      },
    });
  });

  it('passes a refusal with the expected status and fails any other', async () => {
    const store = fakeStore();
    await run(store, {
      steps: [{ call: 'reverseTransaction', args: ['nope'], status: 404 }],
    });
    await expect(
      run(store, {
        steps: [{ call: 'reverseTransaction', args: ['nope'], status: 409 }],
      }),
    ).rejects.toThrow('expected a 409');
    await expect(
      run(store, { steps: [{ call: 'reverseTransaction', args: ['nope'] }] }),
    ).rejects.toThrow('step 1 (reverseTransaction): 404');
  });

  it('refuses a reference to something no step created', async () => {
    await expect(
      run(fakeStore(), {
        steps: [{ call: 'reverseTransaction', args: ['@transaction:Ghost'] }],
      }),
    ).rejects.toThrow('Unknown reference @transaction:Ghost');
  });

  it('runs catchUpAuto only on a target that offers it', async () => {
    const scenario = {
      name: 'auto',
      steps: [{ call: 'catchUpAuto' as const }],
    };
    const catchUpAuto = vi.fn(async () => {});
    const today = '2026-03-02';
    await runScenario(scenario, { store: fakeStore(), today, catchUpAuto });
    expect(catchUpAuto).toHaveBeenCalledOnce();
    await expect(
      runScenario(scenario, { store: fakeStore(), today }),
    ).rejects.toThrow('cannot record AUTO');
  });
});
