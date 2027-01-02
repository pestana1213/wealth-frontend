import { describe, expect, it } from 'vitest';
import { textWidth, wrapText } from '@/lib/chart-labels';
import { flowSides, toSankey, type FlowGraph } from '@/lib/sankey';
import type { YearFlow } from '@/lib/store/types';
import { CATEGORIES } from '@/lib/types';
import { featuredYear, percentText, savingsRate } from '@/lib/year';

const flow = (extra: Partial<YearFlow> = {}): YearFlow => ({
  year: 2026,
  from: '2026-01-01',
  to: '2026-12-31',
  income: [],
  expenses: [],
  invested: [],
  saved: 0,
  marketGain: 0,
  firstValuedHere: [],
  ...extra,
});

const cents = (amount: number) => Math.round(amount * 100);
const sum = (amounts: number[]) => amounts.reduce((a, b) => a + cents(b), 0);

// Both sides equal the total, and so does what enters and leaves each node
// between them.
function expectBalanced({ nodes, links, total }: FlowGraph) {
  for (const side of ['from', 'to'])
    expect(sum(nodes.filter((n) => n.side === side).map((n) => n.amount))).toBe(
      cents(total),
    );
  expect(nodes.every((node) => node.amount > 0)).toBe(true);
  expect(links.every((link) => link.value > 0)).toBe(true);
  nodes.forEach((node, index) => {
    const into = links.filter((l) => l.target === index).map((l) => l.value);
    const out = links.filter((l) => l.source === index).map((l) => l.value);
    if (into.length) expect(sum(into)).toBe(cents(node.amount));
    if (out.length) expect(sum(out)).toBe(cents(node.amount));
  });
  expect(new Set(nodes.map((node) => node.id)).size).toBe(nodes.length);
}

// 100.10 + 0.20 - 5.05 = 60.15 - 7.07 + 50.17 - 12 + 4
const mixed = flow({
  income: [
    { category: 'OTHER', amount: 100.1 },
    { category: 'HOUSE', amount: 0.2 },
    { category: 'CAR', amount: -5.05 },
  ],
  expenses: [
    { category: 'HOUSE', amount: 60.15 },
    { category: 'CAR', amount: -7.07 },
  ],
  invested: [
    { accountId: 'a1', amount: 50.17 },
    { accountId: 'a2', amount: -12 },
  ],
  saved: 4,
});

describe('toSankey', () => {
  it('leadsFromIncomeThroughOneTotalToWhereItWent', () => {
    const graph = toSankey(
      flow({
        income: [{ category: 'OTHER', amount: 100 }],
        expenses: [{ category: 'HOUSE', amount: 60 }],
        invested: [{ accountId: 'a1', amount: 30 }],
        saved: 10,
      }),
    );
    expect(graph.nodes.map((node) => node.id)).toEqual([
      'from:income:OTHER',
      'total',
      'to:expense:HOUSE',
      'to:account:a1',
      'to:saved',
    ]);
    expect(graph.total).toBe(100);
    expectBalanced(graph);
  });

  it('drawsWhatIsNegativeOnTheOtherSideWithItsPositiveAmount', () => {
    const graph = toSankey(mixed);
    expectBalanced(graph);
    const { from, to } = flowSides(mixed);
    expect(from.map(({ id, amount }) => [id, amount])).toEqual([
      ['from:income:OTHER', 100.1],
      ['from:income:HOUSE', 0.2],
      ['from:expense:CAR', 7.07],
      ['from:account:a2', 12],
    ]);
    expect(to.map(({ id, amount }) => [id, amount])).toEqual([
      ['to:income:CAR', 5.05],
      ['to:expense:HOUSE', 60.15],
      ['to:account:a1', 50.17],
      ['to:saved', 4],
    ]);
  });

  it('takesMoneyFromSavingsWhenTheyEndLower', () => {
    const graph = toSankey(
      flow({ invested: [{ accountId: 'a1', amount: 18.3 }], saved: -18.3 }),
    );
    expectBalanced(graph);
    expect(graph.nodes[0]).toMatchObject({ kind: 'saved', amount: 18.3 });
  });

  it('addsUpTheSmallestInOneEntryWithoutChangingTheTotal', () => {
    const invested = Array.from({ length: 20 }, (_, index) => ({
      accountId: `a${index}`,
      amount: 20.01 - index,
    }));
    const saved = 0.1;
    const income = (sum(invested.map((i) => i.amount)) + cents(saved)) / 100;
    const graph = toSankey(
      flow({
        income: [{ category: 'OTHER', amount: income }],
        invested,
        saved,
      }),
      { keep: 5 },
    );
    expectBalanced(graph);
    const to = graph.nodes.filter((node) => node.side === 'to');
    expect(to.map((node) => node.id)).toEqual([
      'to:account:a0',
      'to:account:a1',
      'to:account:a2',
      'to:account:a3',
      'to:more',
      'to:saved',
    ]);
    expect(to[4].folded).toBe(16);
  });

  const grouped = flow({
    income: [{ category: 'SALARY', amount: 1000.1 }],
    expenses: [
      { category: 'FUEL', amount: 60.05 },
      { category: 'HOUSE', amount: 500.33 },
      { category: 'EMERGENCY', amount: 90 },
      { category: 'CAR', amount: 40.02 },
      { category: 'UTILITIES', amount: 70.1 },
      { category: 'GROCERIES', amount: 95.3 },
    ],
    saved: 144.3,
  });
  const to = (graph: FlowGraph) =>
    graph.nodes
      .filter((node) => node.side === 'to')
      .map((node) => [node.key ?? node.kind, node.amount]);

  it('addsTheExpensesUpInTheirGroupsLargestFirst', () => {
    const graph = toSankey(grouped);
    expectBalanced(graph);
    expect(to(graph)).toEqual([
      ['HOME', 570.43],
      ['TRANSPORT', 100.07],
      // The only food: nothing more to open.
      ['GROCERIES', 95.3],
      ['EMERGENCY', 90],
      ['saved', 144.3],
    ]);
    expect(graph.open).toBeUndefined();
  });

  it('drawsAnOpenGroupAsItsCategoriesWhereItStood', () => {
    const graph = toSankey(grouped, { open: 'TRANSPORT' });
    expectBalanced(graph);
    expect(to(graph)).toEqual([
      ['HOME', 570.43],
      ['FUEL', 60.05],
      ['CAR', 40.02],
      ['GROCERIES', 95.3],
      ['EMERGENCY', 90],
      ['saved', 144.3],
    ]);
    expect(graph.open).toMatchObject({ key: 'TRANSPORT', amount: 100.07 });
    // A group the year does not have, or with nothing more to show.
    for (const open of ['LEISURE', 'FOOD'])
      expect(toSankey(grouped, { open })).toEqual(toSankey(grouped));
  });

  it('balancesWithEveryCategoryUsedWhicheverGroupIsOpen', () => {
    const every = flow({
      income: [{ category: 'SALARY', amount: 5000 }],
      expenses: CATEGORIES.map((category, index) => ({
        category,
        amount: 10.01 + index * 7.77,
      })),
      invested: [1, 2, 3, 4].map((n) => ({ accountId: `a${n}`, amount: n })),
    });
    const spent = sum(every.expenses.map((entry) => entry.amount));
    every.saved = (500000 - spent - 1000) / 100;
    expectBalanced(toSankey(every));
    for (const open of ['HOME', 'FOOD', 'TRANSPORT', 'LEISURE', 'PERSONAL']) {
      const graph = toSankey(every, { open });
      expectBalanced(graph);
      // All of an open group's categories are drawn, none added up in "more".
      const drawn = graph.nodes.map((node) => node.key);
      for (const { key } of graph.open!.members!) expect(drawn).toContain(key);
      expect(sum(graph.open!.members!.map((node) => node.amount))).toBe(
        cents(graph.open!.amount),
      );
    }
  });

  it('keepsTheRefundOfACategoryOutOfItsGroup', () => {
    const graph = toSankey(
      flow({
        income: [{ category: 'SALARY', amount: 100 }],
        expenses: [
          { category: 'FUEL', amount: 30 },
          { category: 'TRANSIT', amount: 20 },
          { category: 'CAR', amount: -15.5 },
        ],
        saved: 65.5,
      }),
    );
    expectBalanced(graph);
    expect(to(graph)).toEqual([
      ['TRANSPORT', 50],
      ['saved', 65.5],
    ]);
    expect(
      graph.nodes.filter((node) => node.side === 'from').map((n) => n.key),
    ).toEqual(['SALARY', 'CAR']);
  });

  it('isEmptyWhenNoMoneyMoved', () => {
    expect(toSankey(flow())).toEqual({ nodes: [], links: [], total: 0 });
  });
});

describe('the year on Home', () => {
  it('isLastYearAndProminentThroughJanuary', () => {
    const years = [2027, 2026, 2024];
    expect(featuredYear(years, '2027-01-31')).toEqual({
      year: 2026,
      prominent: true,
    });
    expect(featuredYear(years, '2027-02-01')).toEqual({
      year: 2027,
      prominent: false,
    });
    expect(featuredYear([2024], '2027-01-05')).toEqual({
      year: 2024,
      prominent: false,
    });
    expect(featuredYear([], '2027-01-05')).toBeNull();
  });
});

it('hasNoSavingsRateWithoutIncome', () => {
  const spent = { expenses: [{ category: 'CAR' as const, amount: 30 }] };
  expect(savingsRate(flow(spent))).toBeNull();
  expect(
    savingsRate(
      flow({ ...spent, income: [{ category: 'OTHER', amount: 20 }] }),
    ),
  ).toBe(-50);
});

it('neverCallsAPartOfTheMoneyZeroPercent', () => {
  expect([0, 0.01, 12.34, -50].map(percentText)).toEqual([
    '0%',
    '< 0.1%',
    '12.3%',
    '−50%',
  ]);
});

it('wrapsALabelToItsWidthWithoutLosingAnyOfIt', () => {
  const name = 'Trade Republic investimentoslongos';
  const lines = wrapText(name, 12, 90);
  expect(lines.length).toBeGreaterThan(2);
  expect(lines.every((line) => textWidth(line, 12) <= 90)).toBe(true);
  expect(lines.join('').replaceAll(' ', '')).toBe(name.replaceAll(' ', ''));
  expect(wrapText('word '.repeat(60), 12, 90)).toHaveLength(4);
});
