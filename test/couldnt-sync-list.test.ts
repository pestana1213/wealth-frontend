import { expect, it } from 'vitest';
import {
  describe as said,
  grouped,
  staleFields,
  type Names,
} from '@/lib/couldnt-sync';
import { money } from '@/lib/format';
import { t } from '@/lib/i18n';
import type { Refused } from '@/lib/store/outbox';

const refused = (
  id: string,
  reason: string,
  status: number | null = null,
  args: unknown[] = [],
  current: unknown = null,
): Refused => ({
  id,
  call: 'updateBucket',
  args,
  queuedAt: '2026-12-05T10:00:00.000Z',
  status,
  reason,
  current,
});

const names: Names = {
  accounts: [
    {
      id: 'a1',
      name: 'Everyday',
      type: 'SAVINGS',
      currentAmount: 0,
      allocatedAmount: 0,
      availableAmount: 0,
      buckets: [],
    },
    {
      id: 'a2',
      name: 'Savings',
      type: 'SAVINGS',
      currentAmount: 0,
      allocatedAmount: 0,
      availableAmount: 0,
      buckets: [],
    },
  ],
  buckets: [],
  goals: [],
  completed: [],
  recurring: [],
  transactions: [],
  assets: [],
  valuations: {},
};

it('nestsEveryDependantUnderTheChangeItStartsFrom', () => {
  const list = [
    refused('a', 'Name taken', 400),
    refused('b', 'depends on a'),
    refused('c', 'depends on b'),
    refused('d', 'Busy', 409),
  ];
  expect(
    grouped(list).map(({ entry, dependants }) => [
      entry.id,
      dependants.map((item) => item.id),
    ]),
  ).toEqual([
    ['a', ['b', 'c']],
    ['d', []],
  ]);
});

it('setsAStaleEditBesideTheServersRecordInTheWordsOfTheScreens', () => {
  const stale = refused(
    'a',
    'stale',
    409,
    ['b1', { currentAmount: '50', accountId: 'a2', version: 3 }],
    { id: 'b1', currentAmount: 80, accountId: 'a1', version: 4 },
  );
  expect(staleFields(stale, names)).toEqual([
    {
      field: 'currentAmount',
      label: t().errors.fields.currentAmount,
      yours: money(50),
      theirs: money(80),
    },
    {
      field: 'accountId',
      label: t().errors.fields.accountId,
      yours: 'Savings',
      theirs: 'Everyday',
    },
  ]);
  expect(staleFields(refused('b', 'Busy', 409, ['b1', {}]), names)).toEqual([]);
});

const achieved: Names = {
  ...names,
  completed: [
    {
      id: 'g1',
      bucketId: 'gone',
      bucketName: 'Bike',
      bucketArchived: true,
      goalAmount: 500,
      goalObjective: null,
      completedOn: '2026-12-01',
      spentAmount: null,
      photos: [],
    },
  ],
};

it('saysWhatWasAskedOfASpentGoalEvenWithItsBucketArchived', () => {
  const change = (call: Refused['call'], args: unknown[]) =>
    said({ ...refused('a', 'No'), call, args }, achieved);
  const say = t().couldntSync;
  const spent = { completedOn: '2026-12-01' };
  expect(change('completeGoal', ['g1', spent])).toEqual({
    text: say.completeGoal('Bike'),
    on: '2026-12-01',
  });
  expect(
    change('completeGoal', [
      'g1',
      { ...spent, expense: { id: 'x', amount: '450', category: 'OTHER' } },
    ]),
  ).toEqual({
    text: say.completeGoalFor('Bike', money(450)),
    on: '2026-12-01',
  });
  expect(change('reopenGoal', ['g1', { on: '2026-12-02' }])).toEqual({
    text: say.reopenGoal('Bike'),
    on: '2026-12-02',
  });
  expect(change('createGoalPhoto', ['g1', { id: 'p1' }]).text).toBe(
    say.createGoalPhoto('Bike'),
  );
  expect(change('deleteGoalPhoto', ['g1', 'p1']).text).toBe(
    say.deleteGoalPhoto('Bike'),
  );
  // Calls from before it was spent find its name too.
  expect(change('updateGoal', ['g1', { goalAmount: '1' }]).text).toBe(
    say.updateGoal('Bike'),
  );
  expect(change('deleteGoal', ['g1']).text).toBe(say.deleteGoal('Bike'));
});

it('namesARefusedCompletionByItsExpenseWhenTheGoalIsGone', () => {
  expect(
    said(
      {
        ...refused('a', 'No'),
        call: 'completeGoal',
        args: [
          'g9',
          {
            completedOn: '2026-12-01',
            expense: { amount: '10', category: 'OTHER', description: 'Boat' },
          },
        ],
      },
      names,
    ).text,
  ).toBe(t().couldntSync.completeGoalFor('Boat', money(10)));
});

it('saysWhichValueOrAssetAChangeIsAbout', () => {
  const held: Names = {
    ...names,
    assets: [{ id: 's1', name: 'World', assetClass: 'FUND' }],
    valuations: {
      a2: [
        {
          id: 'v1',
          accountId: 'a2',
          value: 100,
          invested: 90,
          valuedAt: '2026-06-30',
          lines: [],
        },
      ],
    },
  };
  const change = (call: Refused['call'], args: unknown[]) =>
    said({ ...refused('a', 'No'), call, args }, held);
  const say = t().couldntSync;
  expect(change('updateValuation', ['a2', 'v1', { value: '120' }])).toEqual({
    text: say.updateValuation('Savings'),
    on: '2026-06-30',
  });
  expect(change('createAsset', [{ id: 's2', name: 'Gold' }]).text).toBe(
    say.createAsset('Gold'),
  );
  expect(change('updateAsset', ['s1', { name: 'X' }]).text).toBe(
    say.updateAsset('World'),
  );

  const stale = refused(
    'a',
    'stale',
    409,
    ['a2', 'v1', { lines: [{ assetId: 's1', value: '60.00' }], version: 1 }],
    { id: 'v1', value: 100, lines: [{ assetId: 's1', value: 50.5 }] },
  );
  expect(
    staleFields({ ...stale, call: 'updateValuation' }, held),
  ).toMatchObject([
    { yours: `World ${money(60)}`, theirs: `World ${money(50.5)}` },
  ]);
});
