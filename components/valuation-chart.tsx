'use client';
import { useEffect, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartContainer, type ChartConfig } from '@/components/ui/chart';
import { Segmented } from '@/components/kit';
import { compact, money } from '@/lib/format';
import { locale, t } from '@/lib/i18n';
import type { Valuation } from '@/lib/types';
import { valuationsSince } from '@/lib/use-wealth';

// Cost basis for a valuation, falling back to the account balance.
export const investedOf = (item: Valuation, fallback: number) =>
  item.invested === null || item.invested === undefined
    ? fallback
    : Number(item.invested);

// Theme tokens, each validated against its own surface (light and dark).
const SERIES = 'var(--chart-series)';
const REFERENCE = 'var(--chart-reference)';
// Invested is a baseline, so it stays neutral ink and dashed rather than
// taking a second hue; the legend and end labels carry its identity.
const BASELINE = 'var(--ink-2)';
// Built at render, in the language of the moment.
const ranges = (say = t().chart): { value: string; label: string }[] => [
  { value: '3', label: '3M' },
  { value: '6', label: '6M' },
  { value: '12', label: say.year },
  { value: 'all', label: say.all },
];
const chartConfig = (say = t().chart) =>
  ({
    value: { label: say.marketValue, color: SERIES },
    invested: { label: say.invested, color: BASELINE },
  }) satisfies ChartConfig;

const time = (value: string) => new Date(`${value}T12:00:00`).getTime();
const shortDay = (value: number) =>
  new Date(value).toLocaleDateString(locale(), {
    day: 'numeric',
    month: 'short',
  });
const longDay = (value: number) =>
  new Date(value).toLocaleDateString(locale(), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

type Point = { at: number; value: number; invested: number | null };

function ChartTip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload: Point }[];
}) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  const gap = point.invested === null ? null : point.value - point.invested;
  return (
    <div className="chart-tip">
      <small>{longDay(point.at)}</small>
      <dl>
        <dt>
          <i className="key value" /> {t().chart.value}
        </dt>
        <dd>{money(point.value)}</dd>
        {point.invested !== null && (
          <>
            <dt>
              <i className="key invested" /> {t().chart.invested}
            </dt>
            <dd>{money(point.invested)}</dd>
          </>
        )}
      </dl>
      {gap !== null && (
        <span className={gap >= 0 ? 'in' : 'out'}>
          {gap >= 0 ? '+' : '−'} {money(Math.abs(gap))}
          {point.invested
            ? ` (${Math.abs((gap / point.invested) * 100).toLocaleString(locale(), { maximumFractionDigits: 1 })}%)`
            : ''}
        </span>
      )}
    </div>
  );
}

// Names the line at its last point, so identity never rests on colour alone.
function endLabel(last: number, text: string, above: boolean) {
  return function EndLabel(props: {
    index?: number;
    x?: number | string;
    y?: number | string;
  }) {
    if (props.index !== last || props.x === undefined || props.y === undefined)
      return null;
    return (
      <text
        x={Number(props.x) + 8}
        y={Number(props.y)}
        dy={above ? -4 : 12}
        fill="var(--ink-2)"
        fontSize={11}
        fontWeight={550}
      >
        {text}
      </text>
    );
  };
}

// The first day of a period ending today, as the API takes it.
const monthsAgo = (months: number) => {
  const date = new Date();
  date.setMonth(date.getMonth() - months);
  return date.toLocaleDateString('en-CA');
};

export function ValuationChart({
  accountId,
  valuations,
  balance,
}: {
  accountId: string;
  // The whole series, already loaded: "All" draws it as is.
  valuations: Valuation[];
  balance: number;
}) {
  const [range, setRange] = useState('all');
  // A shorter period is asked of wealth-service; null while it answers.
  const [ranged, setRanged] = useState<Valuation[] | null>(null);
  useEffect(() => {
    if (range === 'all') return;
    const from = monthsAgo(Number(range));
    let current = true;
    valuationsSince(accountId, from)
      .then((result) => {
        if (current) setRanged(result);
      })
      // The full series is already here, so a failed request still has an
      // exact answer: the same cut, made locally.
      .catch(() => {
        if (current)
          setRanged(valuations.filter((item) => item.valuedAt >= from));
      });
    return () => {
      current = false;
    };
    // `valuations` changes when a value is recorded, which the period may hold.
  }, [accountId, range, valuations]);
  function choose(next: string) {
    setRange(next);
    setRanged(null);
  }
  const source = range === 'all' ? valuations : ranged;
  const visible: Point[] = (source ?? [])
    .map((item) => ({
      at: time(item.valuedAt),
      value: Number(item.value),
      invested:
        item.invested === null || item.invested === undefined
          ? null
          : Number(item.invested),
    }))
    .sort((a, b) => a.at - b.at);
  const tracked = visible.some((point) => point.invested !== null);
  const values = [
    ...visible.map((point) => point.value),
    ...visible.flatMap((point) =>
      point.invested === null ? [] : [point.invested],
    ),
    ...(tracked ? [] : [balance]),
  ];
  const last = visible.length - 1;
  const end = visible[last];
  const valueOnTop = !end || end.invested === null || end.value >= end.invested;
  const low = Math.min(...values);
  const high = Math.max(...values);
  const pad = (high - low) * 0.15 || Math.max(high * 0.05, 1);
  return (
    <figure className="valuation-chart">
      <div className="chart-toolbar">
        <figcaption>
          <span className="chart-legend">
            <span>
              <i className="key value" /> {t().chart.marketValue}
            </span>
            {tracked && (
              <span>
                <i className="key invested" /> {t().chart.invested}
              </span>
            )}
          </span>
        </figcaption>
        <Segmented
          label={t().chart.period}
          options={ranges()}
          value={range}
          onChange={choose}
        />
      </div>
      {source === null ? (
        <div className="skeleton chart" />
      ) : visible.length < 2 ? (
        <p className="chart-empty">
          {valuations.length < 2 ? t().chart.needTwo : t().chart.notEnough}
        </p>
      ) : (
        <ChartContainer config={chartConfig()} className="chart-frame">
          <ComposedChart
            data={visible}
            margin={{ top: 12, right: 64, bottom: 0, left: 4 }}
          >
            <defs>
              <linearGradient id="valuation-fill" x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  style={{ stopColor: SERIES, stopOpacity: 0.22 }}
                />
                <stop
                  offset="100%"
                  style={{ stopColor: SERIES, stopOpacity: 0 }}
                />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--line-2)" />
            <XAxis
              dataKey="at"
              type="number"
              scale="time"
              domain={['dataMin', 'dataMax']}
              tickFormatter={shortDay}
              tickLine={false}
              axisLine={false}
              tickMargin={10}
              minTickGap={28}
            />
            <YAxis
              domain={[low - pad, high + pad]}
              tickFormatter={compact}
              tickLine={false}
              axisLine={false}
              width={60}
              tickCount={4}
            />
            {!tracked && (
              <ReferenceLine
                y={balance}
                stroke={BASELINE}
                strokeDasharray="5 4"
                label={{
                  value: t().chart.recordedBalance,
                  position: 'insideBottomLeft',
                  fill: 'var(--ink-2)',
                  fontSize: 11,
                }}
              />
            )}
            <Tooltip
              cursor={{ stroke: REFERENCE, strokeWidth: 1 }}
              content={<ChartTip />}
            />
            <Area
              type="monotone"
              dataKey="value"
              stroke={SERIES}
              strokeWidth={2}
              fill="url(#valuation-fill)"
              dot={
                visible.length <= 24
                  ? { r: 3, fill: SERIES, strokeWidth: 0 }
                  : false
              }
              activeDot={{
                r: 5,
                fill: SERIES,
                stroke: 'var(--surface)',
                strokeWidth: 2,
              }}
              label={endLabel(last, t().chart.value, valueOnTop)}
              animationDuration={700}
            />
            {tracked && (
              <Line
                type="stepAfter"
                dataKey="invested"
                stroke={BASELINE}
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={false}
                activeDot={{
                  r: 4,
                  fill: BASELINE,
                  stroke: 'var(--surface)',
                  strokeWidth: 2,
                }}
                connectNulls
                label={endLabel(last, t().chart.invested, !valueOnTop)}
                animationDuration={700}
              />
            )}
          </ComposedChart>
        </ChartContainer>
      )}
    </figure>
  );
}

export function Sparkline({ valuations }: { valuations: Valuation[] }) {
  // Always rendered so row grids keep their column count.
  if (valuations.length < 2) return <span className="sparkline" />;
  const values = [...valuations]
    .sort((a, b) => a.valuedAt.localeCompare(b.valuedAt))
    .map((item) => Number(item.value));
  const low = Math.min(...values);
  const span = Math.max(...values) - low || 1;
  const path = values
    .map(
      (value, index) =>
        `${((index / (values.length - 1)) * 64).toFixed(1)},${(22 - ((value - low) / span) * 20).toFixed(1)}`,
    )
    .join(' ');
  return (
    <svg className="sparkline" viewBox="0 0 64 24" aria-hidden="true">
      <polyline points={path} fill="none" stroke={SERIES} strokeWidth="1.5" />
    </svg>
  );
}
