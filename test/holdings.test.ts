import { describe, expect, it } from 'vitest';
import { purposeColor } from '@/lib/palette';
import {
  assetColors,
  checkDraft,
  correction,
  draftOf,
  latestOf,
  linesOf,
  newDraft,
  portfolioOf,
  unvalued,
  valueOf,
  withoutPart,
  withPart,
  withSum,
  withValue,
} from '@/lib/holdings';
import type { Account, Asset, Valuation } from '@/lib/types';

const account = (id: string, more: Partial<Account> = {}): Account => ({
  id,
  name: id,
  type: 'INVESTMENT',
  currentAmount: 100,
  allocatedAmount: 0,
  availableAmount: 100,
  buckets: [],
  ...more,
});
const valuation = (
  value: number,
  lines: [string, number][] = [],
  more: Partial<Valuation> = {},
): Valuation => ({
  id: `v${value}`,
  accountId: 'a',
  value,
  invested: 100,
  valuedAt: '2026-12-01',
  lines: lines.map(([assetId, part]) => ({ assetId, value: part })),
  ...more,
});
const assets: Asset[] = [
  { id: 'world', name: 'World', assetClass: 'FUND' },
  { id: 'cash', name: 'Cash', assetClass: 'CASH' },
  { id: 'deposit', name: 'Deposit', assetClass: 'CASH' },
  { id: 'old', name: 'Old', assetClass: 'STOCK' },
];

describe('the portfolio', () => {
  it('addsUpToTheCentFromEachAccountsLatestValue', () => {
    const valuations = {
      a: [
        valuation(0.3, [
          ['world', 0.1],
          ['cash', 0.1],
        ]),
        valuation(999, [['old', 999]], { valuedAt: '2026-01-01' }),
      ],
      b: [
        valuation(1000.1, [['world', 333.33]], {
          invested: 1100.05,
          valuedAt: '2026-11-02',
        }),
        valuation(5, [], { valuedAt: '2026-10-01' }),
      ],
    };
    const portfolio = portfolioOf(
      [account('a'), account('b'), account('c')],
      valuations,
      assets,
    )!;
    expect(portfolio).toEqual({
      value: 1000.4,
      invested: 1200.05,
      gain: -199.65,
      cash: 0.1,
      holdings: [
        { assetId: 'world', value: 333.43 },
        { assetId: 'cash', value: 0.1 },
      ],
      rest: 666.87,
      from: '2026-11-02',
      to: '2026-12-01',
    });
    const cents = (value: number) => Math.round(value * 100);
    expect(
      portfolio.holdings.reduce(
        (sum, item) => sum + cents(item.value),
        cents(portfolio.rest),
      ),
    ).toBe(cents(portfolio.value));
  });

  it('countsAsCashEveryAssetOfThatClass', () => {
    const valuations = {
      a: [
        valuation(100, [
          ['cash', 20.05],
          ['deposit', 30.1],
          ['world', 40],
        ]),
      ],
    };
    expect(portfolioOf([account('a')], valuations, assets)!.cash).toBe(50.15);
  });

  it('isNothingWithoutValuesAndNamesTheAccountsLeftOut', () => {
    const accounts = [
      account('a'),
      account('b'),
      account('bank', { type: 'SAVINGS' }),
    ];
    expect(portfolioOf(accounts, {}, assets)).toBeNull();
    expect(
      unvalued(accounts, { a: [valuation(1)] }).map((item) => item.id),
    ).toEqual(['b']);
  });

  it('givesEachAssetTheColourOfItsPlace', () => {
    const color = assetColors(
      portfolioOf(
        [account('a')],
        {
          a: [
            valuation(9, [
              ['cash', 2],
              ['world', 7],
            ]),
          ],
        },
        assets,
      ),
      assets,
    );
    expect(['world', 'cash', 'deposit', 'old'].map(color)).toEqual(
      [0, 1, 2, 3].map(purposeColor),
    );
  });

  it('takesTheLatestWhateverTheOrder', () => {
    const [a, b] = [
      valuation(1, [], { valuedAt: '2026-01-01' }),
      valuation(2, [], { valuedAt: '2026-03-01' }),
    ];
    expect(latestOf([a, b])).toBe(b);
    expect(latestOf([b, a])).toBe(b);
    expect(latestOf()).toBeUndefined();
  });
});

describe('the form that says what a value is made of', () => {
  const last = valuation(100, [
    ['world', 70.5],
    ['cash', 20],
  ]);

  it('startsFromTheLastValuesAssetsAndKeepsWhatWasNotBrokenDown', () => {
    const draft = newDraft(last);
    expect(valueOf(draft)).toBe('100.00');
    expect(linesOf(draft)).toEqual([
      { assetId: 'world', value: '70.50' },
      { assetId: 'cash', value: '20.00' },
    ]);
    const moved = withPart(draft, 'world', '80.50');
    expect(valueOf(moved)).toBe('110.00');
    expect(checkDraft(moved)).toMatchObject({ rest: 9_50, ready: true });
  });

  it('isEmptyWhenTheLastValueHasNoAssets', () => {
    for (const from of [undefined, valuation(100)]) {
      const draft = newDraft(from);
      expect(draft).toMatchObject({ parts: [], value: '' });
      expect(checkDraft(draft).ready).toBe(false);
    }
  });

  it('keepsATypedValueWhileItsAssetsChange', () => {
    const typed = withValue(newDraft(last), '200');
    const draft = withPart(typed, 'world', '150');
    expect(valueOf(draft)).toBe('200.00');
    expect(checkDraft(draft)).toMatchObject({ rest: 30_00, over: 0 });
  });

  it('saysHowMuchTheAssetsAreOverAndTakesTheirSum', () => {
    const draft = withValue(newDraft(last), '90');
    expect(checkDraft(draft)).toMatchObject({
      sum: 90_50,
      over: 50,
      ready: false,
    });
    const fixed = withSum(draft);
    expect(valueOf(fixed)).toBe('90.50');
    expect(checkDraft(fixed)).toMatchObject({ rest: 0, ready: true });
  });

  it('followsTheAssetsAgainOnceTheValueIsEmptied', () => {
    const emptied = withValue(withValue(newDraft(last), '500'), '');
    expect(checkDraft(emptied).ready).toBe(false);
    expect(valueOf(withPart(emptied, 'cash', '30'))).toBe('100.50');
  });

  it('leavesOutAssetsEmptyOrAtZero', () => {
    let draft = withPart(newDraft(undefined), 'world', '10.01');
    draft = withPart(withPart(draft, 'cash', ''), 'old', '0');
    expect(linesOf(draft)).toEqual([{ assetId: 'world', value: '10.01' }]);
    expect(valueOf(draft)).toBe('10.01');
  });

  it('keepsTheValueWhenTheLastAssetIsRemoved', () => {
    const one = withoutPart(newDraft(last), 'cash');
    expect(valueOf(one)).toBe('80.00');
    const none = withoutPart(one, 'world');
    expect(none.parts).toEqual([]);
    expect(valueOf(none)).toBe('80.00');
  });

  it('takesAValueOfZero', () => {
    const draft = withValue(newDraft(undefined), '0');
    expect(checkDraft(draft).ready).toBe(true);
    expect(valueOf(draft)).toBe('0.00');
  });
});

describe('a correction', () => {
  const recorded = valuation(3900, [
    ['world', 3000],
    ['cash', 100],
  ]);

  it('isNothingUntilSomethingIsAnotherOne', () => {
    expect(
      correction(recorded, draftOf(recorded.value, recorded.lines)),
    ).toEqual({ body: {}, changes: [] });
  });

  it('sendsOnlyTheValueWhenOnlyItChanged', () => {
    const draft = withValue(draftOf(recorded.value, recorded.lines), '4100');
    expect(correction(recorded, draft)).toEqual({
      body: { value: '4100.00' },
      changes: [],
    });
  });

  it('sendsOnlyTheLinesAndKeepsTheValue', () => {
    let draft = draftOf(recorded.value, recorded.lines);
    draft = withPart(withoutPart(draft, 'cash'), 'world', '3100.5');
    draft = withPart(draft, 'old', '5');
    expect(correction(recorded, draft)).toEqual({
      body: {
        lines: [
          { assetId: 'world', value: '3100.50' },
          { assetId: 'old', value: '5.00' },
        ],
      },
      changes: [
        { assetId: 'world', before: 3000, after: 3100.5 },
        { assetId: 'cash', before: 100, after: null },
        { assetId: 'old', before: null, after: 5 },
      ],
    });
  });

  it('canTakeEveryLineAway', () => {
    const draft = { ...draftOf(3900, recorded.lines), parts: [] };
    expect(correction(recorded, draft).body).toEqual({ lines: [] });
  });
});
