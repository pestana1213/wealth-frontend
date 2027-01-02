import type { YearFlow } from '@/lib/store/types';

/*
 * A year's flow as the nodes and links of a Sankey: where the money came
 * from, one total, and where it went. Every amount is positive: what is
 * negative in the flow is drawn on the other side, as money out of an account
 * or savings, a net refund of an expense, or income undone. So both sides add
 * up to the total, to the cent.
 */

export type FlowKind =
  | 'income'
  | 'expense'
  | 'account'
  | 'saved'
  | 'more'
  | 'group'
  | 'total';
export type FlowSide = 'from' | 'to';

export type FlowNode = {
  id: string;
  kind: FlowKind;
  // None on the total and on a group, which sit between the sides.
  side?: FlowSide;
  // The category, the account's id or the group's name.
  key?: string;
  // Only on a category inside a group.
  group?: string;
  // Only on the "N more" entry: how many it holds.
  folded?: number;
  amount: number;
};
export type FlowLink = { source: number; target: number; value: number };
export type FlowGraph = { nodes: FlowNode[]; links: FlowLink[]; total: number };

export type FlowOptions = {
  // The third level: an expense category's group, drawn before it.
  groupOf?: (category: string) => string | undefined;
  // Most nodes a side draws, savings aside; the smallest of the others are
  // added up in one.
  keep?: number;
};

const cents = (euros: number) => Math.round(euros * 100);
const sumOf = (nodes: FlowNode[]) =>
  nodes.reduce((sum, node) => sum + cents(node.amount), 0);

// The entries of each side, none left out, in the flow's order.
export function flowSides(
  flow: YearFlow,
  groupOf?: FlowOptions['groupOf'],
): Record<FlowSide, FlowNode[]> {
  const sides: Record<FlowSide, FlowNode[]> = { from: [], to: [] };
  const put = (
    side: FlowSide,
    kind: FlowKind,
    amount: number,
    key?: string,
  ) => {
    if (!cents(amount)) return;
    const actual: FlowSide =
      amount > 0 ? side : side === 'from' ? 'to' : 'from';
    const group =
      kind === 'expense' && actual === 'to' && key ? groupOf?.(key) : undefined;
    sides[actual].push({
      id: [actual, kind, key].filter(Boolean).join(':'),
      kind,
      side: actual,
      ...(key ? { key } : {}),
      ...(group ? { group } : {}),
      amount: Math.abs(cents(amount)) / 100,
    });
  };
  for (const { category, amount } of flow.income)
    put('from', 'income', amount, category);
  for (const { category, amount } of flow.expenses)
    put('to', 'expense', amount, category);
  for (const { accountId, amount } of flow.invested)
    put('to', 'account', amount, accountId);
  put('to', 'saved', flow.saved);
  return sides;
}

function fold(nodes: FlowNode[], side: FlowSide, keep: number): FlowNode[] {
  const open = nodes.filter((node) => node.kind !== 'saved');
  if (open.length <= keep) return nodes;
  const rest = [...open].sort((a, b) => b.amount - a.amount).slice(keep - 1);
  return [
    ...open.filter((node) => !rest.includes(node)),
    {
      id: `${side}:more`,
      kind: 'more',
      side,
      folded: rest.length,
      amount: sumOf(rest) / 100,
    },
    ...nodes.filter((node) => node.kind === 'saved'),
  ];
}

// Empty when no money moved.
export function toSankey(
  flow: YearFlow,
  { groupOf, keep = 9 }: FlowOptions = {},
): FlowGraph {
  const sides = flowSides(flow, groupOf);
  const from = fold(sides.from, 'from', keep);
  const to = fold(sides.to, 'to', keep);
  const total = sumOf(from) / 100;
  if (!total) return { nodes: [], links: [], total: 0 };

  const groups = [
    ...new Set(to.flatMap((node) => (node.group ? [node.group] : []))),
  ].map(
    (group): FlowNode => ({
      id: `group:${group}`,
      kind: 'group',
      key: group,
      amount: sumOf(to.filter((node) => node.group === group)) / 100,
    }),
  );
  const nodes: FlowNode[] = [
    ...from,
    { id: 'total', kind: 'total', amount: total },
    ...groups,
    ...to,
  ];
  const at = (id: string) => nodes.findIndex((node) => node.id === id);
  const middle = at('total');
  const link = (source: number, target: number, node: FlowNode): FlowLink => ({
    source,
    target,
    value: node.amount,
  });
  return {
    nodes,
    links: [
      ...from.map((node) => link(at(node.id), middle, node)),
      ...groups.map((node) => link(middle, at(node.id), node)),
      ...to.map((node) =>
        link(
          node.group ? at(`group:${node.group}`) : middle,
          at(node.id),
          node,
        ),
      ),
    ],
    total,
  };
}
