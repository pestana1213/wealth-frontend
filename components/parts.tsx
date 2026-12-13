'use client';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowDownToDot,
  ArrowDownUp,
  ArrowLeftRight,
  ArrowUpFromDot,
  ArrowUpRight,
  Check,
  ChevronRight,
  Landmark,
  TrendingUp,
  Undo2,
} from 'lucide-react';
import { Money, Ring } from '@/components/kit';
import { Sparkline } from '@/components/valuation-chart';
import { monthYear, money, percent, signed } from '@/lib/format';
import { goalLine, progressOf } from '@/lib/goals';
import { t } from '@/lib/i18n';
import { historyEffect, type Effect } from '@/lib/movement';
import { foldSegments, type Segment } from '@/lib/breakdown';
import { OVERFLOW } from '@/lib/palette';
import {
  categoryLabel,
  type Account,
  type BucketView,
  type GoalView,
  type Transaction,
  type Valuation,
} from '@/lib/types';
import { gainOf } from '@/lib/use-wealth';

/* ------------------------------------------------------------------ Movements */
// Finds the account a bucket is in, to tell an allocation from a transfer.
export type AccountOf = (bucketId: string) => string | undefined;

// One family of arrows: in and out of the wealth on the diagonal, between
// accounts sideways, into and out of a bucket onto a dot (the bucket).
const EFFECT_ICONS = {
  INCOME: ArrowDownLeft,
  EXPENSE: ArrowUpRight,
  TRANSFER: ArrowLeftRight,
  ALLOCATE: ArrowDownToDot,
  DEALLOCATE: ArrowUpFromDot,
  REALLOCATE: ArrowDownUp,
} satisfies Record<Effect, unknown>;

export function EffectIcon({ effect }: { effect: Effect }) {
  const Icon = EFFECT_ICONS[effect];
  return <Icon />;
}

// A reversal undoes another movement, so it is drawn as that.
export function MovementIcon({
  item,
  accountOf,
}: {
  item: Transaction;
  accountOf: AccountOf;
}) {
  if (item.reversalOf) return <Undo2 />;
  return <EffectIcon effect={historyEffect(item, accountOf)} />;
}

// wealth-service writes "Reversal of <id>" on a reversal; that is not for people.
export const noteOf = (item: Transaction) =>
  item.reversalOf ? '' : (item.description ?? '');

export function movementTitle(item: Transaction, accountOf: AccountOf) {
  if (item.reversalOf) return t().parts.reversal;
  if (item.description) return item.description;
  const category = categoryLabel(item.category);
  if (item.type === 'EXPENSE' && category !== t().categories.OTHER)
    return category;
  return t().effects[historyEffect(item, accountOf)];
}

export function movementRoute(item: Transaction) {
  const ends = [item.source?.name, item.destination?.name].filter(Boolean);
  return ends.length ? ends.join(' → ') : t().common.noRoute;
}

export function TxRow({
  item,
  status,
  accountOf,
  recorded,
  onOpen,
}: {
  item: Transaction;
  status?: 'reversal' | 'reversed';
  accountOf: AccountOf;
  // Which device recorded it (lib/history recordedOn); empty says nothing.
  recorded?: string;
  onOpen: () => void;
}) {
  const value = Number(item.transactionAmount) || 0;
  return (
    <button
      type="button"
      className={`tx${status ? ' is-muted' : ''}`}
      data-type={item.type.toLowerCase()}
      data-effect={historyEffect(item, accountOf).toLowerCase()}
      onClick={onOpen}
    >
      <span className="tx-icon" aria-hidden="true">
        <MovementIcon item={item} accountOf={accountOf} />
      </span>
      <span className="tx-text">
        <b>{movementTitle(item, accountOf)}</b>
        <small>
          {status === 'reversed' ? t().parts.reversed : ''}
          {movementRoute(item)}
          {recorded ? ` · ${recorded}` : ''}
        </small>
      </span>
      <span className="tx-amount">
        {item.type === 'INCOME' ? '+' : item.type === 'EXPENSE' ? '−' : ''}
        {money(value)}
      </span>
    </button>
  );
}

/* ------------------------------------------------------------------ Allocation bar
   The same money split by purpose; what has no purpose is drawn as texture. */
export type { Segment };
export function AllocationBar({
  segments,
  onPick,
}: {
  segments: Segment[];
  onPick?: (id: string) => void;
}) {
  const drawn = segments.filter((item) => item.amount > 0);
  const total = drawn.reduce((sum, item) => sum + item.amount, 0);
  if (!drawn.length) return <div className="bar bar-empty" />;
  return (
    <div className="bar">
      {drawn.map((item) => {
        const style = {
          flexGrow: item.amount,
          ['--c' as string]: item.color,
        };
        const className = item.hatched ? 'bar-seg hatched' : 'bar-seg';
        return onPick && !item.hatched ? (
          <button
            key={item.id}
            type="button"
            className={className}
            style={style}
            aria-label={`${item.name}: ${money(item.amount)}, ${percent(item.amount, total).toFixed(0)}%`}
            onClick={() => onPick(item.id)}
          />
        ) : (
          <span key={item.id} className={className} style={style} />
        );
      })}
    </div>
  );
}

// A dot split between the first few colours an "N more" entry holds.
const mixedDot = (colors: string[]) => {
  const shown = colors.slice(0, 4);
  const step = 100 / shown.length;
  return `conic-gradient(${shown
    .map((color, index) => `${color} ${index * step}% ${(index + 1) * step}%`)
    .join(', ')})`;
};

// Biggest first; past `keep` the rest fold into one "N more" entry.
export function Legend({
  segments,
  keep = 5,
}: {
  segments: Segment[];
  keep?: number;
}) {
  const drawn = foldSegments(segments, keep);
  const total = drawn.reduce((sum, item) => sum + item.amount, 0);
  return (
    <ul className="legend">
      {drawn.map((item) => (
        <li key={item.id} className={item.folded ? 'legend-more' : undefined}>
          <i
            className={item.hatched ? 'dot hatched' : 'dot'}
            style={{
              ['--c' as string]: item.color,
              ...(item.colors?.length
                ? { background: mixedDot(item.colors) }
                : {}),
            }}
          />
          {item.name}
          <b>{percent(item.amount, total).toFixed(0)}%</b>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ Accounts */
export function AccountRow({
  account,
  color,
  share,
  valuations,
  onOpen,
}: {
  account: Account;
  color: string;
  share: number;
  valuations: Valuation[];
  onOpen: () => void;
}) {
  const investing = account.marketValue != null;
  const gain = gainOf(account);
  const Icon = investing ? TrendingUp : Landmark;
  return (
    <button type="button" className="card-row" onClick={onOpen}>
      <span className="badge-icon" style={{ ['--c' as string]: color }}>
        <Icon />
      </span>
      <span className="card-row-text">
        <b>{account.name}</b>
        <small>
          {investing ? (
            <em className={gain < 0 ? 'out' : 'in'}>{signed(gain)}</em>
          ) : (
            t().parts.ofTotal(share.toFixed(0))
          )}
        </small>
      </span>
      <Sparkline valuations={valuations} />
      <span className="card-row-amount">
        <Money value={Number(account.marketValue ?? account.currentAmount)} />
      </span>
      <ChevronRight className="chev" />
    </button>
  );
}

/* ------------------------------------------------------------------ Account split
   What an account's buckets claim and what is left free. A negative free amount
   is allowed: the buckets promise more than the account holds. It is a warning,
   drawn in the allocation colour, never as an error. */
export function AccountSplit({
  account,
  segments,
  onPick,
}: {
  account: Account;
  segments: Segment[];
  onPick?: (id: string) => void;
}) {
  const free = Number(account.availableAmount);
  const short = free < 0;
  return (
    <div className="account-split">
      {account.buckets.length > 0 && (
        <AllocationBar segments={segments} onPick={onPick} />
      )}
      <dl>
        <div>
          <dt>{t().parts.allocated}</dt>
          <dd>{money(account.allocatedAmount)}</dd>
        </div>
        <div className={short ? 'short' : undefined}>
          <dt>{short ? t().parts.overAllocated : t().parts.unallocated}</dt>
          <dd>{money(short ? -free : free)}</dd>
        </div>
      </dl>
      {short && (
        <p className="warn-note">
          <AlertTriangle aria-hidden="true" />
          {t().parts.accountShort(money(-free))}
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Purposes */
export function BucketRow({
  bucket,
  color,
  note,
  stages = true,
  onOpen,
}: {
  bucket: BucketView;
  color: string;
  // Shown before the goal, e.g. the account the bucket lives in.
  note?: string;
  // Lists every goal under the row when there is more than one.
  stages?: boolean;
  onOpen: () => void;
}) {
  const balance = Number(bucket.currentAmount);
  const line = goalLine(bucket.goals, balance);
  return (
    <div className="bucket-item">
      <button type="button" className="card-row" onClick={onOpen}>
        {line.target ? (
          <Ring value={line.done} color={color}>
            {Math.min(100, line.done).toFixed(0)}
          </Ring>
        ) : (
          // No goal: the bucket's own colour, the same as in its bar.
          <span
            className="bucket-swatch"
            style={{ ['--c' as string]: color }}
            aria-hidden="true"
          />
        )}
        <span className="card-row-text">
          <b>{bucket.name}</b>
          <small
            className={line.all.length && line.done >= 100 ? 'in' : undefined}
          >
            {note ? `${note} · ` : ''}
            {line.text}
          </small>
        </span>
        <span className="card-row-amount">
          <Money value={balance} />
          {line.target > 0 && (
            <small>{t().bucketSheet.of(money(line.target))}</small>
          )}
        </span>
        <ChevronRight className="chev" />
      </button>
      {stages && bucket.goals.length > 1 && (
        <GoalStages goals={bucket.goals} balance={balance} color={color} />
      )}
    </div>
  );
}

// Every goal of one bucket, each measured against the same balance.
export function GoalStages({
  goals,
  balance,
  color,
}: {
  goals: GoalView[];
  balance: number;
  color: string;
}) {
  return (
    <ul className="goal-stages" style={{ ['--c' as string]: color }}>
      {goals.map((goal) => {
        const item = progressOf(goal, balance);
        return (
          <li key={goal.id} data-reached={item.reached ? '' : undefined}>
            <span className="stage-mark" aria-hidden="true">
              {item.reached && <Check />}
            </span>
            <span className="stage-text">
              <b>{money(goal.goalAmount)}</b>
              <small>
                {goal.goalObjective
                  ? monthYear(goal.goalObjective)
                  : t().common.noDate}
              </small>
            </span>
            <span className="goal-track" aria-hidden="true">
              <span style={{ width: `${Math.min(100, item.done)}%` }} />
            </span>
            <small className="stage-share">
              {Math.min(100, item.done).toFixed(0)}%
            </small>
          </li>
        );
      })}
    </ul>
  );
}

export function GoalCard({
  bucket,
  account,
  color,
  onOpen,
}: {
  bucket: BucketView;
  account?: string;
  color: string;
  onOpen: () => void;
}) {
  const balance = Number(bucket.currentAmount);
  const line = goalLine(bucket.goals, balance);
  // The track runs to the largest goal; each goal is a mark along it.
  const top = Math.max(
    0,
    ...bucket.goals.map((goal) => Number(goal.goalAmount)),
  );
  return (
    <button
      type="button"
      className="goal-card"
      style={{ ['--c' as string]: color }}
      onClick={onOpen}
    >
      <span className="goal-card-top">
        <b>{bucket.name}</b>
        {line.target ? (
          <Ring value={line.done} color={color} size={36} />
        ) : (
          <span className="bucket-swatch" aria-hidden="true" />
        )}
      </span>
      <Money value={balance} />
      <small>
        {account ? `${account} · ` : ''}
        {line.target ? line.text : t().goals.noGoal}
      </small>
      <span className="goal-track milestones" aria-hidden="true">
        <span style={{ width: `${Math.min(100, percent(balance, top))}%` }} />
        {bucket.goals.length > 1 &&
          bucket.goals.map((goal) => (
            <i
              key={goal.id}
              style={{ left: `${percent(Number(goal.goalAmount), top)}%` }}
            />
          ))}
      </span>
    </button>
  );
}

export const UNALLOCATED_SEGMENT = (amount: number): Segment => ({
  id: 'por-alocar',
  name: t().parts.unallocated,
  amount: Math.max(0, amount),
  color: OVERFLOW,
  hatched: true,
});
