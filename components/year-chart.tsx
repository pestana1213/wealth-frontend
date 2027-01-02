'use client';
import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { Sankey, type SankeyNodeProps, type SankeyLinkProps } from 'recharts';
import { groupLabel, type CategoryGroup } from '@/lib/categories';
import { textWidth, wrapText } from '@/lib/chart-labels';
import { t } from '@/lib/i18n';
import { OVERFLOW, placeColor, purposeColor } from '@/lib/palette';
import type { FlowGraph, FlowNode } from '@/lib/sankey';
import { categoryLabel, type Account, type Category } from '@/lib/types';

// The categories of a group are three tones of its hue, so they read as one
// when it is open. The hues are those that stay apart whichever lands beside
// which: the order is by amount.
const tones = (hue: number) =>
  [0, 1, 2].map((tone) => purposeColor(hue + tone * 8));
const [HOME, FOOD, TRANSPORT, LEISURE, PERSONAL] = [0, 1, 3, 6, 4].map(tones);
const INCOME = tones(2);
const GROUP_COLORS: Record<CategoryGroup, string> = {
  HOME: HOME[0],
  FOOD: FOOD[0],
  TRANSPORT: TRANSPORT[0],
  LEISURE: LEISURE[0],
  PERSONAL: PERSONAL[0],
};
export const CATEGORY_COLORS: Record<Category, string> = {
  HOUSE: HOME[0],
  UTILITIES: HOME[1],
  HOUSEWARE: HOME[2],
  GROCERIES: FOOD[0],
  RESTAURANTS: FOOD[1],
  CAR: TRANSPORT[0],
  FUEL: TRANSPORT[1],
  TRANSIT: TRANSPORT[2],
  LEISURE: LEISURE[0],
  SUBSCRIPTIONS: LEISURE[1],
  TRAVEL: LEISURE[2],
  CLOTHES: PERSONAL[0],
  HEALTH: PERSONAL[1],
  GIFTS: PERSONAL[2],
  EMERGENCY: purposeColor(5),
  INVESTMENT: purposeColor(13),
  SALARY: INCOME[0],
  REFUND: INCOME[1],
  SIDE_INCOME: INCOME[2],
  OTHER: OVERFLOW,
};
const MONEY_IN = 'var(--in)';

// An account keeps the colour it has on the other screens.
export function nodeColor(node: FlowNode, accounts: Account[]): string {
  switch (node.kind) {
    case 'total':
      return 'var(--ink)';
    case 'income':
    case 'saved':
      return MONEY_IN;
    case 'account': {
      const index = accounts.findIndex((item) => item.id === node.key);
      return index < 0 ? OVERFLOW : placeColor(index);
    }
    case 'expense':
      return CATEGORY_COLORS[node.key as Category] ?? OVERFLOW;
    case 'group':
      return GROUP_COLORS[node.key as CategoryGroup] ?? OVERFLOW;
    default:
      return OVERFLOW;
  }
}

export function nodeName(node: FlowNode, accounts: Account[]): string {
  const say = t().year;
  const from = node.side === 'from';
  switch (node.kind) {
    case 'total':
      return say.total;
    case 'income': {
      const category = categoryLabel(node.key ?? '');
      return from ? category : say.undone(category);
    }
    case 'expense': {
      const category = categoryLabel(node.key ?? '');
      return from ? say.refund(category) : category;
    }
    case 'account': {
      const name =
        accounts.find((item) => item.id === node.key)?.name ??
        t().common.account;
      return from ? say.fromAccount(name) : name;
    }
    case 'saved':
      return from ? say.fromSaved : say.saved;
    case 'more':
      return t().parts.more(node.folded ?? 0);
    case 'group':
      return groupLabel(node.key ?? '');
  }
}

const SIZE = 12;
const LINE = 15;
const GAP = 7; // between a node and its label
const NODE_WIDTH = 8;
const BAND = 200; // what the money takes, beside the room for the labels
const TOTAL_ROOM = LINE * 2 + 8;
const FALLBACK_WIDTH = 304; // the card on a phone 360 px wide

// `text`, not `value`: recharts writes each node's sum over that name.
type Label = { lines: string[]; text: string; color: string };
type Drawn = FlowNode & Label & { onOpen?: () => void };

const TAP = 40; // what a group takes at least, so a finger finds it
const heightOf = (node: Drawn) =>
  Math.max((node.lines.length + 1) * LINE, node.onOpen ? TAP : 0);

// The labels stand outside the nodes, each side as wide as its widest line.
function layout(
  { nodes, links }: FlowGraph,
  width: number,
  label: (node: FlowNode) => Omit<Label, 'lines'> & { name: string },
  onOpen: (group: string) => void,
) {
  const most = width * 0.32;
  const drawn: Drawn[] = nodes.map((node) => {
    const { name, text, color } = label(node);
    return {
      ...node,
      text,
      color,
      lines: wrapText(name, SIZE, most),
      ...(node.kind === 'group' ? { onOpen: () => onOpen(node.key!) } : {}),
    };
  });
  const side = (which: FlowNode['side']) =>
    drawn.filter((node) => node.side === which);
  const room = (which: FlowNode['side']) =>
    Math.ceil(
      Math.max(
        ...side(which).flatMap((node) =>
          [...node.lines, node.text].map((line) => textWidth(line, SIZE)),
        ),
      ),
    ) + GAP;
  const columns = [side('from'), side('to')];
  const heights = columns.flat().map(heightOf);
  // Neighbours this far apart never have their labels touch, however thin
  // the nodes are.
  const padding = Math.max(
    0,
    ...columns.flatMap((column) =>
      column
        .slice(1)
        .map((node, index) => (heightOf(node) + heightOf(column[index])) / 2),
    ),
  );
  const edge = Math.max(...heights) / 2 + 2;
  const margin = {
    top: Math.max(TOTAL_ROOM, edge),
    bottom: edge,
    left: room('from'),
    right: room('to'),
  };
  const gaps = Math.max(...columns.map((column) => column.length - 1));
  return {
    data: { nodes: drawn, links },
    margin,
    padding: padding + 4,
    height: margin.top + margin.bottom + BAND + gaps * (padding + 4),
  };
}

function NodeMark({ x, y, width, height, payload }: SankeyNodeProps) {
  const node = payload as unknown as Drawn;
  const rows = [...node.lines, node.text];
  const from = node.side === 'from';
  const between = !node.side;
  const textX = between ? x + width / 2 : from ? x - GAP : x + width + GAP;
  const first = between
    ? y - 8 - (rows.length - 1) * LINE
    : y + height / 2 - (rows.length * LINE) / 2 + LINE * 0.75;
  const { onOpen } = node;
  const tap = Math.max(height, heightOf(node));
  const button = onOpen
    ? {
        className: 'flow-group',
        role: 'button',
        tabIndex: 0,
        'aria-label': `${t().year.openGroup(node.lines.join(' '))}: ${node.text}`,
        onClick: onOpen,
        onKeyDown: (event: KeyboardEvent) => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          onOpen();
        },
      }
    : { 'aria-hidden': true };
  return (
    <g {...button}>
      {onOpen && (
        <rect
          x={x - GAP}
          y={y + height / 2 - tap / 2}
          width="100%"
          height={tap}
          fill="transparent"
        />
      )}
      <rect
        x={x}
        y={height < 2 ? y - (2 - height) / 2 : y}
        width={width}
        height={Math.max(2, height)}
        rx={Math.min(3, height / 2)}
        fill={node.color}
      />
      {rows.map((row, index) => (
        <text
          key={index}
          x={textX}
          y={first + index * LINE}
          textAnchor={between ? 'middle' : from ? 'end' : 'start'}
          fontSize={SIZE}
          fontWeight={index === rows.length - 1 ? 650 : 500}
          fill={index === rows.length - 1 ? 'var(--ink)' : 'var(--ink-2)'}
        >
          {row}
        </text>
      ))}
    </g>
  );
}

function LinkMark(props: SankeyLinkProps) {
  const { sourceX, targetX, sourceY, targetY } = props;
  const { sourceControlX, targetControlX, linkWidth, payload } = props;
  const source = payload.source as unknown as Drawn;
  const target = payload.target as unknown as Drawn;
  const half = Math.max(1, linkWidth) / 2;
  return (
    <path
      d={`M${sourceX},${sourceY - half}C${sourceControlX},${sourceY - half} ${targetControlX},${targetY - half} ${targetX},${targetY - half}V${targetY + half}C${targetControlX},${targetY + half} ${sourceControlX},${sourceY + half} ${sourceX},${sourceY + half}Z`}
      fill={source.side === 'from' ? source.color : target.color}
      fillOpacity={0.3}
      aria-hidden="true"
      className={target.onOpen && 'flow-group'}
      onClick={target.onOpen}
    />
  );
}

export function FlowChart({
  graph,
  accounts,
  value,
  label,
  onOpen,
  chart,
}: {
  graph: FlowGraph;
  accounts: Account[];
  // How an amount reads, in euros or as a percentage.
  value: (amount: number) => string;
  label: string;
  onOpen: (group: string) => void;
  // The element around the chart's <svg>, for sharing it.
  chart: RefObject<HTMLDivElement | null>;
}) {
  const [width, setWidth] = useState(FALLBACK_WIDTH);
  const box = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => setWidth(element.clientWidth || FALLBACK_WIDTH);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const { data, margin, padding, height } = layout(
    graph,
    width,
    (node) => ({
      name: nodeName(node, accounts),
      text: value(node.amount),
      color: nodeColor(node, accounts),
    }),
    onOpen,
  );
  return (
    <figure ref={box} className="flow-chart" aria-label={label}>
      {/* Hidden from screen readers but for the groups: its figures are in the
          lists below it. */}
      <div ref={chart}>
        <Sankey
          width={width}
          height={height}
          data={data}
          margin={margin}
          nodePadding={padding}
          nodeWidth={NODE_WIDTH}
          sort={false}
          // No band rises above the total, where its label is.
          verticalAlign="top"
          node={NodeMark}
          link={LinkMark}
        />
      </div>
    </figure>
  );
}
