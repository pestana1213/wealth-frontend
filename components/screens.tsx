'use client';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Check,
  History,
  Landmark,
  PieChart,
  Plus,
  Search,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import { AnimatedAmount } from '@/components/animated-amount';
import { DueCard, RecurringList, UpcomingRail } from '@/components/recurring';
import { Empty, Money, Segmented, SkeletonList } from '@/components/kit';
import {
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
  type Open,
} from '@/components/flows';
import { groupByDay, reversedIds, search, totals } from '@/lib/history';
import { money, percent, signed } from '@/lib/format';
import { accountSide, bucketSide, type Preset } from '@/lib/movement';
import { placeColor, purposeColor } from '@/lib/palette';
import type { Transaction } from '@/lib/types';
import { useNeed, type Wealth } from '@/lib/use-wealth';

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
              {account.name}: alocado a mais{' '}
              {money(-Number(account.availableAmount))}
            </b>
            <small>As finalidades somam mais do que o saldo da conta.</small>
          </span>
          <ArrowRight className="chev" />
        </button>
      ))}
    </>
  );
}

/* ================================================================== Início */
const QUICK: { preset: Preset; label: string; icon: typeof Plus }[] = [
  { preset: 'INCOME', label: 'Entrada', icon: ArrowDownLeft },
  { preset: 'EXPENSE', label: 'Saída', icon: ArrowUpRight },
  { preset: 'TRANSFER', label: 'Transferir', icon: ArrowLeftRight },
  { preset: 'ALLOCATE', label: 'Alocar', icon: PieChart },
];

export function HomeScreen({ w, open, go }: ScreenProps) {
  useNeed(w, 'history', 'recurring');
  const { data, summary, transactions } = w;
  const segments = purposeSegments(w);
  const reversed = reversedIds(transactions);
  const recent = [...transactions]
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    .slice(0, 4);
  const steps = [
    {
      done: data.accounts.length > 0,
      short: 'Conta',
      title: 'Adiciona a tua primeira conta',
      why: 'Diz onde está o teu dinheiro: um banco, uma corretora, um mealheiro.',
      cta: 'Adicionar conta',
      action: () => open({ kind: 'new-account' }),
    },
    {
      done: w.buckets.length > 0,
      short: 'Finalidade',
      title: 'Cria uma finalidade',
      why: 'Dá um destino a parte do dinheiro, como Emergência ou Férias, e acompanha quanto falta.',
      cta: 'Criar finalidade',
      action: () => open({ kind: 'new-bucket' }),
    },
    {
      // A history that failed to load says nothing about this step.
      done: transactions.length > 0 || Boolean(w.historyError),
      short: 'Movimento',
      title: 'Regista o primeiro movimento',
      why: 'Sempre que recebes, gastas ou mudas dinheiro de sítio, regista-o para os saldos ficarem certos.',
      cta: 'Registar movimento',
      action: () => open({ kind: 'quick' }),
    },
    {
      // Recurrings that failed to load say nothing about this step either.
      done: w.recurring.length > 0 || Boolean(w.recurringError),
      short: 'Recorrente',
      title: 'Regista o que se repete',
      why: 'Renda, salário, subscrições: cria-os uma vez e, quando chegar o dia, confirmas com um toque.',
      cta: 'Criar recorrente',
      action: () => open({ kind: 'movement', repeat: true }),
    },
  ];
  const [hidden, setHidden] = useState(() => setupHidden(data.userId));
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
          Património
        </p>
        <p className="hero-figure">
          <AnimatedAmount value={summary.worth} />
        </p>
        {summary.valued && (
          <p className={`hero-gain ${summary.gain < 0 ? 'out' : 'in'}`}>
            {summary.gain < 0 ? '▼' : '▲'} {signed(summary.gain)}
            <span>
              {' '}
              no mercado ·{' '}
              {Math.abs(percent(summary.gain, summary.total)).toLocaleString(
                'pt-PT',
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
            <dt>Com finalidade</dt>
            <dd>{money(summary.allocated)}</dd>
          </div>
          <div>
            <dt>Por alocar</dt>
            <dd className={summary.unallocated < 0 ? 'short' : undefined}>
              {money(summary.unallocated)}
            </dd>
          </div>
        </dl>
      </section>

      <nav className="quick" aria-label="Ações rápidas">
        {QUICK.map((item) => (
          <button
            key={item.preset}
            type="button"
            data-kind={item.preset.toLowerCase()}
            onClick={() => open({ kind: 'movement', preset: item.preset })}
          >
            <span>
              <item.icon />
            </span>
            {item.label}
          </button>
        ))}
      </nav>

      <DueCard w={w} open={open} />

      <ShortWarnings w={w} open={open} />

      {setup ? (
        <section className="card setup" aria-labelledby="setup-title">
          <header>
            <span className="setup-icon">
              <Sparkles />
            </span>
            <p className="setup-eyebrow">
              Configurar o wealth · passo {doneCount + 1} de {steps.length}
            </p>
            <button
              type="button"
              className="icon-btn small"
              aria-label="Esconder os primeiros passos"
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
          <ol className="setup-steps" aria-label="Progresso">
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
              <b>{money(free)} sem finalidade</b>
              <small>
                {top
                  ? `Alocar a ${top.bucket.name} — faltam ${money(top.left)}`
                  : 'Dá-lhes um destino em dois toques.'}
              </small>
            </span>
            <ArrowRight className="chev" />
          </button>
        )
      )}

      {w.buckets.length > 0 && (
        <section aria-labelledby="goals-title">
          <div className="section-head">
            <h2 id="goals-title">Finalidades</h2>
            <button
              type="button"
              className="text-btn"
              onClick={() => go('finalidades')}
            >
              Ver todas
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
              Nova finalidade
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
            <h2 id="recent-title">Últimos movimentos</h2>
            <button
              type="button"
              className="text-btn"
              onClick={() => go('historico')}
            >
              Ver tudo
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
    </div>
  );
}

/* ================================================================== Contas */
export function AccountsScreen({ w, open }: ScreenProps) {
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
          <p className="eyebrow">Onde está o dinheiro</p>
          <h1>Contas</h1>
        </div>
        <button
          type="button"
          className="pill-btn"
          onClick={() => open({ kind: 'new-account' })}
        >
          <Plus /> Nova
        </button>
      </header>
      {data.accounts.length ? (
        <>
          <section className="card summary">
            <p className="summary-label">Total nas contas</p>
            <Money value={summary.total} className="summary-figure" />
            {summary.valued && (
              <p className={`summary-sub ${summary.gain < 0 ? 'out' : 'in'}`}>
                Valem {money(summary.worth)} hoje ({signed(summary.gain)})
              </p>
            )}
            <AllocationBar
              segments={places}
              onPick={(id) => open({ kind: 'account', id })}
            />
            <Legend segments={places} />
          </section>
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
                <Plus /> Finalidade em {account.name}
              </button>
            </section>
          ))}
          <p className="footnote">
            As finalidades são fatias do saldo de cada conta. Toca numa conta de
            investimento para registares quanto vale hoje.
          </p>
        </>
      ) : (
        <Empty
          icon={<Landmark />}
          title="Ainda sem contas"
          text="Começa por onde o dinheiro está: um banco, uma corretora, um mealheiro."
          action={
            <button
              type="button"
              className="btn primary"
              onClick={() => open({ kind: 'new-account' })}
            >
              <Plus /> Adicionar conta
            </button>
          }
        />
      )}
    </div>
  );
}

/* ================================================================== Finalidades */
export function BucketsScreen({ w, open }: ScreenProps) {
  const { data, summary } = w;
  const segments = purposeSegments(w);
  return (
    <div className="screen">
      <header className="screen-head">
        <div>
          <p className="eyebrow">Para que serve o dinheiro</p>
          <h1>Finalidades</h1>
        </div>
        <button
          type="button"
          className="pill-btn"
          onClick={() => open({ kind: 'new-bucket' })}
        >
          <Plus /> Nova
        </button>
      </header>
      {w.buckets.length ? (
        <>
          <section className="card summary">
            <p className="summary-label">Com finalidade</p>
            <Money value={summary.allocated} className="summary-figure" />
            <p className="summary-sub">
              {percent(summary.allocated, summary.total).toFixed(0)}% do que
              tens nas contas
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
                  aria-label={`Finalidades em ${account.name}`}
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
                        ? `${money(-free)} a mais`
                        : `${money(free)} por alocar`}
                    </button>
                  </div>
                  {free < 0 && (
                    <p className="warn-note">
                      <AlertTriangle aria-hidden="true" />
                      Estas finalidades somam mais do que os{' '}
                      {money(account.currentAmount)} da conta.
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
          <p className="footnote">
            Cada finalidade é uma fatia do saldo de uma conta, e os objetivos de
            uma finalidade leem todos o mesmo saldo. Alocar não muda o total.
          </p>
        </>
      ) : (
        <Empty
          icon={<Target />}
          title="Dá um destino ao dinheiro"
          text="Casa, emergência, férias: cada finalidade é parte do dinheiro de uma conta. O total não muda, só fica organizado — e podes definir vários objetivos para cada uma."
          action={
            <button
              type="button"
              className="btn primary"
              onClick={() => open({ kind: 'new-bucket' })}
            >
              <Plus /> Criar finalidade
            </button>
          }
        />
      )}
    </div>
  );
}

/* ================================================================== Histórico */
const FILTERS: { value: string; label: string }[] = [
  { value: '', label: 'Tudo' },
  { value: 'INCOME', label: 'Entradas' },
  { value: 'EXPENSE', label: 'Saídas' },
  { value: 'TRANSFER', label: 'Transf.' },
];
// Movements already recorded, and the recurring ones still to come.
type HistoryView = 'movimentos' | 'recorrentes';
const VIEWS: { value: HistoryView; label: string }[] = [
  { value: 'movimentos', label: 'Movimentos' },
  { value: 'recorrentes', label: 'Recorrentes' },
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
              ? `${w.historyTotal} movimentos`
              : `${recurring} ${recurring === 1 ? 'recorrente' : 'recorrentes'}`}
          </p>
          <h1>Histórico</h1>
        </div>
        {view === 'recorrentes' && recurring > 0 && (
          <button
            type="button"
            className="pill-btn"
            onClick={() => open({ kind: 'movement', repeat: true })}
          >
            <Plus /> Novo
          </button>
        )}
      </header>
      <div className="view-tabs" role="tablist" aria-label="Ver">
        {VIEWS.map((item) => (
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
                aria-label={`${w.due.length} por confirmar`}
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

function MovementHistory({ w, open }: ScreenProps) {
  const [query, setQuery] = useState('');
  const [type, setType] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const reversed = reversedIds(w.transactions);
  const found = search(w.transactions, query, type);
  const groups = groupByDay(found);
  const sum = totals(found);
  const { hasMoreHistory, historyLoading, historyMoreError } = w;
  const reachedEnd = useEffectEvent(() => void w.loadMoreHistory());
  // The next page is asked for as the end of the list comes into view. The
  // observer is set up again after each page lands, and it reports at once if
  // the end is still in view (a short page, or a search that matched none of
  // it), so the list keeps filling until the screen is full or the history
  // ends. After a failure it waits for the person to try again.
  useEffect(() => {
    const target = end.current;
    if (!target || !hasMoreHistory || historyLoading || historyMoreError)
      return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) reachedEnd();
      },
      { rootMargin: '300px 0px' },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMoreHistory, historyLoading, historyMoreError]);
  if (!w.loaded.history && !w.historyError) return <SkeletonList rows={5} />;
  return (
    <>
      {w.historyError && <p className="alert">{w.historyError}</p>}
      {w.transactions.length ? (
        <>
          <div className="search">
            <Search aria-hidden="true" />
            <input
              type="search"
              aria-label="Pesquisar movimentos"
              placeholder="Pesquisar"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <Segmented
            label="Filtrar por tipo"
            options={FILTERS}
            value={type}
            onChange={setType}
          />
          <dl className="totals">
            <div>
              <dt>Entradas</dt>
              <dd className="in">+{money(sum.income)}</dd>
            </div>
            <div>
              <dt>Saídas</dt>
              <dd className="out">−{money(sum.expense)}</dd>
            </div>
          </dl>
          {groups.length === 0 && !hasMoreHistory && (
            <p className="footnote">Nenhum movimento corresponde à pesquisa.</p>
          )}
          {groups.map((group) => (
            <section key={group.day} className="day">
              <h2>{group.label}</h2>
              <div className="card list">
                {group.items.map((item) => (
                  <TxRow
                    key={item.transactionId}
                    item={item}
                    accountOf={w.summary.accountOf}
                    status={status(item, reversed)}
                    onOpen={() =>
                      open({ kind: 'transaction', id: item.transactionId })
                    }
                  />
                ))}
              </div>
            </section>
          ))}
          {hasMoreHistory && (
            <div ref={end} aria-live="polite">
              {historyMoreError ? (
                <>
                  <p className="footnote">{historyMoreError}</p>
                  <button
                    type="button"
                    className="btn ghost wide"
                    onClick={() => void w.loadMoreHistory()}
                  >
                    Tentar outra vez
                  </button>
                </>
              ) : (
                <p className="footnote">A carregar mais movimentos…</p>
              )}
            </div>
          )}
        </>
      ) : (
        !w.historyError && (
          <Empty
            icon={<History />}
            title="Ainda não há movimentos"
            text="Regista a primeira entrada, saída ou transferência e ela aparece aqui."
            action={
              <button
                type="button"
                className="btn primary"
                onClick={() => open({ kind: 'quick' })}
              >
                <Plus /> Registar movimento
              </button>
            }
          />
        )
      )}
    </>
  );
}
