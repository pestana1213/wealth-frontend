'use client';
import {
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  DatabaseBackup,
  History,
  Landmark,
  PieChart,
  Plus,
  Search,
  SearchX,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import { AchievedList } from '@/components/achievements';
import { AnimatedAmount } from '@/components/animated-amount';
import { DueCard, RecurringList, UpcomingRail } from '@/components/recurring';
import { Empty, Segmented, SkeletonList } from '@/components/kit';
import {
  EffectIcon,
  AccountRow,
  AccountSplit,
  AllocationBar,
  BucketRow,
  GoalCard,
  Legend,
  TxRow,
  UNALLOCATED_SEGMENT,
  type Segment,
} from '@/components/parts';
import {
  accountName,
  accountSegments,
  bucketColor,
  dismissBackupReminder,
  exportNow,
  lastExportLine,
  useBackups,
  type Open,
} from '@/components/flows';
import {
  dayHeading,
  dayNet,
  groupByDay,
  monthComplete,
  monthTotals,
  recordedElsewhere,
  reversedIds,
  search,
} from '@/lib/history';
import { money, percent, signed } from '@/lib/format';
import { reminderDue } from '@/lib/local/backup';
import { locale, t } from '@/lib/i18n';
import { accountSide, bucketSide, type Preset } from '@/lib/movement';
import { placeColor, purposeColor } from '@/lib/palette';
import type { Transaction } from '@/lib/types';
import { useNeed, type Wealth } from '@/lib/use-wealth';
import { PortfolioCard } from '@/components/portfolio';
import { YearCard } from '@/components/year';

export type Tab = 'inicio' | 'contas' | 'finalidades' | 'historico';

// The setup card can be dismissed, per profile, on this device.
const setupKey = (userId: string) => `wealth:setup-hidden:${userId}`;
function setupHidden(userId: string) {
  try {
    return localStorage.getItem(setupKey(userId)) === '1';
  } catch {
    return false;
  }
}
function hideSetup(userId: string) {
  try {
    localStorage.setItem(setupKey(userId), '1');
  } catch {
    /* Then it shows again next time; harmless. */
  }
}

// The last year whose big card was opened or closed, per profile, on this
// device. The card does not come back for it.
const yearKey = (userId: string) => `wealth:year-seen:${userId}`;
function yearSeen(userId: string) {
  try {
    return Number(localStorage.getItem(yearKey(userId))) || 0;
  } catch {
    return 0;
  }
}
function keepYearSeen(userId: string, year: number) {
  try {
    localStorage.setItem(yearKey(userId), String(year));
  } catch {
    /* Then it shows again next time; harmless. */
  }
}

// `view` is a view inside the tab, kept in the hash (#historico/recorrentes).
type ScreenProps = {
  w: Wealth;
  open: Open;
  go: (tab: Tab, view?: string) => void;
};

const status = (item: Transaction, reversed: Set<string>) =>
  item.reversalOf
    ? ('reversal' as const)
    : reversed.has(item.transactionId)
      ? ('reversed' as const)
      : undefined;

function purposeSegments(w: Wealth): Segment[] {
  return [
    ...w.buckets.map((item, index) => ({
      id: item.id,
      name: item.name,
      amount: Number(item.currentAmount),
      color: purposeColor(index),
    })),
    UNALLOCATED_SEGMENT(w.summary.unallocated),
  ];
}

// Accounts whose buckets claim more than they hold. Allowed by design, so it
// reads as a warning that leads to the account, not as an error.
function ShortWarnings({ w, open }: { w: Wealth; open: Open }) {
  if (!w.summary.short.length) return null;
  return (
    <>
      {w.summary.short.map((account) => (
        <button
          key={account.id}
          type="button"
          className="card nudge warn"
          onClick={() => open({ kind: 'account', id: account.id })}
        >
          <span className="nudge-icon">
            <AlertTriangle />
          </span>
          <span>
            <b>
              {t().home.overAllocated(
                account.name,
                money(-Number(account.availableAmount)),
              )}
            </b>
            <small>{t().home.bucketsExceed}</small>
          </span>
          <ArrowRight className="chev" />
        </button>
      ))}
    </>
  );
}

// On this device, once there is data and no export for 30 days: the data has
// no other copy, so the person is asked to make one.
function BackupReminder({ w }: { w: Wealth }) {
  const { state } = useBackups(w.mode?.kind === 'local');
  if (!state || !reminderDue(state, new Date())) return null;
  return (
    <div className="card nudge warn">
      <span className="nudge-icon">
        <DatabaseBackup />
      </span>
      {/* Takes the room between the icon and the buttons. */}
      <span style={{ flex: 1 }}>
        <b>{t().backup.reminderTitle}</b>
        <small>
          {state.lastExportAt
            ? lastExportLine(state)
            : t().backup.reminderNever}
        </small>
      </span>
      <button
        type="button"
        className="btn compact primary"
        onClick={() => void exportNow(w)}
      >
        {t().backup.exportNow}
      </button>
      <button
        type="button"
        className="icon-btn small"
        aria-label={t().backup.remindLater}
        onClick={() => void dismissBackupReminder()}
      >
        <X />
      </button>
    </div>
  );
}

/* ================================================================== Home */
// The same icons as the + menu and the history rows (EffectIcon).
const QUICK: Preset[] = ['INCOME', 'EXPENSE', 'TRANSFER', 'ALLOCATE'];

export function HomeScreen({ w, open, go }: ScreenProps) {
  useNeed(w, 'history', 'recurring', 'years');
  const { data, summary, transactions } = w;
  const segments = purposeSegments(w);
  const reversed = reversedIds(transactions);
  const recent = [...transactions]
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    .slice(0, 4);
  const say = t().home;
  const steps = [
    {
      done: data.accounts.length > 0,
      short: say.steps.account,
      title: say.steps.accountTitle,
      why: say.steps.accountWhy,
      cta: t().common.addAccount,
      action: () => open({ kind: 'new-account' }),
    },
    {
      done: w.buckets.length > 0,
      short: say.steps.bucket,
      title: say.steps.bucketTitle,
      why: say.steps.bucketWhy,
      cta: t().common.createBucket,
      action: () => open({ kind: 'new-bucket' }),
    },
    {
      // A history that failed to load says nothing about this step.
      done: transactions.length > 0 || Boolean(w.historyError),
      short: say.steps.movement,
      title: say.steps.movementTitle,
      why: say.steps.movementWhy,
      cta: t().common.recordTransaction,
      action: () => open({ kind: 'quick' }),
    },
    {
      // Recurrings that failed to load say nothing about this step either.
      done: w.recurring.length > 0 || Boolean(w.recurringError),
      short: say.steps.recurring,
      title: say.steps.recurringTitle,
      why: say.steps.recurringWhy,
      cta: t().common.createRecurring,
      action: () => open({ kind: 'movement', repeat: true }),
    },
  ];
  const [hidden, setHidden] = useState(() => setupHidden(data.userId));
  const [seen, setSeen] = useState(() => yearSeen(data.userId));
  const onSeen = (year: number) => {
    keepYearSeen(data.userId, year);
    setSeen(year);
  };
  const next = steps.find((step) => !step.done);
  const doneCount = steps.filter((step) => step.done).length;
  // The last two steps read the history and the recurrings: until they arrive
  // (or fail), the card would guess, so neither it nor the nudge shows.
  const known =
    (w.loaded.history || Boolean(w.historyError)) &&
    (w.loaded.recurring || Boolean(w.recurringError));
  const setup = known && Boolean(next) && !hidden;
  // Money can only be allocated inside the account it is in.
  const freeIn = (accountId: string) =>
    Number(
      data.accounts.find((item) => item.id === accountId)?.availableAmount ?? 0,
    );
  const roomy = data.accounts
    .filter((item) => Number(item.availableAmount) > 0)
    .sort((a, b) => Number(b.availableAmount) - Number(a.availableAmount));
  const free = roomy.reduce(
    (sum, item) => sum + Number(item.availableAmount),
    0,
  );
  const top = summary.gaps.find((gap) => freeIn(gap.bucket.accountId) > 0);

  return (
    <div className="screen">
      <section className="hero" aria-labelledby="hero-label">
        <p className="hero-label" id="hero-label">
          {say.worth}
        </p>
        <p className="hero-figure">
          <AnimatedAmount value={summary.worth} />
        </p>
        {summary.valued && (
          <p className={`hero-gain ${summary.gain < 0 ? 'out' : 'in'}`}>
            {summary.gain < 0 ? '▼' : '▲'} {signed(summary.gain)}
            <span>
              {` ${say.inMarket} · `}
              {Math.abs(percent(summary.gain, summary.total)).toLocaleString(
                locale(),
                { maximumFractionDigits: 1 },
              )}
              %
            </span>
          </p>
        )}
        <AllocationBar
          segments={segments}
          onPick={(id) => open({ kind: 'bucket', id })}
        />
        <dl className="hero-split">
          <div>
            <dt>{say.inBuckets}</dt>
            <dd>{money(summary.allocated)}</dd>
          </div>
          <div>
            <dt>{say.unallocated}</dt>
            <dd className={summary.unallocated < 0 ? 'short' : undefined}>
              {money(summary.unallocated)}
            </dd>
          </div>
        </dl>
      </section>

      <nav className="quick" aria-label={say.quickActions}>
        {QUICK.map((preset) => (
          <button
            key={preset}
            type="button"
            data-kind={preset.toLowerCase()}
            onClick={() => open({ kind: 'movement', preset })}
          >
            <span>
              <EffectIcon effect={preset} />
            </span>
            {t().presets[preset].title}
          </button>
        ))}
      </nav>

      <DueCard w={w} open={open} />

      <ShortWarnings w={w} open={open} />

      <BackupReminder w={w} />

      <YearCard w={w} go={go} prominent seen={seen} onSeen={onSeen} />

      {setup ? (
        <section className="card setup" aria-labelledby="setup-title">
          <header>
            <span className="setup-icon">
              <Sparkles />
            </span>
            <p className="setup-eyebrow">
              {say.setupStep(doneCount + 1, steps.length)}
            </p>
            <button
              type="button"
              className="icon-btn small"
              aria-label={say.hideSetup}
              onClick={() => {
                hideSetup(data.userId);
                setHidden(true);
              }}
            >
              <X />
            </button>
          </header>
          <h2 id="setup-title">{next!.title}</h2>
          <p className="setup-why">{next!.why}</p>
          <button
            type="button"
            className="btn primary wide"
            onClick={next!.action}
          >
            {next!.cta} <ArrowRight />
          </button>
          <ol className="setup-steps" aria-label={say.progress}>
            {steps.map((step, index) => (
              <li
                key={step.short}
                data-done={step.done ? '' : undefined}
                data-next={step === next ? '' : undefined}
              >
                <span className="step-mark">
                  {step.done ? <Check /> : index + 1}
                </span>
                {step.short}
              </li>
            ))}
          </ol>
        </section>
      ) : (
        known &&
        free > 0 && (
          <button
            type="button"
            className="card nudge"
            onClick={() =>
              open(
                top
                  ? {
                      kind: 'movement',
                      draft: {
                        from: accountSide(top.bucket.accountId),
                        to: bucketSide(top.bucket.id),
                        amount: Math.min(
                          freeIn(top.bucket.accountId),
                          top.left,
                        ).toFixed(2),
                      },
                    }
                  : {
                      kind: 'movement',
                      preset: 'ALLOCATE',
                      draft: { from: accountSide(roomy[0].id) },
                    },
              )
            }
          >
            <span className="nudge-icon">
              <PieChart />
            </span>
            <span>
              <b>{say.withoutBucket(money(free))}</b>
              <small>
                {top
                  ? say.allocateTo(top.bucket.name, money(top.left))
                  : say.givePurpose}
              </small>
            </span>
            <ArrowRight className="chev" />
          </button>
        )
      )}

      {w.buckets.length > 0 && (
        <section aria-labelledby="goals-title">
          <div className="section-head">
            <h2 id="goals-title">{t().tabs.finalidades}</h2>
            <button
              type="button"
              className="text-btn"
              onClick={() => go('finalidades')}
            >
              {say.seeAllBuckets}
            </button>
          </div>
          <div className="rail">
            {w.buckets.map((bucket, index) => (
              <GoalCard
                key={bucket.id}
                bucket={bucket}
                account={
                  data.accounts.length > 1
                    ? accountName(w, bucket.accountId)
                    : undefined
                }
                color={purposeColor(index)}
                onOpen={() => open({ kind: 'bucket', id: bucket.id })}
              />
            ))}
            <button
              type="button"
              className="goal-card add"
              onClick={() => open({ kind: 'new-bucket' })}
            >
              <Plus />
              {t().sheets.newBucket}
            </button>
          </div>
        </section>
      )}

      <UpcomingRail
        w={w}
        open={open}
        invite={!setup}
        onSeeAll={() => go('historico', 'recorrentes')}
      />

      {recent.length > 0 && (
        <section aria-labelledby="recent-title">
          <div className="section-head">
            <h2 id="recent-title">{t().common.recentTransactions}</h2>
            <button
              type="button"
              className="text-btn"
              onClick={() => go('historico')}
            >
              {say.seeAllTransactions}
            </button>
          </div>
          <div className="card list">
            {recent.map((item) => (
              <TxRow
                key={item.transactionId}
                item={item}
                accountOf={summary.accountOf}
                status={status(item, reversed)}
                onOpen={() =>
                  open({ kind: 'transaction', id: item.transactionId })
                }
              />
            ))}
          </div>
        </section>
      )}

      <YearCard w={w} go={go} prominent={false} seen={seen} onSeen={onSeen} />
    </div>
  );
}

/* ================================================================== Accounts */
export function AccountsScreen({ w, open, go }: ScreenProps) {
  useNeed(w, 'valuations');
  const { data, summary, valuations } = w;
  const places: Segment[] = data.accounts.map((item, index) => ({
    id: item.id,
    name: item.name,
    amount: Number(item.currentAmount),
    color: placeColor(index),
  }));
  return (
    <div className="screen">
      <header className="screen-head">
        <div>
          <p className="eyebrow">{t().accounts.eyebrow}</p>
          <h1>{t().tabs.contas}</h1>
        </div>
        <button
          type="button"
          className="pill-btn"
          onClick={() => open({ kind: 'new-account' })}
        >
          <Plus /> {t().accounts.new}
        </button>
      </header>
      {data.accounts.length ? (
        <>
          <section className="card summary">
            <p className="summary-label">{t().accounts.total}</p>
            <AnimatedAmount value={summary.total} className="summary-figure" />
            {summary.valued && (
              <p className={`summary-sub ${summary.gain < 0 ? 'out' : 'in'}`}>
                {t().accounts.worthToday(
                  money(summary.worth),
                  signed(summary.gain),
                )}
              </p>
            )}
            <AllocationBar
              segments={places}
              onPick={(id) => open({ kind: 'account', id })}
            />
            <Legend segments={places} />
          </section>
          <PortfolioCard w={w} go={go} />
          {data.accounts.map((account, index) => (
            <section
              key={account.id}
              className="card account-group"
              aria-label={account.name}
            >
              <AccountRow
                account={account}
                color={placeColor(index)}
                share={percent(account.currentAmount, summary.total)}
                valuations={valuations[account.id] || []}
                onOpen={() => open({ kind: 'account', id: account.id })}
              />
              {account.buckets.length > 0 && (
                <>
                  <AccountSplit
                    account={account}
                    segments={accountSegments(w, account)}
                    onPick={(id) => open({ kind: 'bucket', id })}
                  />
                  <div className="account-buckets">
                    {account.buckets.map((bucket) => (
                      <BucketRow
                        key={bucket.id}
                        bucket={bucket}
                        color={bucketColor(w, bucket.id)}
                        onOpen={() => open({ kind: 'bucket', id: bucket.id })}
                      />
                    ))}
                  </div>
                </>
              )}
              <button
                type="button"
                className="text-btn account-add"
                onClick={() =>
                  open({ kind: 'new-bucket', accountId: account.id })
                }
              >
                <Plus /> {t().common.bucketIn(account.name)}
              </button>
            </section>
          ))}
          <p className="footnote">{t().accounts.footnote}</p>
        </>
      ) : (
        <Empty
          icon={<Landmark />}
          title={t().accounts.emptyTitle}
          text={t().accounts.emptyText}
          action={
            <button
              type="button"
              className="btn primary"
              onClick={() => open({ kind: 'new-account' })}
            >
              <Plus /> {t().common.addAccount}
            </button>
          }
        />
      )}
    </div>
  );
}

/* ================================================================== Buckets */
// The buckets in use, and the goals already spent (#finalidades/conquistas).
// The second stays in reach with no bucket left: an archived one keeps its
// achieved goals.
type BucketsView = 'finalidades' | 'conquistas';
const bucketsViews = (
  say = t().achieved,
): { value: BucketsView; label: string }[] => [
  { value: 'finalidades', label: say.buckets },
  { value: 'conquistas', label: say.title },
];

export function BucketsScreen({
  w,
  open,
  go,
  view: hashView,
}: ScreenProps & { view: string }) {
  const view: BucketsView =
    hashView === 'conquistas' ? 'conquistas' : 'finalidades';
  const setView = (next: BucketsView) =>
    go('finalidades', next === 'conquistas' ? next : '');
  return (
    <div className="screen">
      <header className="screen-head">
        <div>
          <p className="eyebrow">
            {view === 'conquistas' && w.completed.length > 0
              ? t().achieved.count(w.completed.length)
              : t().buckets.eyebrow}
          </p>
          <h1>{t().tabs.finalidades}</h1>
        </div>
        {view === 'finalidades' && (
          <button
            type="button"
            className="pill-btn"
            onClick={() => open({ kind: 'new-bucket' })}
          >
            <Plus /> {t().buckets.new}
          </button>
        )}
      </header>
      <div className="view-tabs" role="tablist" aria-label={t().achieved.view}>
        {bucketsViews().map((item) => (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={view === item.value}
            onClick={() => setView(item.value)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {view === 'finalidades' ? (
        <BucketsInUse w={w} open={open} />
      ) : (
        <AchievedList w={w} open={open} />
      )}
    </div>
  );
}

function BucketsInUse({ w, open }: { w: Wealth; open: Open }) {
  const { data, summary } = w;
  const segments = purposeSegments(w);
  return (
    <>
      {w.buckets.length ? (
        <>
          <section className="card summary">
            <p className="summary-label">{t().home.inBuckets}</p>
            <AnimatedAmount
              value={summary.allocated}
              className="summary-figure"
            />
            <p className="summary-sub">
              {t().buckets.share(
                percent(summary.allocated, summary.total).toFixed(0),
              )}
            </p>
            <AllocationBar
              segments={segments}
              onPick={(id) => open({ kind: 'bucket', id })}
            />
            <Legend segments={segments} />
          </section>
          {data.accounts
            .filter((account) => account.buckets.length > 0)
            .map((account) => {
              const free = Number(account.availableAmount);
              return (
                <section
                  key={account.id}
                  className="bucket-group"
                  aria-label={t().buckets.bucketsIn(account.name)}
                >
                  <div className="section-head">
                    <h2>{account.name}</h2>
                    <button
                      type="button"
                      className={`free-pill${free < 0 ? ' short' : ''}`}
                      onClick={() =>
                        free > 0
                          ? open({
                              kind: 'movement',
                              preset: 'ALLOCATE',
                              draft: { from: accountSide(account.id) },
                            })
                          : open({ kind: 'account', id: account.id })
                      }
                    >
                      {free < 0 && <AlertTriangle aria-hidden="true" />}
                      {free < 0
                        ? t().buckets.over(money(-free))
                        : t().common.toAllocate(money(free))}
                    </button>
                  </div>
                  {free < 0 && (
                    <p className="warn-note">
                      <AlertTriangle aria-hidden="true" />
                      {t().buckets.exceed(money(account.currentAmount))}
                    </p>
                  )}
                  <div className="card list">
                    {account.buckets.map((bucket) => (
                      <BucketRow
                        key={bucket.id}
                        bucket={bucket}
                        color={bucketColor(w, bucket.id)}
                        onOpen={() => open({ kind: 'bucket', id: bucket.id })}
                      />
                    ))}
                  </div>
                </section>
              );
            })}
          <p className="footnote">{t().buckets.footnote}</p>
        </>
      ) : (
        <Empty
          icon={<Target />}
          title={t().buckets.emptyTitle}
          text={t().buckets.emptyText}
          action={
            <button
              type="button"
              className="btn primary"
              onClick={() => open({ kind: 'new-bucket' })}
            >
              <Plus /> {t().common.createBucket}
            </button>
          }
        />
      )}
    </>
  );
}

/* ================================================================== History */
const filters = (
  say = t().historyScreen,
): { value: string; label: string }[] => [
  { value: '', label: say.all },
  { value: 'INCOME', label: say.income },
  { value: 'EXPENSE', label: say.expenses },
  { value: 'TRANSFER', label: say.transfers },
];
// Movements already recorded, and the recurring ones still to come.
type HistoryView = 'movimentos' | 'recorrentes';
const views = (
  say = t().historyScreen,
): { value: HistoryView; label: string }[] => [
  { value: 'movimentos', label: say.transactions },
  { value: 'recorrentes', label: say.recurring },
];

export function HistoryScreen({
  w,
  open,
  go,
  view: hashView,
}: ScreenProps & { view: string }) {
  const view: HistoryView =
    hashView === 'recorrentes' ? 'recorrentes' : 'movimentos';
  const setView = (next: HistoryView) =>
    go('historico', next === 'recorrentes' ? next : '');
  useNeed(w, view === 'recorrentes' ? 'recurring' : 'history');
  const recurring = w.recurring.length;
  return (
    <div className="screen">
      <header className="screen-head">
        <div>
          <p className="eyebrow">
            {view === 'movimentos'
              ? t().historyScreen.transactionCount(w.historyTotal)
              : t().historyScreen.recurringCount(recurring)}
          </p>
          <h1>{t().tabs.historico}</h1>
        </div>
        {view === 'recorrentes' && recurring > 0 && (
          <button
            type="button"
            className="pill-btn"
            onClick={() => open({ kind: 'movement', repeat: true })}
          >
            <Plus /> {t().historyScreen.new}
          </button>
        )}
      </header>
      <div
        className="view-tabs"
        role="tablist"
        aria-label={t().historyScreen.view}
      >
        {views().map((item) => (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={view === item.value}
            onClick={() => setView(item.value)}
          >
            {item.label}
            {item.value === 'recorrentes' && w.due.length > 0 && (
              <span
                className="due-count"
                aria-label={t().common.toConfirm(w.due.length)}
              >
                {w.due.length}
              </span>
            )}
          </button>
        ))}
      </div>
      {view === 'movimentos' ? (
        <MovementHistory w={w} open={open} go={go} />
      ) : (
        <RecurringList w={w} open={open} />
      )}
    </div>
  );
}

// Rows put on screen at a time. Thousands of loaded movements are filtered in
// full, but only drawn a page at a time as the end of the list nears.
export const HISTORY_ROWS = 50;

function MovementHistory({ w, open }: ScreenProps) {
  const [query, setQuery] = useState('');
  const [type, setType] = useState('');
  const [shown, setShown] = useState(HISTORY_ROWS);
  // Typing stays quick: the list follows a moment later when it is long.
  const deferredQuery = useDeferredValue(query);
  const end = useRef<HTMLDivElement>(null);
  const reversed = reversedIds(w.transactions);
  const found = search(w.transactions, deferredQuery, type);
  const groups = groupByDay(found.slice(0, shown));
  const moreToShow = found.length > shown;
  const now = new Date();
  const sum = monthTotals(found, now);
  const { hasMoreHistory, historyLoading, historyMoreError } = w;
  const complete = monthComplete(w.transactions, now, hasMoreHistory);
  const monthName = now.toLocaleDateString(locale(), { month: 'long' });
  const say = t().historyScreen;
  const searched = query.trim();
  const look = (next: { query?: string; type?: string }) => {
    if (next.query !== undefined) setQuery(next.query);
    if (next.type !== undefined) setType(next.type);
    setShown(HISTORY_ROWS);
  };
  const reachedEnd = useEffectEvent(() => {
    if (moreToShow) setShown((current) => current + HISTORY_ROWS);
    else void w.loadMoreHistory();
  });
  const fetchable = hasMoreHistory && !historyLoading && !historyMoreError;
  // As the end of the list comes into view, the next rows already loaded are
  // drawn, or else the next page is asked for. The observer is set up again
  // after each step, and it reports at once if the end is still in view (a
  // short page, or a search that matched none of it), so the list keeps
  // filling until the screen is full or the history ends. After a failure it
  // waits for the person to try again.
  useEffect(() => {
    const target = end.current;
    if (!target || !(moreToShow || fetchable)) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) reachedEnd();
      },
      { rootMargin: '600px 0px' },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [moreToShow, fetchable, shown, w.transactions.length]);
  if (!w.loaded.history && !w.historyError) return <SkeletonList rows={5} />;
  // Nothing counted has no direction: '€0.00', not '+€0.00' or '−€0.00'.
  const signed = (sign: string, value: number) =>
    value ? `${sign}${money(value)}` : money(value);
  const cards: { key: string; label: string; value: string; tone: string }[] =
    type === 'INCOME'
      ? [
          {
            key: 'in',
            label: say.incomeIn(monthName),
            value: signed('+', sum.income),
            tone: 'in',
          },
        ]
      : type === 'EXPENSE'
        ? [
            {
              key: 'out',
              label: say.expensesIn(monthName),
              value: signed('−', sum.expense),
              tone: 'out',
            },
          ]
        : type === 'TRANSFER'
          ? [
              {
                key: 'move',
                label: say.transfersIn(monthName),
                value: money(sum.transfer),
                tone: 'move',
              },
            ]
          : [
              {
                key: 'in',
                label: say.incomeIn(monthName),
                value: signed('+', sum.income),
                tone: 'in',
              },
              {
                key: 'out',
                label: say.expensesIn(monthName),
                value: signed('−', sum.expense),
                tone: 'out',
              },
            ];
  return (
    <>
      {w.historyError && <p className="alert">{w.historyError}</p>}
      {w.transactions.length ? (
        <>
          <div className="search">
            <Search aria-hidden="true" />
            <input
              type="search"
              aria-label={say.searchLabel}
              placeholder={say.search}
              value={query}
              onChange={(event) => look({ query: event.target.value })}
            />
          </div>
          <Segmented
            label={say.filter}
            options={filters()}
            value={type}
            onChange={(next) => look({ type: next })}
          />
          <dl className="totals" data-count={cards.length}>
            {cards.map((card) => (
              <div key={card.key}>
                <dt>{card.label}</dt>
                <dd className={card.tone}>{card.value}</dd>
              </div>
            ))}
          </dl>
          {!complete && (
            <p className="footnote totals-note">
              {say.monthPartial(monthName)}
            </p>
          )}
          {found.length === 0 && (
            <Empty
              icon={<SearchX />}
              title={searched ? say.noMatchFor(searched) : say.noMatchType}
              text={say.noMatchText}
              action={
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => look({ query: '', type: '' })}
                >
                  <X /> {say.clearSearch}
                </button>
              }
            />
          )}
          {groups.map((group) => {
            const net = dayNet(group.items);
            const netText =
              (net > 0 ? '+' : net < 0 ? '−' : '') + money(Math.abs(net));
            const head = dayHeading(group.day, now);
            return (
              <section key={group.day} className="day">
                <h2 className="day-head">
                  <span className="day-title">
                    <b>{head.title}</b>
                    {head.detail && <small>{head.detail}</small>}
                  </span>
                  <span
                    className="day-net"
                    data-tone={net > 0 ? 'in' : net < 0 ? 'out' : undefined}
                    aria-label={say.dayNet(netText)}
                  >
                    {netText}
                  </span>
                </h2>
                <div className="card list">
                  {group.items.map((item) => (
                    <TxRow
                      key={item.transactionId}
                      item={item}
                      accountOf={w.summary.accountOf}
                      status={status(item, reversed)}
                      recorded={recordedElsewhere(item, w.device)}
                      onOpen={() =>
                        open({ kind: 'transaction', id: item.transactionId })
                      }
                    />
                  ))}
                </div>
              </section>
            );
          })}
          {(moreToShow || hasMoreHistory) && (
            <div ref={end} className="list-end" aria-live="polite">
              {moreToShow ? (
                <button
                  type="button"
                  className="btn ghost wide"
                  onClick={() => setShown((current) => current + HISTORY_ROWS)}
                >
                  {say.showMore}
                </button>
              ) : historyMoreError ? (
                <>
                  <p className="footnote">{historyMoreError}</p>
                  <button
                    type="button"
                    className="btn ghost wide"
                    onClick={() => void w.loadMoreHistory()}
                  >
                    {t().common.retry}
                  </button>
                </>
              ) : (
                <p className="footnote">{say.loadingMore}</p>
              )}
            </div>
          )}
        </>
      ) : (
        !w.historyError && (
          <Empty
            icon={<History />}
            title={say.emptyTitle}
            text={say.emptyText}
            action={
              <button
                type="button"
                className="btn primary"
                onClick={() => open({ kind: 'quick' })}
              >
                <Plus /> {t().common.recordTransaction}
              </button>
            }
          />
        )
      )}
    </>
  );
}
