'use client';
import { useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CalendarClock,
  Landmark,
  LogOut,
  Pencil,
  PieChart,
  Plus,
  Repeat,
  Target,
  Trash2,
  TrendingUp,
  Undo2,
} from 'lucide-react';
import {
  Alert,
  AmountInput,
  Chip,
  Chips,
  Field,
  Money,
  Ring,
  Segmented,
  SkeletonList,
  Switch,
  type ChipOption,
} from '@/components/kit';
import {
  AccountSplit,
  BucketRow,
  EffectIcon,
  MovementIcon,
  movementRoute,
  movementTitle,
  noteOf,
  TxRow,
  UNALLOCATED_SEGMENT,
  type Segment,
} from '@/components/parts';
import { ValuationChart, investedOf } from '@/components/valuation-chart';
import { NativeSettings } from '@/components/native-settings';
import { ServerSettings } from '@/components/server-settings';
import {
  DateTile,
  RecurringsFor,
  ScheduleFields,
  signOf,
} from '@/components/recurring';
import {
  day,
  initial,
  money,
  monthYear,
  parseAmount,
  percent,
  signed,
  today,
  yesterday,
} from '@/lib/format';
import { goalLine, progressOf } from '@/lib/goals';
import { reversedIds } from '@/lib/history';
import {
  accountSide,
  blankDraft,
  blocker,
  bucketSide,
  EFFECT_LABEL,
  effectOf,
  missing,
  outline,
  OUTSIDE,
  presetDraft,
  toMovement,
  type Draft,
  type Preset,
} from '@/lib/movement';
import { OVERFLOW, placeColor, purposeColor } from '@/lib/palette';
import {
  blankSchedule,
  dueGroups,
  fromKey,
  recurringBody,
  recurringEffect,
  recurringPatch,
  routeOf,
  scheduleOf,
  scheduleText,
  shortDay,
  toKey,
  type DueGroup,
  type Schedule,
} from '@/lib/recurring';
import { isNative } from '@/lib/platform';
import type { Theme } from '@/lib/theme';
import {
  ACCOUNT_TYPES,
  CATEGORIES,
  categoryLabel,
  type Account,
  type AccountType,
  type BucketUpdate,
  type ConfirmBody,
  type GoalUpdate,
} from '@/lib/types';
import { useNeed, type Wealth } from '@/lib/use-wealth';

export type SheetState =
  | { kind: 'quick' }
  // repeat opens the form as a recurring movement.
  | {
      kind: 'movement';
      preset?: Preset;
      draft?: Partial<Draft>;
      repeat?: boolean;
    }
  | { kind: 'recurring'; id: string }
  // The oldest waiting occurrence of one recurring.
  | { kind: 'due'; id: string }
  | { kind: 'account'; id: string }
  | { kind: 'bucket'; id: string }
  | { kind: 'transaction'; id: string }
  | { kind: 'new-account' }
  | { kind: 'new-bucket'; accountId?: string }
  | { kind: 'new-goal'; bucketId?: string }
  | { kind: 'settings' };
export type Open = (state: SheetState) => void;

type FlowProps = { w: Wealth; open: Open; close: () => void };

// Entry points into the movement form. They only point it somewhere: the type
// of what is saved follows from the sides chosen.
const PRESET_INFO: Record<Preset, { title: string; hint: string }> = {
  INCOME: {
    title: 'Entrada',
    hint: 'Dinheiro novo: salário, reembolso, juros.',
  },
  EXPENSE: {
    title: 'Saída',
    hint: 'Dinheiro que gastaste ou saiu.',
  },
  TRANSFER: {
    title: 'Transferir',
    hint: 'Entre contas, ou para uma finalidade noutra conta.',
  },
  ALLOCATE: {
    title: 'Alocar',
    hint: 'Dar um destino ao dinheiro, sem sair da conta.',
  },
};
const PRESET_EFFECT = {
  INCOME: 'INCOME',
  EXPENSE: 'EXPENSE',
  TRANSFER: 'TRANSFER',
  ALLOCATE: 'ALLOCATE',
} as const;

// Buckets keep one colour wherever they appear: their place in the flat list.
export const bucketColor = (w: Wealth, id: string) => {
  const index = w.buckets.findIndex((item) => item.id === id);
  return index < 0 ? OVERFLOW : purposeColor(index);
};
export const accountName = (w: Wealth, id: string) =>
  w.data.accounts.find((item) => item.id === id)?.name ?? '';

// One account's buckets and what is left free, for its allocation bar.
export function accountSegments(w: Wealth, account: Account): Segment[] {
  return [
    ...account.buckets.map((bucket) => ({
      id: bucket.id,
      name: bucket.name,
      amount: Number(bucket.currentAmount),
      color: bucketColor(w, bucket.id),
    })),
    UNALLOCATED_SEGMENT(Number(account.availableAmount)),
  ];
}

export function sheetTitle(
  state: SheetState,
  w: Wealth,
): {
  title: string;
  subtitle?: string;
} {
  switch (state.kind) {
    case 'quick':
      return { title: 'O que queres fazer?' };
    case 'movement':
      return state.repeat
        ? { title: 'Novo recorrente', subtitle: 'Um movimento que se repete.' }
        : { title: 'Registar movimento' };
    case 'recurring':
      return {
        title:
          w.recurring.find((item) => item.id === state.id)?.name ??
          'Recorrente',
        subtitle: 'Recorrente',
      };
    case 'due':
      return {
        title:
          w.due.find((item) => item.recurringId === state.id)?.name ??
          'Recorrente',
        subtitle: 'Por confirmar',
      };
    case 'account':
      return {
        title: accountName(w, state.id) || 'Conta',
        subtitle: 'Conta',
      };
    case 'bucket': {
      const bucket = w.buckets.find((item) => item.id === state.id);
      const account = bucket ? accountName(w, bucket.accountId) : '';
      return {
        title: bucket?.name ?? 'Finalidade',
        subtitle: account ? `Finalidade em ${account}` : 'Finalidade',
      };
    }
    case 'transaction':
      return { title: 'Movimento' };
    case 'new-account':
      return {
        title: 'Nova conta',
        subtitle: 'Um sítio onde tens dinheiro.',
      };
    case 'new-bucket':
      return {
        title: 'Nova finalidade',
        subtitle: 'Um destino para parte do dinheiro de uma conta.',
      };
    case 'new-goal':
      return { title: 'Novo objetivo', subtitle: 'Quanto queres juntar.' };
    case 'settings':
      return { title: 'Definições' };
  }
}

const accountChips = (items: Account[]): ChipOption[] =>
  items.map((item, index) => ({
    id: item.id,
    label: item.name,
    sub: money(item.currentAmount),
    color: placeColor(index),
  }));
const bucketChips = (w: Wealth): ChipOption[] =>
  w.buckets.map((item, index) => ({
    id: item.id,
    label: item.name,
    sub: `${accountName(w, item.accountId)} · ${money(item.currentAmount)}`,
    color: purposeColor(index),
  }));

function Footer({ children }: { children: ReactNode }) {
  return <div className="sheet-foot">{children}</div>;
}

/* ================================================================== Quick add */
export function QuickAdd({ w, open }: FlowProps) {
  return (
    <div className="quick-sheet">
      <div className="tiles">
        {(Object.keys(PRESET_INFO) as Preset[]).map((preset) => {
          const info = PRESET_INFO[preset];
          const blocked = blocker(preset, w.places);
          return (
            <button
              key={preset}
              type="button"
              className="tile"
              data-kind={preset.toLowerCase()}
              onClick={() => open({ kind: 'movement', preset })}
            >
              <span className="tile-icon">
                <EffectIcon effect={PRESET_EFFECT[preset]} />
              </span>
              <b>{info.title}</b>
              <small>{blocked || info.hint}</small>
            </button>
          );
        })}
      </div>
      <p className="sheet-section-label">Criar</p>
      <div className="create-list">
        <button type="button" onClick={() => open({ kind: 'new-account' })}>
          <Landmark /> Conta
        </button>
        <button
          type="button"
          disabled={!w.data.accounts.length}
          onClick={() => open({ kind: 'new-bucket' })}
        >
          <PieChart /> Finalidade
        </button>
        <button
          type="button"
          disabled={!w.buckets.length}
          onClick={() => open({ kind: 'new-goal' })}
        >
          <Target /> Objetivo
        </button>
        <button
          type="button"
          disabled={!w.data.accounts.length}
          onClick={() => open({ kind: 'movement', repeat: true })}
        >
          <Repeat /> Recorrente
        </button>
      </div>
    </div>
  );
}

/* ================================================================== Movement */
// One side of a movement: outside the app, an account, or one of its buckets,
// listed under the account they belong to.
function SidePicker({
  w,
  label,
  outside,
  value,
  exclude,
  onChange,
}: {
  w: Wealth;
  label: string;
  outside: string;
  value: string;
  exclude: string;
  onChange: (key: string) => void;
}) {
  const chip = (option: ChipOption) =>
    option.id === exclude ? null : (
      <Chip
        key={option.id}
        option={option}
        pressed={value === option.id}
        onPick={onChange}
      />
    );
  return (
    <fieldset className="field side-picker">
      <legend className="field-label">{label}</legend>
      <div className="chips">
        {chip({
          id: OUTSIDE,
          label: 'Fora',
          sub: outside,
          color: OVERFLOW,
          hatched: true,
        })}
      </div>
      {w.data.accounts.map((account, index) => (
        <div className="side-group" key={account.id}>
          <div className="chips">
            {chip({
              id: accountSide(account.id),
              label: account.name,
              sub: money(account.currentAmount),
              color: placeColor(index),
            })}
          </div>
          {account.buckets.length > 0 && (
            <div className="chips side-buckets">
              {account.buckets.map((bucket) =>
                chip({
                  id: bucketSide(bucket.id),
                  label: bucket.name,
                  sub: money(bucket.currentAmount),
                  color: bucketColor(w, bucket.id),
                }),
              )}
            </div>
          )}
        </div>
      ))}
    </fieldset>
  );
}

export function MovementFlow({
  w,
  open,
  close,
  preset,
  initial: start = {},
  repeat = false,
}: FlowProps & {
  preset?: Preset;
  initial?: Partial<Draft>;
  repeat?: boolean;
}) {
  const places = w.places;
  const [draft, setDraft] = useState<Draft>(() => ({
    ...blankDraft(today()),
    ...(preset ? presetDraft(preset, places) : {}),
    ...start,
  }));
  const [raw, setRaw] = useState(
    start.amount ? start.amount.replace('.', ',') : '',
  );
  const [dateMode, setDateMode] = useState<'today' | 'yesterday' | 'other'>(
    'today',
  );
  const [more, setMore] = useState(false);
  // A recurring is the same movement on a schedule, with a name of its own.
  const [repeating, setRepeating] = useState(repeat);
  const [schedule, setSchedule] = useState<Schedule>(() =>
    blankSchedule(today()),
  );
  const [name, setName] = useState('');
  const patch = (next: Partial<Draft>) =>
    setDraft((current) => ({ ...current, ...next }));
  const full: Draft = { ...draft, amount: parseAmount(raw) };
  const blocked = blocker(preset, places);
  const effect = effectOf(full, places);
  const todo =
    missing(full, places, { later: repeating }) ||
    (repeating && !name.trim() ? 'Dá um nome ao recorrente' : '');
  const sentence = outline(full, places);
  const needsAccount =
    !places.accounts.length ||
    (preset === 'TRANSFER' && places.accounts.length < 2);

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (todo || blocked) return;
    const ok = repeating
      ? await w.createRecurring(
          recurringBody(
            name.trim(),
            full.from,
            full.to,
            full.amount,
            full.category,
            schedule,
          ),
        )
      : await w.record(toMovement(full));
    if (ok) close();
  }

  if (blocked)
    return (
      <div className="flow">
        <div className="blocked">
          <p>{blocked}</p>
          <button
            type="button"
            className="btn primary"
            onClick={() =>
              open({ kind: needsAccount ? 'new-account' : 'new-bucket' })
            }
          >
            <Plus /> {needsAccount ? 'Adicionar conta' : 'Criar finalidade'}
          </button>
        </div>
      </div>
    );

  return (
    <form className="flow" onSubmit={submit}>
      <p
        className="effect-tag"
        data-kind={effect?.toLowerCase()}
        aria-live="polite"
      >
        {effect ? (
          <>
            <EffectIcon effect={effect} /> {EFFECT_LABEL[effect]}
          </>
        ) : (
          'O tipo segue a origem e o destino'
        )}
      </p>
      <AmountInput value={raw} onChange={setRaw} focusOnMount={!start.amount} />

      <SidePicker
        w={w}
        label="De"
        outside="Dinheiro novo"
        value={draft.from}
        exclude=""
        onChange={(from) =>
          patch({ from, to: draft.to === from ? '' : draft.to })
        }
      />
      <SidePicker
        w={w}
        label="Para"
        outside="Gasto"
        value={draft.to}
        exclude={draft.from}
        onChange={(to) => patch({ to })}
      />

      <div className="toggle-row">
        <span>
          <b id="movement-repeat">Repetir</b>
          <small>Renda, salário, subscrições.</small>
        </span>
        <Switch
          labelledBy="movement-repeat"
          checked={repeating}
          onChange={setRepeating}
        />
      </div>

      {repeating ? (
        <div className="nested">
          <Field label="Nome">
            <input
              className="input"
              required
              maxLength={255}
              placeholder="Ex.: Renda, Salário, Netflix"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <ScheduleFields value={schedule} onChange={setSchedule} />
        </div>
      ) : (
        <div className="field">
          <span className="field-label">Quando?</span>
          <div className="chips">
            {(
              [
                ['today', 'Hoje'],
                ['yesterday', 'Ontem'],
                ['other', 'Outro dia'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                aria-pressed={dateMode === mode}
                className="chip"
                onClick={() => {
                  setDateMode(mode);
                  if (mode === 'today') patch({ occurredAt: today() });
                  if (mode === 'yesterday') patch({ occurredAt: yesterday() });
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {dateMode === 'other' && (
            <input
              type="date"
              className="input"
              aria-label="Data do movimento"
              required
              max={today()}
              value={draft.occurredAt}
              onChange={(event) => patch({ occurredAt: event.target.value })}
            />
          )}
        </div>
      )}

      {more ? (
        <>
          {!repeating && (
            <Field label="Nota">
              <input
                className="input"
                maxLength={255}
                placeholder="Ex.: Salário de outubro"
                value={draft.description}
                onChange={(event) => patch({ description: event.target.value })}
              />
            </Field>
          )}
          <Chips
            label="Categoria"
            options={CATEGORIES.map((item) => ({
              id: item.value,
              label: item.label,
            }))}
            value={draft.category}
            onChange={(category) => patch({ category })}
          />
        </>
      ) : (
        <button
          type="button"
          className="text-btn"
          onClick={() => setMore(true)}
        >
          <Plus /> {repeating ? 'Categoria' : 'Nota e categoria'}
        </button>
      )}

      <p className="preview">
        {repeating && effect
          ? `${scheduleText(schedule)}, a partir de ${shortDay(schedule.startsOn)}${
              schedule.endsOn ? ` até ${shortDay(schedule.endsOn)}` : ''
            }: ${sentence.charAt(0).toLowerCase()}${sentence.slice(1)}`
          : sentence}
      </p>
      {w.error && <Alert>{w.error}</Alert>}
      <Footer>
        <button
          type="submit"
          className="btn primary wide"
          disabled={w.busy || Boolean(todo)}
        >
          {w.busy
            ? 'A guardar…'
            : todo || (repeating ? 'Criar recorrente' : 'Guardar')}
        </button>
      </Footer>
    </form>
  );
}

/* ================================================================== New account */
export function NewAccount({ w, close }: FlowProps) {
  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>('SAVINGS');
  const [raw, setRaw] = useState('');
  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await w.createAccount(name.trim(), type, parseAmount(raw))) close();
  }
  return (
    <form className="flow" onSubmit={submit}>
      <Field label="Nome">
        <input
          className="input"
          required
          maxLength={255}
          placeholder="Ex.: Banco, Corretora, Mealheiro"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <div className="field">
        <span className="field-label">Tipo</span>
        <div className="tiles two">
          {ACCOUNT_TYPES.map((item) => (
            <button
              key={item.value}
              type="button"
              aria-pressed={type === item.value}
              className="tile choice"
              onClick={() => setType(item.value)}
            >
              <span className="tile-icon">
                {item.value === 'SAVINGS' ? <Landmark /> : <TrendingUp />}
              </span>
              <b>{item.label}</b>
              <small>{item.hint}</small>
            </button>
          ))}
        </div>
      </div>
      <AmountInput label="Quanto tem hoje?" value={raw} onChange={setRaw} />
      <p className="field-hint">
        É dinheiro que já tens: não conta como entrada. Podes deixar a zero.
      </p>
      {w.error && <Alert>{w.error}</Alert>}
      <Footer>
        <button
          type="submit"
          className="btn primary wide"
          disabled={w.busy || !name.trim()}
        >
          {w.busy ? 'A criar…' : 'Criar conta'}
        </button>
      </Footer>
    </form>
  );
}

/* ================================================================== New purpose */
const SUGGESTIONS = ['Emergência', 'Casa', 'Férias', 'Carro', 'Reforma'];

export function NewBucket({
  w,
  open,
  close,
  accountId: chosen = '',
}: FlowProps & { accountId?: string }) {
  const accounts = w.data.accounts;
  const [accountId, setAccountId] = useState(
    chosen || (accounts.length === 1 ? accounts[0].id : ''),
  );
  const [name, setName] = useState('');
  const [raw, setRaw] = useState('');
  const [goal, setGoal] = useState(false);
  const [goalRaw, setGoalRaw] = useState('');
  const [date, setDate] = useState('');
  const account = accounts.find((item) => item.id === accountId);
  const free = Number(account?.availableAmount ?? 0);
  const amount = parseAmount(raw);
  // Claiming more than is free is allowed: the account then shows a warning.
  const over = Number(amount) - Math.max(0, free);
  const taken = new Set(w.buckets.map((item) => item.name));
  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accountId) return;
    const ok = await w.createBucket(
      accountId,
      name.trim(),
      amount,
      goal ? { amount: parseAmount(goalRaw), date } : undefined,
    );
    if (ok) close();
  }
  if (!accounts.length)
    return (
      <div className="flow">
        <div className="blocked">
          <p>
            Uma finalidade é parte do dinheiro de uma conta. Adiciona primeiro
            uma conta.
          </p>
          <button
            type="button"
            className="btn primary"
            onClick={() => open({ kind: 'new-account' })}
          >
            <Plus /> Adicionar conta
          </button>
        </div>
      </div>
    );
  return (
    <form className="flow" onSubmit={submit}>
      <Field label="Nome">
        <input
          className="input"
          required
          maxLength={255}
          placeholder="Ex.: Emergência"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <div className="chips suggestions">
        {SUGGESTIONS.filter((item) => !taken.has(item)).map((item) => (
          <button
            key={item}
            type="button"
            className="chip small"
            aria-pressed={name === item}
            onClick={() => setName(item)}
          >
            {item}
          </button>
        ))}
      </div>
      <Chips
        label="Em que conta está o dinheiro?"
        options={accounts.map((item, index) => ({
          id: item.id,
          label: item.name,
          sub: `${money(item.availableAmount)} por alocar`,
          color: placeColor(index),
        }))}
        value={accountId}
        onChange={setAccountId}
      />
      {account && (
        <>
          <AmountInput label="Quanto já tem?" value={raw} onChange={setRaw} />
          {over > 0 ? (
            <p className="field-hint warn">
              <AlertTriangle aria-hidden="true" /> Fica alocado a mais{' '}
              {money(over)} em {account.name}: as finalidades vão somar mais do
              que o saldo. É permitido, mas fica assinalado.
            </p>
          ) : (
            <p className="field-hint">
              Sai do que está por alocar em {account.name} ({money(free)}).{' '}
              {free > 0 && (
                <button
                  type="button"
                  className="text-btn inline"
                  onClick={() => setRaw(free.toFixed(2).replace('.', ','))}
                >
                  Usar tudo
                </button>
              )}
            </p>
          )}
        </>
      )}
      <div className="toggle-row">
        <span>
          <b id="bucket-goal-toggle">Definir um objetivo</b>
          <small>Acompanha quanto falta e até quando.</small>
        </span>
        <Switch
          labelledBy="bucket-goal-toggle"
          checked={goal}
          onChange={setGoal}
        />
      </div>
      {goal && (
        <div className="nested">
          <AmountInput
            label="Quero juntar"
            value={goalRaw}
            onChange={setGoalRaw}
          />
          <Field label="Até quando (opcional)">
            <input
              type="date"
              className="input"
              min={today()}
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </Field>
        </div>
      )}
      {w.error && <Alert>{w.error}</Alert>}
      <Footer>
        <button
          type="submit"
          className="btn primary wide"
          disabled={
            w.busy ||
            !name.trim() ||
            !accountId ||
            (goal && !parseAmount(goalRaw))
          }
        >
          {w.busy
            ? 'A criar…'
            : accountId
              ? 'Criar finalidade'
              : 'Escolhe a conta'}
        </button>
      </Footer>
    </form>
  );
}

/* ================================================================== New goal */
export function NewGoal({
  w,
  close,
  bucketId = '',
}: FlowProps & { bucketId?: string }) {
  const [bucket, setBucket] = useState(bucketId);
  const [raw, setRaw] = useState('');
  const [date, setDate] = useState('');
  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await w.createGoal(bucket, parseAmount(raw), date)) close();
  }
  return (
    <form className="flow" onSubmit={submit}>
      {!bucketId && (
        <Chips
          label="Para que finalidade?"
          options={bucketChips(w)}
          value={bucket}
          onChange={setBucket}
        />
      )}
      <AmountInput
        label="Quero juntar"
        value={raw}
        onChange={setRaw}
        focusOnMount={Boolean(bucketId)}
      />
      <Field label="Até quando (opcional)">
        <input
          type="date"
          className="input"
          min={today()}
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
      </Field>
      <p className="field-hint">
        O progresso conta o saldo da finalidade. Para o aumentares, aloca-lhe
        dinheiro.
      </p>
      {w.error && <Alert>{w.error}</Alert>}
      <Footer>
        <button
          type="submit"
          className="btn primary wide"
          disabled={w.busy || !bucket || !parseAmount(raw)}
        >
          {w.busy ? 'A guardar…' : 'Criar objetivo'}
        </button>
      </Footer>
    </form>
  );
}

/* ================================================================== Account */
export function AccountSheet({ w, open, id }: FlowProps & { id: string }) {
  useNeed(w, 'valuations', 'history', 'recurring');
  const account = w.data.accounts.find((item) => item.id === id);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(account?.name ?? '');
  const [type, setType] = useState<AccountType | ''>('');
  const [raw, setRaw] = useState('');
  const [date, setDate] = useState(today());
  const [tracking, setTracking] = useState(false);
  if (!account) return <p className="footnote">Esta conta já não existe.</p>;
  const valuations = w.valuations[account.id] || [];
  const sorted = [...valuations].sort((a, b) =>
    b.valuedAt.localeCompare(a.valuedAt),
  );
  const latest = sorted[0];
  const balance = Number(account.currentAmount);
  const invested = latest ? investedOf(latest, balance) : balance;
  const gain = latest ? Number(latest.value) - invested : 0;
  const investing = account.marketValue != null || valuations.length > 0;
  const reversed = reversedIds(w.transactions);
  // The history names a bucket, not its account: both count as this account's.
  const here = new Set([account.id, ...account.buckets.map((item) => item.id)]);
  const movements = w.transactions
    .filter(
      (item) =>
        here.has(item.source?.id ?? '') || here.has(item.destination?.id ?? ''),
    )
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    .slice(0, 5);

  async function record(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = parseAmount(raw) || (raw.trim() === '0' ? '0' : '');
    if (!value) return;
    if (await w.recordValuation(account!.id, value, date)) setRaw('');
  }

  return (
    <div className="flow">
      <div className="detail-hero">
        <Money
          value={latest ? Number(latest.value) : balance}
          className="detail-figure"
        />
        <p>
          {latest ? `Valor a ${day(latest.valuedAt)}` : 'Saldo registado'}
          {latest && (
            <em className={gain < 0 ? 'out' : 'in'}>
              {' '}
              {signed(gain)}
              {invested
                ? ` (${Math.abs(percent(gain, invested)).toLocaleString('pt-PT', { maximumFractionDigits: 1 })}%)`
                : ''}
            </em>
          )}
        </p>
      </div>
      <div className="action-row">
        <button
          type="button"
          onClick={() =>
            open({
              kind: 'movement',
              draft: { from: OUTSIDE, to: accountSide(account.id) },
            })
          }
        >
          <ArrowDownLeft /> Entrada
        </button>
        <button
          type="button"
          onClick={() =>
            open({
              kind: 'movement',
              draft: { from: accountSide(account.id), to: OUTSIDE },
            })
          }
        >
          <ArrowUpRight /> Saída
        </button>
        <button
          type="button"
          disabled={w.data.accounts.length < 2 && !w.buckets.length}
          onClick={() =>
            open({
              kind: 'movement',
              draft: { from: accountSide(account.id), to: '' },
            })
          }
        >
          <ArrowLeftRight /> Transferir
        </button>
      </div>

      <section className="block">
        <div className="block-head">
          <h3>Finalidades</h3>
          <button
            type="button"
            className="text-btn"
            onClick={() => open({ kind: 'new-bucket', accountId: account.id })}
          >
            <Plus /> Nova
          </button>
        </div>
        {account.buckets.length ? (
          <>
            <AccountSplit
              account={account}
              segments={accountSegments(w, account)}
              onPick={(bucketId) => open({ kind: 'bucket', id: bucketId })}
            />
            <div className="card list flat">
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
        ) : (
          <button
            type="button"
            className="card nudge subtle"
            onClick={() => open({ kind: 'new-bucket', accountId: account.id })}
          >
            <span className="nudge-icon">
              <PieChart />
            </span>
            <span>
              <b>Dar um destino a parte deste dinheiro</b>
              <small>
                Os {money(account.currentAmount)} estão todos por alocar.
              </small>
            </span>
          </button>
        )}
      </section>

      {investing || tracking ? (
        <section className="block">
          <h3>Valor de mercado</h3>
          {w.valuationsLoading && !valuations.length ? (
            <div className="skeleton chart" />
          ) : (
            <ValuationChart
              accountId={account.id}
              valuations={valuations}
              balance={balance}
            />
          )}
          <form className="inline-form" onSubmit={record}>
            <AmountInput
              label="Quanto vale hoje?"
              value={raw}
              onChange={setRaw}
              focusOnMount={tracking}
            />
            <div className="inline-form-row">
              <input
                type="date"
                className="input"
                aria-label="Data do valor"
                required
                max={today()}
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
              <button
                type="submit"
                className="btn primary"
                disabled={w.busy || !raw.trim()}
              >
                Registar
              </button>
            </div>
            <small className="field-hint">
              Registar um valor não altera o saldo nem cria um movimento.
            </small>
          </form>
          {sorted.length > 0 && (
            <details className="disclosure">
              <summary>Todos os valores ({sorted.length})</summary>
              <ul className="kv-list">
                {sorted.map((item) => {
                  const known = item.invested != null;
                  const change = known
                    ? Number(item.value) - Number(item.invested)
                    : null;
                  return (
                    <li key={item.id}>
                      <span>{day(item.valuedAt)}</span>
                      <b>{money(item.value)}</b>
                      {change !== null && (
                        <em className={change < 0 ? 'out' : 'in'}>
                          {signed(change)}
                        </em>
                      )}
                    </li>
                  );
                })}
              </ul>
            </details>
          )}
        </section>
      ) : (
        <button
          type="button"
          className="card nudge subtle"
          onClick={() => setTracking(true)}
        >
          <span className="nudge-icon">
            <TrendingUp />
          </span>
          <span>
            <b>Acompanhar valor de mercado</b>
            <small>Para contas que sobem e descem, como fundos ou ações.</small>
          </span>
        </button>
      )}

      <RecurringsFor w={w} open={open} accountId={account.id} />

      {movements.length > 0 && (
        <section className="block">
          <h3>Últimos movimentos</h3>
          <div className="card list flat">
            {movements.map((item) => (
              <TxRow
                key={item.transactionId}
                item={item}
                accountOf={w.summary.accountOf}
                status={
                  item.reversalOf
                    ? 'reversal'
                    : reversed.has(item.transactionId)
                      ? 'reversed'
                      : undefined
                }
                onOpen={() =>
                  open({ kind: 'transaction', id: item.transactionId })
                }
              />
            ))}
          </div>
        </section>
      )}

      <section className="block">
        {editing ? (
          <form
            className="flow"
            onSubmit={async (event) => {
              event.preventDefault();
              const body: { name?: string; type?: AccountType } = {};
              if (name.trim() && name.trim() !== account.name)
                body.name = name.trim();
              if (type) body.type = type;
              if (
                !Object.keys(body).length ||
                (await w.updateAccount(account.id, body))
              )
                setEditing(false);
            }}
          >
            <Field label="Nome">
              <input
                className="input"
                required
                maxLength={255}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <Chips
              label="Tipo"
              options={[
                { id: '', label: 'Manter' },
                ...ACCOUNT_TYPES.map((item) => ({
                  id: item.value,
                  label: item.label,
                })),
              ]}
              value={type}
              onChange={(next) => setType(next as AccountType | '')}
            />
            {w.error && <Alert>{w.error}</Alert>}
            <div className="btn-row">
              <button
                type="button"
                className="btn ghost"
                onClick={() => setEditing(false)}
              >
                Cancelar
              </button>
              <button type="submit" className="btn primary" disabled={w.busy}>
                Guardar
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            className="btn ghost wide"
            onClick={() => setEditing(true)}
          >
            <Pencil /> Editar nome ou tipo
          </button>
        )}
      </section>
    </div>
  );
}

/* ================================================================== Purpose */
export function BucketSheet({
  w,
  open,
  close,
  id,
}: FlowProps & { id: string }) {
  useNeed(w, 'recurring');
  const bucket = w.buckets.find((item) => item.id === id);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(bucket?.name ?? '');
  const [raw, setRaw] = useState(
    bucket ? Number(bucket.currentAmount).toFixed(2).replace('.', ',') : '',
  );
  const [moveTo, setMoveTo] = useState(bucket?.accountId ?? '');
  const [editingGoal, setEditingGoal] = useState('');
  const [goalRaw, setGoalRaw] = useState('');
  const [goalDate, setGoalDate] = useState('');
  const [confirming, setConfirming] = useState(false);
  if (!bucket)
    return <p className="footnote">Esta finalidade já não existe.</p>;
  const account = w.data.accounts.find((item) => item.id === bucket.accountId);
  const color = bucketColor(w, bucket.id);
  const goals = bucket.goals;
  const balance = Number(bucket.currentAmount);
  const line = goalLine(goals, balance);
  const holdsMoney = balance !== 0;
  const free = Number(account?.availableAmount ?? 0);
  const takeOut = () =>
    open({ kind: 'movement', draft: { from: bucketSide(bucket.id), to: '' } });

  return (
    <div className="flow">
      <div className="detail-hero with-ring">
        <Ring value={line.target ? line.done : 0} color={color} size={84}>
          {line.target ? `${Math.min(100, line.done).toFixed(0)}%` : '—'}
        </Ring>
        <div>
          <Money value={balance} className="detail-figure" />
          <p>
            {line.target
              ? `de ${money(line.target)} · ${line.text}`
              : 'Sem objetivo definido'}
          </p>
        </div>
      </div>
      <div className="action-row">
        <button
          type="button"
          onClick={() =>
            open({
              kind: 'movement',
              draft: {
                from: accountSide(bucket.accountId),
                to: bucketSide(bucket.id),
                ...(line.left > 0 && free > 0
                  ? { amount: Math.min(line.left, free).toFixed(2) }
                  : {}),
              },
            })
          }
        >
          <Plus /> Alocar aqui
        </button>
        <button type="button" disabled={!holdsMoney} onClick={takeOut}>
          <ArrowLeftRight /> Mover
        </button>
        <button
          type="button"
          disabled={!holdsMoney}
          onClick={() =>
            open({
              kind: 'movement',
              draft: { from: bucketSide(bucket.id), to: OUTSIDE },
            })
          }
        >
          <ArrowUpRight /> Gastar
        </button>
      </div>
      {account && free < 0 && (
        <p className="field-hint warn">
          <AlertTriangle aria-hidden="true" /> As finalidades de {account.name}{' '}
          somam mais {money(-free)} do que o saldo da conta.
        </p>
      )}

      <section className="block">
        <div className="block-head">
          <h3>Objetivos</h3>
          <button
            type="button"
            className="text-btn"
            onClick={() => open({ kind: 'new-goal', bucketId: bucket.id })}
          >
            <Plus /> Novo
          </button>
        </div>
        {goals.length ? (
          <ul className="goal-list">
            {goals.map((goal) => {
              const progress = progressOf(goal, balance);
              return editingGoal === goal.id ? (
                <li key={goal.id}>
                  <form
                    className="flow"
                    onSubmit={async (event) => {
                      event.preventDefault();
                      const body: GoalUpdate = {};
                      const amount = parseAmount(goalRaw);
                      if (amount && Number(amount) !== Number(goal.goalAmount))
                        body.goalAmount = amount;
                      // An emptied date field removes the date (sent as null).
                      if (goalDate !== (goal.goalObjective ?? ''))
                        body.goalObjective = goalDate || null;
                      if (
                        !Object.keys(body).length ||
                        (await w.updateGoal(goal.id, body))
                      )
                        setEditingGoal('');
                    }}
                  >
                    <AmountInput
                      label="Montante"
                      value={goalRaw}
                      onChange={setGoalRaw}
                    />
                    <Field label="Até quando">
                      <input
                        type="date"
                        className="input"
                        value={goalDate}
                        onChange={(event) => setGoalDate(event.target.value)}
                      />
                    </Field>
                    <div className="btn-row">
                      <button
                        type="button"
                        className="btn ghost"
                        onClick={() => setEditingGoal('')}
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        className="btn primary"
                        disabled={w.busy}
                      >
                        Guardar
                      </button>
                    </div>
                  </form>
                </li>
              ) : (
                <li key={goal.id} className="goal-item">
                  <span className="goal-item-text">
                    <b>{money(goal.goalAmount)}</b>
                    <small>
                      {goal.goalObjective
                        ? `até ${monthYear(goal.goalObjective)}`
                        : 'sem data'}
                      {progress.reached
                        ? ' · alcançado'
                        : ` · ${progress.done.toFixed(0)}% · faltam ${money(progress.left)}`}
                    </small>
                    <span
                      className="goal-track"
                      style={{ ['--c' as string]: color }}
                    >
                      <span
                        style={{ width: `${Math.min(100, progress.done)}%` }}
                      />
                    </span>
                  </span>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="Editar objetivo"
                    onClick={() => {
                      setGoalRaw(
                        Number(goal.goalAmount).toFixed(2).replace('.', ','),
                      );
                      setGoalDate(goal.goalObjective ?? '');
                      setEditingGoal(goal.id);
                    }}
                  >
                    <Pencil />
                  </button>
                  <button
                    type="button"
                    className="icon-btn danger"
                    aria-label="Remover objetivo"
                    disabled={w.busy}
                    onClick={() => void w.deleteGoal(goal.id)}
                  >
                    <Trash2 />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <button
            type="button"
            className="card nudge subtle"
            onClick={() => open({ kind: 'new-goal', bucketId: bucket.id })}
          >
            <span className="nudge-icon">
              <Target />
            </span>
            <span>
              <b>Definir objetivo</b>
              <small>Quanto queres juntar aqui, e até quando.</small>
            </span>
          </button>
        )}
      </section>

      <RecurringsFor w={w} open={open} bucketId={bucket.id} />

      <section className="block">
        {editing ? (
          <form
            className="flow"
            onSubmit={async (event) => {
              event.preventDefault();
              const body: BucketUpdate = {};
              if (name.trim() && name.trim() !== bucket.name)
                body.name = name.trim();
              const amount =
                parseAmount(raw) ||
                (raw.trim().match(/^0+([.,]0*)?$/) ? '0.00' : '');
              if (amount && Number(amount) !== balance)
                body.currentAmount = amount;
              if (moveTo && moveTo !== bucket.accountId)
                body.accountId = moveTo;
              if (
                !Object.keys(body).length ||
                (await w.updateBucket(bucket.id, body))
              )
                setEditing(false);
            }}
          >
            <Field label="Nome">
              <input
                className="input"
                required
                maxLength={255}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <AmountInput label="Valor alocado" value={raw} onChange={setRaw} />
            <p className="field-hint">
              Corrigir o valor não cria um movimento nem mexe no saldo da conta:
              só muda quanto fica por alocar
              {account ? ` em ${account.name}` : ''}.
            </p>
            {w.data.accounts.length > 1 &&
              (holdsMoney ? (
                <div className="field">
                  <span className="field-label">Conta</span>
                  <p className="field-hint">
                    Está em {account?.name ?? '…'}. Só uma finalidade vazia muda
                    de conta: tira-lhe primeiro os {money(balance)}.{' '}
                    <button
                      type="button"
                      className="text-btn inline"
                      onClick={takeOut}
                    >
                      Mover o dinheiro
                    </button>
                  </p>
                </div>
              ) : (
                <Chips
                  label="Conta"
                  hint="A finalidade está vazia, por isso pode mudar de conta."
                  options={accountChips(w.data.accounts)}
                  value={moveTo}
                  onChange={setMoveTo}
                />
              ))}
            {w.error && <Alert>{w.error}</Alert>}
            <div className="btn-row">
              <button
                type="button"
                className="btn ghost"
                onClick={() => setEditing(false)}
              >
                Cancelar
              </button>
              <button type="submit" className="btn primary" disabled={w.busy}>
                Guardar
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            className="btn ghost wide"
            onClick={() => setEditing(true)}
          >
            <Pencil /> Editar nome, valor ou conta
          </button>
        )}
      </section>

      <section className="block danger-zone">
        {confirming ? (
          <>
            <p className="field-hint">
              Sai do mapa e deixa de aceitar movimentos. O histórico mantém-se;
              os objetivos vão com ela. Não dá para desfazer.
            </p>
            <div className="btn-row">
              <button
                type="button"
                className="btn ghost"
                onClick={() => setConfirming(false)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="btn danger"
                disabled={w.busy}
                onClick={async () => {
                  if (await w.archiveBucket(bucket.id)) close();
                }}
              >
                <Archive /> Arquivar
              </button>
            </div>
          </>
        ) : (
          <>
            <button
              type="button"
              className="btn ghost danger wide"
              disabled={holdsMoney}
              onClick={() => setConfirming(true)}
            >
              <Archive /> Arquivar finalidade
            </button>
            {holdsMoney && (
              <p className="field-hint center">
                Tira os {money(balance)} desta finalidade antes de arquivar.
              </p>
            )}
          </>
        )}
      </section>
    </div>
  );
}

/* ================================================================== Movement detail */
export function TransactionSheet({ w, close, id }: FlowProps & { id: string }) {
  useNeed(w, 'history');
  const [confirming, setConfirming] = useState(false);
  const item = w.transactions.find((entry) => entry.transactionId === id);
  if (!item && !w.loaded.history) return <SkeletonList rows={2} />;
  if (!item) return <p className="footnote">Este movimento já não existe.</p>;
  const reversed = reversedIds(w.transactions).has(item.transactionId);
  const value = Number(item.transactionAmount) || 0;
  return (
    <div className="flow">
      <div className="detail-hero center" data-type={item.type.toLowerCase()}>
        <span className="tx-icon big" aria-hidden="true">
          <MovementIcon item={item} accountOf={w.summary.accountOf} />
        </span>
        <p className="detail-title">
          {movementTitle(item, w.summary.accountOf)}
        </p>
        <p className="detail-figure tx-figure">
          {item.type === 'INCOME' ? '+' : item.type === 'EXPENSE' ? '−' : ''}
          {money(value)}
        </p>
      </div>
      <dl className="facts">
        <div>
          <dt>Data</dt>
          <dd>{day(item.occurredAt)}</dd>
        </div>
        <div>
          <dt>Percurso</dt>
          <dd>{movementRoute(item)}</dd>
        </div>
        <div>
          <dt>Categoria</dt>
          <dd>{categoryLabel(item.category)}</dd>
        </div>
        {noteOf(item) && (
          <div>
            <dt>Nota</dt>
            <dd>{noteOf(item)}</dd>
          </div>
        )}
      </dl>
      {item.reversalOf ? (
        <p className="footnote">Este movimento anula um anterior.</p>
      ) : reversed ? (
        <p className="footnote">Já foi revertido.</p>
      ) : confirming ? (
        <div className="block danger-zone">
          <p className="field-hint">
            Regista o movimento contrário: os saldos voltam ao que eram. Os dois
            ficam no histórico.
          </p>
          {w.error && <Alert>{w.error}</Alert>}
          <div className="btn-row">
            <button
              type="button"
              className="btn ghost"
              onClick={() => setConfirming(false)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="btn danger"
              disabled={w.busy}
              onClick={async () => {
                if (await w.reverse(item.transactionId)) close();
              }}
            >
              <Undo2 /> Reverter
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="btn ghost danger wide"
          onClick={() => setConfirming(true)}
        >
          <Undo2 /> Reverter movimento
        </button>
      )}
    </div>
  );
}

/* ================================================================== Due occurrence */
// The oldest occurrence of one recurring still waiting. The amount can change
// (a bill that varies); the date defaults to the day it was due.
export function DueSheet({ w, open, close, id }: FlowProps & { id: string }) {
  useNeed(w, 'recurring');
  const group = dueGroups(w.due).find((item) => item.first.recurringId === id);
  if (!group && !w.loaded.recurring) return <SkeletonList rows={2} />;
  if (!group)
    return (
      <div className="flow">
        <p className="footnote">
          Já não há nada por confirmar neste recorrente.
        </p>
        <button type="button" className="btn ghost wide" onClick={close}>
          Fechar
        </button>
      </div>
    );
  // Handling one occurrence brings the next one in: the form starts over.
  return (
    <DueForm
      key={group.first.dueOn}
      w={w}
      open={open}
      close={close}
      group={group}
    />
  );
}

function DueForm({ w, open, close, group }: FlowProps & { group: DueGroup }) {
  const { first, count } = group;
  const id = first.recurringId;
  const item = w.recurring.find((entry) => entry.id === id);
  const [raw, setRaw] = useState(
    Number(first.transactionAmount).toFixed(2).replace('.', ','),
  );
  const [when, setWhen] = useState<'due' | 'today' | 'other'>('due');
  const [date, setDate] = useState(first.dueOn);
  const [working, setWorking] = useState<'' | 'confirm' | 'skip'>('');
  const amount = parseAmount(raw);
  const effect = recurringEffect(first, w.places);
  const route = routeOf(first, w.places);
  const dueToday = first.dueOn === today();

  async function act(action: 'confirm' | 'skip') {
    setWorking(action);
    let ok: boolean;
    if (action === 'confirm') {
      const body: ConfirmBody = {};
      if (amount && Number(amount) !== Number(first.transactionAmount))
        body.transactionAmount = amount;
      const occurredAt =
        when === 'today' ? today() : when === 'other' ? date : '';
      if (occurredAt && occurredAt !== first.dueOn)
        body.occurredAt = occurredAt;
      ok = await w.confirmDue(id, body);
    } else ok = await w.skipDue(id);
    setWorking('');
    // With more waiting, the sheet stays open on the next one.
    if (ok && count === 1) close();
  }

  return (
    <div className="flow">
      <div
        className="detail-hero center due-hero"
        data-type={first.type.toLowerCase()}
      >
        <DateTile date={first.dueOn} effect={effect} big />
        <p>
          Era para {dueToday ? 'hoje' : shortDay(first.dueOn)}
          {route && ` · ${route}`}
        </p>
      </div>
      <AmountInput label="Montante" value={raw} onChange={setRaw} />
      <p className="field-hint">
        Se desta vez foi diferente, como numa conta da luz, muda o valor só para
        esta ocorrência.
      </p>
      <div className="field">
        <span className="field-label">Data do movimento</span>
        <div className="chips">
          <button
            type="button"
            className="chip"
            aria-pressed={when === 'due'}
            onClick={() => setWhen('due')}
          >
            {dueToday ? 'Hoje' : `No dia previsto (${shortDay(first.dueOn)})`}
          </button>
          {!dueToday && (
            <button
              type="button"
              className="chip"
              aria-pressed={when === 'today'}
              onClick={() => setWhen('today')}
            >
              Hoje
            </button>
          )}
          <button
            type="button"
            className="chip"
            aria-pressed={when === 'other'}
            onClick={() => setWhen('other')}
          >
            Outro dia
          </button>
        </div>
        {when === 'other' && (
          <input
            type="date"
            className="input"
            aria-label="Data do movimento"
            required
            max={today()}
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        )}
      </div>
      {count > 1 && (
        <p className="field-hint">
          {count === 2
            ? 'Depois desta fica mais uma por confirmar.'
            : `Depois desta ficam mais ${count - 1} por confirmar, uma de cada vez, da mais antiga para a mais recente.`}
        </p>
      )}
      {item && (
        <button
          type="button"
          className="text-btn"
          onClick={() => open({ kind: 'recurring', id })}
        >
          <Repeat /> {scheduleText(scheduleOf(item))}
        </button>
      )}
      {w.error && <Alert>{w.error}</Alert>}
      <Footer>
        <div className="btn-row">
          <button
            type="button"
            className="btn ghost"
            disabled={w.busy}
            onClick={() => void act('skip')}
          >
            {working === 'skip' ? 'A saltar…' : 'Saltar'}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={w.busy || !amount || (when === 'other' && !date)}
            onClick={() => void act('confirm')}
          >
            {working === 'confirm' ? 'A confirmar…' : 'Confirmar'}
          </button>
        </div>
      </Footer>
    </div>
  );
}

/* ================================================================== Recurring */
export function RecurringSheet({
  w,
  open,
  close,
  id,
}: FlowProps & { id: string }) {
  useNeed(w, 'recurring');
  const item = w.recurring.find((entry) => entry.id === id);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [name, setName] = useState('');
  const [raw, setRaw] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [category, setCategory] = useState('OTHER');
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  if (!item && !w.loaded.recurring) return <SkeletonList rows={2} />;
  if (!item) return <p className="footnote">Este recorrente já não existe.</p>;
  const effect = recurringEffect(item, w.places);
  const route = routeOf(item, w.places);
  const waiting = w.due.filter((entry) => entry.recurringId === item.id);
  const started = item.startsOn <= today();

  function startEditing() {
    setName(item!.name);
    setRaw(Number(item!.transactionAmount).toFixed(2).replace('.', ','));
    setFrom(fromKey(item!));
    setTo(toKey(item!));
    setCategory(item!.category);
    setSchedule(scheduleOf(item!));
    w.setError('');
    setEditing(true);
  }

  if (editing && schedule) {
    const amount = parseAmount(raw);
    const edit = { name: name.trim(), from, to, amount, category, schedule };
    const { body, rescheduled } = recurringPatch(item, edit);
    const todo =
      missing({ ...blankDraft(''), from, to, amount }, w.places, {
        later: true,
      }) || (!edit.name ? 'Dá um nome ao recorrente' : '');
    return (
      <form
        className="flow"
        onSubmit={async (event) => {
          event.preventDefault();
          if (todo) return;
          if (
            !Object.keys(body).length ||
            (await w.updateRecurring(item.id, body))
          )
            setEditing(false);
        }}
      >
        <Field label="Nome">
          <input
            className="input"
            required
            maxLength={255}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <AmountInput label="Montante" value={raw} onChange={setRaw} />
        <SidePicker
          w={w}
          label="De"
          outside="Dinheiro novo"
          value={from}
          exclude=""
          onChange={(next) => {
            setFrom(next);
            if (next === to) setTo('');
          }}
        />
        <SidePicker
          w={w}
          label="Para"
          outside="Gasto"
          value={to}
          exclude={from}
          onChange={setTo}
        />
        <Chips
          label="Categoria"
          options={CATEGORIES.map((entry) => ({
            id: entry.value,
            label: entry.label,
          }))}
          value={category}
          onChange={setCategory}
        />
        <ScheduleFields value={schedule} onChange={setSchedule} existing />
        {rescheduled && waiting.length > 0 && (
          <p className="field-hint warn">
            <AlertTriangle aria-hidden="true" />
            Mudar a agenda recomeça-a a partir de hoje e descarta{' '}
            {waiting.length === 1
              ? 'a ocorrência por confirmar'
              : `as ${waiting.length} ocorrências por confirmar`}
            .
          </p>
        )}
        {w.error && <Alert>{w.error}</Alert>}
        <div className="btn-row">
          <button
            type="button"
            className="btn ghost"
            onClick={() => setEditing(false)}
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="btn primary"
            disabled={w.busy || Boolean(todo)}
          >
            {w.busy ? 'A guardar…' : todo || 'Guardar'}
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="flow">
      <div
        className="detail-hero center due-hero"
        data-type={item.type.toLowerCase()}
      >
        <DateTile date={item.nextOn} effect={effect} big />
        <p className="detail-figure tx-figure">
          {signOf(item.type)}
          {money(item.transactionAmount)}
        </p>
        <p>
          {scheduleText(scheduleOf(item))}
          {item.nextOn
            ? ` · próxima a ${shortDay(item.nextOn)}`
            : ' · terminado'}
        </p>
      </div>

      {waiting.length > 0 && (
        <button
          type="button"
          className="card nudge"
          onClick={() => open({ kind: 'due', id: item.id })}
        >
          <span className="nudge-icon">
            <CalendarClock />
          </span>
          <span>
            <b>
              {waiting.length === 1
                ? '1 ocorrência por confirmar'
                : `${waiting.length} ocorrências por confirmar`}
            </b>
            <small>A mais antiga é de {shortDay(waiting[0].dueOn)}.</small>
          </span>
        </button>
      )}
      {item.mode === 'AUTO' && (
        <p className="warn-note">
          <AlertTriangle aria-hidden="true" />
          É automático, mas o registo automático ainda não está ativo no
          servidor: por agora, nada é registado sozinho.
        </p>
      )}

      <dl className="facts">
        <div>
          <dt>Percurso</dt>
          <dd>{route || 'Sem origem ou destino'}</dd>
        </div>
        <div>
          <dt>Categoria</dt>
          <dd>{categoryLabel(item.category)}</dd>
        </div>
        <div>
          <dt>{started ? 'Começou' : 'Começa'}</dt>
          <dd>{shortDay(item.startsOn)}</dd>
        </div>
        <div>
          <dt>Termina</dt>
          <dd>{item.endsOn ? shortDay(item.endsOn) : 'Nunca'}</dd>
        </div>
        <div>
          <dt>Registo</dt>
          <dd>{item.mode === 'AUTO' ? 'Automático' : 'Confirmo eu'}</dd>
        </div>
      </dl>

      <button type="button" className="btn ghost wide" onClick={startEditing}>
        <Pencil /> Editar recorrente
      </button>

      <section className="block danger-zone">
        {deleting ? (
          <>
            <p className="field-hint">
              Deixa de se repetir e sai da lista. Os movimentos que já registou
              ficam no histórico.
            </p>
            {w.error && <Alert>{w.error}</Alert>}
            <div className="btn-row">
              <button
                type="button"
                className="btn ghost"
                onClick={() => setDeleting(false)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="btn danger"
                disabled={w.busy}
                onClick={async () => {
                  if (await w.deleteRecurring(item.id)) close();
                }}
              >
                <Trash2 /> Apagar
              </button>
            </div>
          </>
        ) : (
          <button
            type="button"
            className="btn ghost danger wide"
            onClick={() => setDeleting(true)}
          >
            <Trash2 /> Apagar recorrente
          </button>
        )}
      </section>
    </div>
  );
}

/* ================================================================== Settings */
export function SettingsSheet({
  w,
  close,
  theme,
  setTheme,
  onIntro,
}: FlowProps & {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  onIntro: () => void;
}) {
  const [leaving, setLeaving] = useState(false);
  return (
    <div className="flow">
      {w.me && (
        <div className="profile-card">
          <span className="avatar big">{initial(w.me.name ?? w.me.email)}</span>
          <span>
            <b>{w.me.name ?? 'Sessão iniciada'}</b>
            <small>{w.me.email}</small>
          </span>
        </div>
      )}
      {w.me && (
        <section className="block">
          <h3>Sessão</h3>
          {leaving ? (
            <div className="confirm">
              <p>Terminar sessão neste dispositivo?</p>
              <div className="btn-row">
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => setLeaving(false)}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="btn danger"
                  onClick={() => {
                    close();
                    void w.disconnect();
                  }}
                >
                  <LogOut /> Sair
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="menu-item danger"
              onClick={() => setLeaving(true)}
            >
              <span className="menu-icon">
                <LogOut />
              </span>
              <span className="menu-text">
                Terminar sessão
                <small>Sai da tua conta. Tens de voltar a entrar.</small>
              </span>
            </button>
          )}
        </section>
      )}
      <section className="block">
        <h3>Aparência</h3>
        <Segmented
          label="Tema"
          options={[
            { value: 'system', label: 'Sistema' },
            { value: 'light', label: 'Claro' },
            { value: 'dark', label: 'Escuro' },
          ]}
          value={theme}
          onChange={setTheme}
        />
      </section>
      <section className="block">
        <h3>Ajuda</h3>
        <button type="button" className="menu-item" onClick={onIntro}>
          <span className="menu-icon">
            <PieChart />
          </span>
          <span className="menu-text">
            Ver a introdução outra vez
            <small>Como funcionam contas, finalidades e movimentos.</small>
          </span>
        </button>
      </section>
      {isNative() && <NativeSettings w={w} />}
      <ServerSettings w={w} />
    </div>
  );
}
