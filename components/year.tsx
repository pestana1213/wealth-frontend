'use client';
import { useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Share2,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { costOf } from '@/components/achievements';
import type { Open } from '@/components/flows';
import { Chips, Empty, Segmented, SkeletonList } from '@/components/kit';
import type { Tab } from '@/components/screens';
import { FlowChart, nodeColor, nodeName } from '@/components/year-chart';
import { day, money, signed, today } from '@/lib/format';
import { locale, t } from '@/lib/i18n';
import { cancelled } from '@/lib/local/backup';
import {
  flowSides,
  toSankey,
  type FlowNode,
  type FlowSide,
} from '@/lib/sankey';
import { shareChart } from '@/lib/share-image';
import type { YearFlow } from '@/lib/store/types';
import { useNeed, type Wealth } from '@/lib/use-wealth';
import {
  featuredYear,
  percentBase,
  percentText,
  savingsRate,
  startsLate,
} from '@/lib/year';

/*
 * The year's recap (#inicio/ano): where its money came from and went, drawn
 * and listed, and the card on Home that opens it.
 */

type Go = (tab: Tab, view?: string) => void;

/* ================================================================== Card on Home */
// Rendered twice by Home, at the top and at the end: each place shows it only
// when it is its turn.
export function YearCard({
  w,
  go,
  prominent,
  seen,
  onSeen,
}: {
  w: Wealth;
  go: Go;
  prominent: boolean;
  seen: number;
  onSeen: (year: number) => void;
}) {
  const featured = featuredYear(w.years, today(), seen);
  if (!featured || featured.prominent !== prominent) return null;
  const { year } = featured;
  const say = t().year;
  const show = () => {
    if (prominent) onSeen(year);
    w.pickYear(year);
    go('inicio', 'ano');
  };
  if (!prominent)
    return (
      <button type="button" className="card nudge" onClick={show}>
        <span className="nudge-icon">
          <CalendarDays />
        </span>
        <span>
          <b>{say.yours(year)}</b>
          <small>{say.cardText}</small>
        </span>
        <ArrowRight className="chev" />
      </button>
    );
  return (
    <section className="card setup" aria-labelledby="year-card-title">
      <header>
        <span className="setup-icon">
          <Sparkles />
        </span>
        <p className="setup-eyebrow">{say.eyebrow}</p>
        <button
          type="button"
          className="icon-btn small"
          aria-label={say.hideCard}
          onClick={() => onSeen(year)}
        >
          <X />
        </button>
      </header>
      <h2 id="year-card-title">{say.yours(year)}</h2>
      <p className="setup-why">{say.cardText}</p>
      <button type="button" className="btn primary wide" onClick={show}>
        {say.see} <ArrowRight />
      </button>
    </section>
  );
}

/* ================================================================== Screen */
export function YearScreen({ w, open, go }: { w: Wealth; open: Open; go: Go }) {
  useNeed(w, 'year', 'completed');
  const say = t().year;
  const { years, year, yearView, yearError } = w;
  // The year shown before stays until the one picked arrives.
  const late = yearView !== null && yearView.year !== year;
  return (
    <div className="screen">
      <button
        type="button"
        className="text-btn year-back"
        onClick={() => go('inicio')}
      >
        <ArrowLeft /> {t().tabs.inicio}
      </button>
      <header className="screen-head">
        <div>
          <p className="eyebrow">{say.eyebrow}</p>
          <h1>{year ?? say.title}</h1>
        </div>
      </header>
      {years.length > 1 && (
        <Chips
          label={say.pick}
          options={years.map((item) => ({
            id: String(item),
            label: String(item),
          }))}
          value={String(year)}
          onChange={(next) => w.pickYear(Number(next))}
        />
      )}
      {yearError && (
        <>
          <p className="alert" role="alert">
            {yearError}
          </p>
          <button
            type="button"
            className="btn ghost wide"
            disabled={w.busy}
            onClick={() => void w.reload()}
          >
            {t().common.retry}
          </button>
        </>
      )}
      {yearView?.flow && !(late && yearError) ? (
        <div className="year-body" aria-busy={late}>
          <Recap key={yearView.year} w={w} open={open} flow={yearView.flow} />
        </div>
      ) : yearError ? null : !w.loaded.year || late ? (
        <SkeletonList rows={5} />
      ) : (
        <Empty
          icon={<CalendarDays />}
          title={say.emptyTitle}
          text={say.emptyText}
          action={
            <button
              type="button"
              className="btn primary"
              onClick={() => open({ kind: 'quick' })}
            >
              {t().common.recordTransaction}
            </button>
          }
        />
      )}
    </div>
  );
}

type Show = 'amounts' | 'percentages';

function Recap({ w, open, flow }: { w: Wealth; open: Open; flow: YearFlow }) {
  const say = t().year;
  const { accounts } = w.data;
  const [show, setShow] = useState<Show>('amounts');
  // The group whose categories are drawn.
  const [group, setGroup] = useState<string>();
  const [sharing, setSharing] = useState(false);
  const chart = useRef<HTMLDivElement>(null);
  const graph = toSankey(flow, { open: group });
  const base = percentBase(flow, graph.total);
  const inPercent = show === 'percentages';
  const value = (amount: number) =>
    inPercent ? percentText((amount / base.amount) * 100) : money(amount);
  const period = startsLate(flow)
    ? say.period(day(flow.from), day(flow.to))
    : '';
  const basis = base.ofIncome ? say.ofIncome : say.ofTotal;
  const opened = graph.open
    ? `${nodeName(graph.open, accounts)}: ${value(graph.open.amount)}`
    : '';

  async function share() {
    const svg = chart.current?.querySelector('svg');
    if (!svg || sharing) return;
    setSharing(true);
    w.setError('');
    try {
      await shareChart(
        svg,
        {
          lead: String(flow.year),
          title: say.chartTitle,
          notes: [period, inPercent ? basis : '', opened].filter(Boolean),
        },
        `wealth-${flow.year}.png`,
      );
    } catch (e) {
      if (!cancelled(e)) w.setError((e as Error).message);
    } finally {
      setSharing(false);
    }
  }

  return (
    <>
      {period && <p className="footnote year-period">{period}</p>}
      {graph.total > 0 ? (
        <section className="card year-chart" aria-labelledby="year-chart-title">
          <h2 id="year-chart-title">{say.chartTitle}</h2>
          <Segmented<Show>
            label={say.show}
            options={[
              { value: 'amounts', label: say.amounts },
              { value: 'percentages', label: say.percentages },
            ]}
            value={show}
            onChange={setShow}
          />
          {inPercent && <p className="year-basis">{basis}</p>}
          {opened ? (
            <div className="year-group">
              <button
                type="button"
                className="text-btn"
                onClick={() => setGroup(undefined)}
              >
                <ArrowLeft /> {say.allGroups}
              </button>
              <b>{opened}</b>
            </div>
          ) : (
            graph.nodes.some((node) => node.kind === 'group') && (
              <p className="year-basis">{say.tapGroup}</p>
            )
          )}
          <FlowChart
            graph={graph}
            accounts={accounts}
            value={value}
            label={say.chartOf(flow.year)}
            onOpen={setGroup}
            chart={chart}
          />
          <button
            type="button"
            className="btn ghost wide"
            disabled={sharing}
            onClick={() => void share()}
          >
            <Share2 /> {sharing ? say.sharing : say.share}
          </button>
        </section>
      ) : (
        <p className="chart-empty">{say.noFlow}</p>
      )}
      <Figures w={w} flow={flow} />
      {graph.total > 0 && (
        <FlowLists w={w} flow={flow} value={value} total={graph.total} />
      )}
      <Achieved w={w} open={open} year={flow.year} />
    </>
  );
}

function Figures({ w, flow }: { w: Wealth; flow: YearFlow }) {
  const say = t().year;
  const rate = savingsRate(flow);
  // Without a recorded value there is no market to speak of.
  const valued =
    w.summary.valued ||
    flow.marketGain !== 0 ||
    flow.firstValuedHere.length > 0;
  const first = flow.firstValuedHere.flatMap(
    (id) => w.data.accounts.find((item) => item.id === id)?.name ?? [],
  );
  const count = Number(rate !== null) + Number(valued);
  if (!count) return null;
  return (
    <>
      <dl className="totals" data-count={count}>
        {rate !== null && (
          <div>
            <dt>{say.savingsRate}</dt>
            <dd className={rate < 0 ? 'out' : 'in'}>{percentText(rate)}</dd>
          </div>
        )}
        {valued && (
          <div>
            <dt>{say.marketGain}</dt>
            <dd
              className={
                flow.marketGain < 0
                  ? 'out'
                  : flow.marketGain > 0
                    ? 'in'
                    : undefined
              }
            >
              {flow.marketGain ? signed(flow.marketGain) : money(0)}
            </dd>
          </div>
        )}
      </dl>
      {first.length > 0 && (
        <p className="footnote totals-note">
          {say.firstValued(
            new Intl.ListFormat(locale()).format(first),
            flow.year,
            first.length,
          )}
        </p>
      )}
    </>
  );
}

// The chart's figures as text, with nothing folded and every group open.
function FlowLists({
  w,
  flow,
  value,
  total,
}: {
  w: Wealth;
  flow: YearFlow;
  value: (amount: number) => string;
  total: number;
}) {
  const say = t().year;
  const sides = flowSides(flow);
  const titles: Record<FlowSide, string> = {
    from: say.cameFrom,
    to: say.wentTo,
  };
  const row = (node: FlowNode) => (
    <div>
      <i
        className="dot"
        style={{ ['--c' as string]: nodeColor(node, w.data.accounts) }}
      />
      <span>{nodeName(node, w.data.accounts)}</span>
      <b>{value(node.amount)}</b>
    </div>
  );
  return (['from', 'to'] as const).map((side) => (
    <section key={side} aria-labelledby={`year-${side}`}>
      <div className="section-head">
        <h2 id={`year-${side}`}>{titles[side]}</h2>
        <b className="year-total">{value(total)}</b>
      </div>
      <ul className="card year-list">
        {sides[side].map((node) => (
          <li key={node.id}>
            {row(node)}
            {node.members && (
              <ul>
                {node.members.map((member) => (
                  <li key={member.id}>{row(member)}</li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  ));
}

function Achieved({ w, open, year }: { w: Wealth; open: Open; year: number }) {
  const goals = w.completed.filter((goal) =>
    goal.completedOn.startsWith(`${year}-`),
  );
  if (!goals.length && !w.completedError) return null;
  return (
    <section aria-labelledby="year-goals">
      <div className="section-head">
        <h2 id="year-goals">{t().year.goals}</h2>
      </div>
      {w.completedError && <p className="alert">{w.completedError}</p>}
      {goals.length > 0 && (
        <div className="card list">
          {goals.map((goal) => (
            <button
              key={goal.id}
              type="button"
              className="card-row"
              onClick={() => open({ kind: 'achievement', id: goal.id })}
            >
              <span
                className="badge-icon"
                style={{ ['--c' as string]: 'var(--in)' }}
              >
                <Trophy />
              </span>
              <span className="card-row-text">
                <b>{goal.bucketName}</b>
                <small>{day(goal.completedOn)}</small>
              </span>
              <span className="card-row-amount">
                <span className="money">{money(costOf(goal))}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
