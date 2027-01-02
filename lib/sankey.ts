import { groupOf } from '@/lib/categories';
import type { YearFlow } from '@/lib/store/types';

/*
 * A year's flow as the nodes and links of a Sankey: where the money came
 * from, one total, and where it went. Every amount is positive: what is
 * negative in the flow is drawn on the other side, as money out of an account
 * or savings, a net refund of an expense, or income undone. So both sides add
 * up to the total, to the cent.
 *
 * Expense categories are drawn added up in their groups. One group at a time
 * can be open: its categories then stand where it stood, so the chart always
 * has two sides, which is what fits a phone with its labels readable.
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
  // None on the total, which sits between the sides.
  side?: FlowSide;
  // The category, the account's id or the group.
  key?: string;
  // Only on a group: its categories, two or more.
  members?: FlowNode[];
  // Only on the "N more" entry: how many it holds.
  folded?: number;
  amount: number;
};
export type FlowLink = { source: number; target: number; value: number };
export type FlowGraph = {
  nodes: FlowNode[];
  links: FlowLink[];
  total: number;
  // The group drawn as its categories.
  open?: FlowNode;
};

export type FlowOptions = {
  // The group to draw as its categories.
  open?: string;
  // Most nodes a side draws, savings aside and an open group counted as one;
  // the smallest of the others are added up in one.
  keep?: number;
};

const cents = (euros: number) => Math.round(euros * 100);
const sumOf = (nodes: FlowNode[]) =>
  nodes.reduce((sum, node) => sum + cents(node.amount), 0);

// The expenses added up in their groups, largest first. A group with one
// category in it is drawn as that category: there is nothing more to open.
function grouped(nodes: FlowNode[]): FlowNode[] {
  const units = new Map<string, FlowNode[]>();
  for (const node of nodes) {
    const unit = groupOf(node.key ?? '') ?? node.id;
    units.set(unit, [...(units.get(unit) ?? []), node]);
  }
  return [...units]
    .map(
      ([key, members]): FlowNode =>
        members.length === 1
          ? members[0]
          : {
              id: `to:group:${key}`,
              kind: 'group',
              side: 'to',
              key,
              members,
              amount: sumOf(members) / 100,
            },
    )
    .sort((a, b) => b.amount - a.amount);
}

// The entries of each side, none left out, in the flow's order.
export function flowSides(flow: YearFlow): Record<FlowSide, FlowNode[]> {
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
    sides[actual].push({
      id: [actual, kind, key].filter(Boolean).join(':'),
      kind,
      side: actual,
      ...(key ? { key } : {}),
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
  const spent = (node: FlowNode) => node.kind === 'expense';
  const first = sides.to.findIndex(spent);
  if (first >= 0)
    sides.to = [
      ...sides.to.slice(0, first),
      ...grouped(sides.to.filter(spent)),
      ...sides.to.slice(first).filter((node) => !spent(node)),
    ];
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
  { open, keep = 9 }: FlowOptions = {},
): FlowGraph {
  const sides = flowSides(flow);
  const from = fold(sides.from, 'from', keep);
  const closed = fold(sides.to, 'to', keep);
  const total = sumOf(from) / 100;
  if (!total) return { nodes: [], links: [], total: 0 };

  const opened = closed.find(
    (node) => node.kind === 'group' && node.key === open,
  );
  const to = closed.flatMap((node) =>
    node === opened ? (node.members ?? []) : [node],
  );
  const middle = from.length;
  return {
    nodes: [...from, { id: 'total', kind: 'total', amount: total }, ...to],
    links: [
      ...from.map((node, index) => ({
        source: index,
        target: middle,
        value: node.amount,
      })),
      ...to.map((node, index) => ({
        source: middle,
        target: middle + 1 + index,
        value: node.amount,
      })),
    ],
    total,
    ...(opened ? { open: opened } : {}),
  };
}
