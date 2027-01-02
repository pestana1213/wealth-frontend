'use client';
import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Sankey, type SankeyNodeProps, type SankeyLinkProps } from 'recharts';
import { textWidth, wrapText } from '@/lib/chart-labels';
import { t } from '@/lib/i18n';
import { OVERFLOW, placeColor, purposeColor } from '@/lib/palette';
import type { FlowGraph, FlowNode } from '@/lib/sankey';
import { categoryLabel, type Account, type Category } from '@/lib/types';

// Steps of the palette that stay apart whichever lands beside which: on each
// side the order is by amount.
const CATEGORY_COLORS: Record<Category, string> = {
  HOUSE: purposeColor(0),
  CAR: purposeColor(3),
  EMERGENCY: purposeColor(4),
  INVESTMENT: purposeColor(6),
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
    default:
      return node.key ?? '';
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
type Drawn = FlowNode & Label;

const heightOf = (label: Label) => (label.lines.length + 1) * LINE;

// The labels stand outside the nodes, each side as wide as its widest line.
function layout(
  { nodes, links }: FlowGraph,
  width: number,
  label: (node: FlowNode) => Omit<Label, 'lines'> & { name: string },
) {
  const most = width * 0.32;
  const drawn: Drawn[] = nodes.map((node) => {
    const { name, text, color } = label(node);
    return { ...node, text, color, lines: wrapText(name, SIZE, most) };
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
  return (
    <g>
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
    />
  );
}

export function FlowChart({
  graph,
  accounts,
  value,
  label,
  chart,
}: {
  graph: FlowGraph;
  accounts: Account[];
  // How an amount reads, in euros or as a percentage.
  value: (amount: number) => string;
  label: string;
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
  const { data, margin, padding, height } = layout(graph, width, (node) => ({
    name: nodeName(node, accounts),
    text: value(node.amount),
    color: nodeColor(node, accounts),
  }));
  return (
    <figure ref={box} className="flow-chart" aria-label={label}>
      {/* Its figures are in the lists below it. */}
      <div ref={chart} aria-hidden="true">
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
