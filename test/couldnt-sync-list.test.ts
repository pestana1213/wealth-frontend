import { expect, it } from 'vitest';
import { grouped, staleFields, type Names } from '@/lib/couldnt-sync';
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
      currentAmount: 0,
      allocatedAmount: 0,
      availableAmount: 0,
      buckets: [],
    },
    {
      id: 'a2',
      name: 'Savings',
      currentAmount: 0,
      allocatedAmount: 0,
      availableAmount: 0,
      buckets: [],
    },
  ],
  buckets: [],
  goals: [],
  recurring: [],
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
