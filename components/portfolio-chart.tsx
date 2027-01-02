'use client';
import { useState, type Ref } from 'react';
import { ringPaths, type Ring } from '@/lib/donut';
import { textWidth, wrapText } from '@/lib/chart-labels';
import type { Segment } from '@/components/parts';

/*
 * The portfolio by asset: a ring on screen, and the whole recap as one SVG of
 * paths, rects and texts, which is what lib/share-image.ts paints.
 */

const SIZE = 220;
const THICKNESS = 30;
const ringAt = (cx: number, cy: number): Ring => ({
  cx,
  cy,
  outer: SIZE / 2 - 2,
  inner: SIZE / 2 - 2 - THICKNESS,
});
const ROOM = (SIZE / 2 - THICKNESS) * 2 - 28; // for the texts in the middle

// The largest size, up to `most`, at which the text fits the ring.
const fitting = (text: string, most: number) =>
  Math.min(most, ROOM / textWidth(text, 1));

function Middle({
  cx,
  cy,
  label,
  value,
}: {
  cx: number;
  cy: number;
  label: string;
  value: string;
}) {
  const lines = wrapText(label, 12, ROOM, 2);
  const top = cy - ((lines.length - 1) * 15) / 2 - 6;
  return (
    <>
      {lines.map((line, index) => (
        <text
          key={index}
          x={cx}
          y={top + index * 15}
          textAnchor="middle"
          fontSize={12}
          fontWeight={500}
          fill="var(--ink-2)"
        >
          {line}
        </text>
      ))}
      <text
        x={cx}
        y={top + lines.length * 15 + 8}
        textAnchor="middle"
        fontSize={fitting(value, 21)}
        fontWeight={650}
        fill="var(--ink)"
      >
        {value}
      </text>
    </>
  );
}

// `segments` go round from the top. Touching or pointing at one names it in
// the middle; the list on the page has the same figures as text.
export function DonutChart({
  segments,
  label,
  middle,
  value,
}: {
  segments: Segment[];
  label: string;
  middle: { label: string; value: string };
  value: (amount: number) => string;
}) {
  const [active, setActive] = useState<string>();
  const ring = ringAt(SIZE / 2, SIZE / 2);
  const shown = segments.find((item) => item.id === active);
  const toggle = (id: string) =>
    setActive((current) => (current === id ? undefined : id));
  return (
    <figure className="donut" aria-label={label}>
      <svg
        width={SIZE}
        height={SIZE}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        aria-hidden="true"
      >
        {ringPaths(ring, segments).map((path, index) => {
          const { id, color, hatched } = segments[index];
          return (
            <g
              key={id}
              data-dim={(shown && shown.id !== id) || undefined}
              // A mouse has already chosen the slice by being over it.
              onClick={(event) =>
                (event.nativeEvent as PointerEvent).pointerType !== 'mouse' &&
                toggle(id)
              }
              onPointerEnter={(event) =>
                event.pointerType === 'mouse' && setActive(id)
              }
              onPointerLeave={(event) =>
                event.pointerType === 'mouse' && setActive(undefined)
              }
            >
              <path d={path} fill={color} />
              {/* The spaces between the stripes take the finger too. */}
              {hatched && (
                <path
                  d={path}
                  fill="transparent"
                  stroke="transparent"
                  strokeWidth={8}
                />
              )}
            </g>
          );
        })}
        <Middle
          cx={ring.cx}
          cy={ring.cy}
          label={shown?.name ?? middle.label}
          value={shown ? value(shown.amount) : middle.value}
        />
      </svg>
    </figure>
  );
}

/* ------------------------------------------------------------------ The image */
const WIDTH = 312;
const TEXT = 13;
const LINE = 17;
const MARK = 10;

export type Figure = { label: string; value: string; tone?: 'in' | 'out' };
export type Rows = { title: string; items: Segment[]; ranked?: boolean };

// A dot as in the lists; of stripes for what is not broken down.
const dotPath = (x: number, y: number, hatched?: boolean) =>
  hatched
    ? [0, 4, 8].map((dx) => `M${x + dx},${y}h2v${MARK}h-2Z`).join('')
    : `M${x},${y + MARK / 2}a${MARK / 2},${MARK / 2} 0 1 1 ${MARK},0a${MARK / 2},${MARK / 2} 0 1 1 ${-MARK},0Z`;

export function PortfolioImage({
  figures,
  segments,
  middle,
  rows,
  total,
  value,
  ref,
}: {
  figures: Figure[];
  segments: Segment[];
  middle: { label: string; value: string };
  rows: Rows[];
  total: Figure;
  value: (amount: number) => string;
  ref: Ref<SVGSVGElement>;
}) {
  // Each part is drawn from where the one before it ended.
  let y = 0;
  const parts = [];
  // The first figure on a line of its own when there are three.
  const placed = figures.map((figure, index) => {
    const wide = figures.length % 2 === 1;
    const slot = wide ? index + 1 : index;
    return {
      ...figure,
      x: slot % 2 && !(wide && index === 0) ? WIDTH / 2 : 0,
      y: Math.floor(slot / 2) * 46,
      room: wide && index === 0 ? WIDTH : WIDTH / 2 - 8,
    };
  });
  for (const figure of placed)
    parts.push(
      <g key={figure.label}>
        <text x={figure.x} y={figure.y + 12} fontSize={12} fill="var(--ink-2)">
          {figure.label}
        </text>
        <text
          x={figure.x}
          y={figure.y + 32}
          fontSize={Math.min(18, figure.room / textWidth(figure.value, 1))}
          fontWeight={650}
          fill={figure.tone ? `var(--${figure.tone})` : 'var(--ink)'}
        >
          {figure.value}
        </text>
      </g>,
    );
  y += (Math.max(0, ...placed.map((figure) => figure.y)) || 0) + 46;
  const ring = ringAt(WIDTH / 2, y + SIZE / 2);
  ringPaths(ring, segments).forEach((path, index) =>
    parts.push(
      <path key={`ring-${index}`} d={path} fill={segments[index].color} />,
    ),
  );
  parts.push(<Middle key="middle" cx={ring.cx} cy={ring.cy} {...middle} />);
  y += SIZE + 8;
  for (const { title, items, ranked } of rows) {
    parts.push(
      <text
        key={title}
        x={0}
        y={y + 20}
        fontSize={14}
        fontWeight={650}
        fill="var(--ink)"
      >
        {title}
      </text>,
    );
    y += 28;
    items.forEach((item, index) => {
      const amount = value(item.amount);
      const x = ranked ? 18 : 0;
      const room = WIDTH - x - MARK - 8 - textWidth(amount, TEXT) - 12;
      const lines = wrapText(item.name, TEXT, room, 3);
      parts.push(
        <g key={`${title}-${item.id}`}>
          {ranked && (
            <text
              x={0}
              y={y + 14}
              fontSize={TEXT}
              fontWeight={650}
              fill="var(--ink-2)"
            >
              {String(index + 1)}
            </text>
          )}
          <path d={dotPath(x, y + 4, item.hatched)} fill={item.color} />
          {lines.map((line, at) => (
            <text
              key={at}
              x={x + MARK + 8}
              y={y + 14 + at * LINE}
              fontSize={TEXT}
              fontWeight={500}
              fill="var(--ink)"
            >
              {line}
            </text>
          ))}
          <text
            x={WIDTH}
            y={y + 14}
            textAnchor="end"
            fontSize={TEXT}
            fontWeight={650}
            fill="var(--ink)"
          >
            {amount}
          </text>
        </g>,
      );
      y += lines.length * LINE + 7;
    });
    y += 8;
  }
  parts.push(
    <g key="total">
      <rect x={0} y={y - 6} width={WIDTH} height={1} fill="var(--line)" />
      {(['label', 'value'] as const).map((part) => (
        <text
          key={part}
          x={part === 'label' ? 0 : WIDTH}
          y={y + 14}
          textAnchor={part === 'label' ? 'start' : 'end'}
          fontSize={TEXT}
          fontWeight={650}
          fill="var(--ink)"
        >
          {total[part]}
        </text>
      ))}
    </g>,
  );
  y += 24;
  return (
    <svg ref={ref} width={WIDTH} height={y}>
      {parts}
    </svg>
  );
}
