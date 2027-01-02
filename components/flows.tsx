'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CalendarClock,
  Check,
  Download,
  Landmark,
  LogOut,
  MonitorSmartphone,
  Pencil,
  PieChart,
  Plus,
  Repeat,
  Server,
  ServerCog,
  Target,
  Trash2,
  TrendingUp,
  Undo2,
  Upload,
} from 'lucide-react';
import {
  Alert,
  AmountInput,
  Chip,
  Chips,
  Field,
  LanguageSwitch,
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
import { InvestedIn, RecordValue } from '@/components/holdings';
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
  amountForInput,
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
import { recordedOn, reversedIds } from '@/lib/history';
import {
  cancelled,
  deviceBackups,
  keepStorage,
  type Backups,
  type BackupState,
  type CheckedBackup,
  type Opened,
} from '@/lib/local/backup';
import { type Mode } from '@/lib/mode';
import { serverUrl } from '@/lib/server';
import {
  accountSide,
  blankDraft,
  blocker,
  bucketSide,
  effectOf,
  missing,
  outline,
  OUTSIDE,
  parseSide,
  presetDraft,
  toMovement,
  typeOf,
  type Draft,
  type Effect,
  type Preset,
} from '@/lib/movement';
import { categoriesFor } from '@/lib/categories';
import { useKeyboardInset } from '@/lib/keyboard';
import { recentSides, rememberSides } from '@/lib/recent';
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
import { locale, t } from '@/lib/i18n';
import { isNative } from '@/lib/platform';
import type { Theme } from '@/lib/theme';
import {
  ACCOUNT_TYPES,
  categoryLabel,
  type Account,
  type AccountType,
  type AccountUpdate,
  type BucketUpdate,
  type ConfirmBody,
  type GoalUpdate,
  type MovementType,
  type Transaction,
  type TransactionUpdate,
} from '@/lib/types';
import type { Refused } from '@/lib/store/outbox';
import { useNeed, type Wealth } from '@/lib/use-wealth';

// `redo`: the refused change the sheet's form redoes, filled in from its
// args. Saving replaces it (components/sync.tsx).
export type SheetState =
  | { kind: 'quick' }
  // repeat opens the form as a recurring movement.
  | {
      kind: 'movement';
      preset?: Preset;
      draft?: Partial<Draft>;
      repeat?: boolean;
      redo?: Refused;
    }
  | { kind: 'recurring'; id: string }
  // The oldest waiting occurrence of one recurring.
  | { kind: 'due'; id: string; redo?: Refused }
  | { kind: 'account'; id: string; redo?: Refused }
  | { kind: 'bucket'; id: string; redo?: Refused }
  | { kind: 'transaction'; id: string; redo?: Refused }
  // Corrects a recorded value, and edits an asset (components/holding-sheets.tsx).
  | { kind: 'valuation'; accountId: string; id: string; redo?: Refused }
  | { kind: 'asset'; id: string; redo?: Refused }
  | { kind: 'new-account' }
  | { kind: 'new-bucket'; accountId?: string }
  | { kind: 'new-goal'; bucketId?: string }
  // Marks an open goal as spent, and one goal already spent; `fresh` right
  // after marking it (components/achievements.tsx).
  | { kind: 'complete-goal'; id: string; bucketId: string }
  | { kind: 'achievement'; id: string; fresh?: boolean }
  | { kind: 'settings' }
  // Server mode's connection state and "Couldn't sync" list.
  | { kind: 'sync' };
export type Open = (state: SheetState) => void;

export type FlowProps = { w: Wealth; open: Open; close: () => void };

// Entry points into the movement form. They only point it somewhere: the type
// of what is saved follows from the sides chosen.
const PRESETS: Preset[] = ['INCOME', 'EXPENSE', 'TRANSFER', 'ALLOCATE'];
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
  const say = t().sheets;
  switch (state.kind) {
    case 'quick':
      return { title: say.quick };
    case 'movement':
      return state.repeat
        ? { title: t().common.newRecurring, subtitle: say.newRecurringHint }
        : { title: t().common.recordTransaction };
    case 'recurring':
      return {
        title:
          w.recurring.find((item) => item.id === state.id)?.name ??
          say.recurring,
        subtitle: say.recurringSubtitle,
      };
    case 'due':
      return {
        title:
          w.due.find((item) => item.recurringId === state.id)?.name ??
          say.recurring,
        subtitle: say.due,
      };
    case 'account':
      return {
        title: accountName(w, state.id) || say.account,
        subtitle: say.account,
      };
    case 'bucket': {
      const bucket = w.buckets.find((item) => item.id === state.id);
      const account = bucket ? accountName(w, bucket.accountId) : '';
      return {
        title: bucket?.name ?? say.bucket,
        subtitle: account ? t().common.bucketIn(account) : say.bucket,
      };
    }
    case 'transaction':
      return { title: say.transaction };
    case 'valuation':
      return {
        title: say.valuation,
        subtitle: accountName(w, state.accountId),
      };
    case 'asset':
      return {
        title: w.assets.find((item) => item.id === state.id)?.name ?? say.asset,
        subtitle: say.asset,
      };
    case 'new-account':
      return { title: say.newAccount, subtitle: say.newAccountHint };
    case 'new-bucket':
      return { title: say.newBucket, subtitle: say.newBucketHint };
    case 'new-goal':
      return { title: say.newGoal, subtitle: say.newGoalHint };
    case 'complete-goal':
      return {
        title: say.completeGoal,
        subtitle: w.buckets.find((item) => item.id === state.bucketId)?.name,
      };
    case 'achievement':
      return {
        title:
          w.completed.find((item) => item.id === state.id)?.bucketName ??
          say.achievement,
        subtitle: say.achievement,
      };
    case 'settings':
      return { title: say.settings };
    case 'sync':
      return { title: say.sync };
  }
}

// Says the form redoes a refused change.
export function Redoing() {
  return (
    <p className="field-hint warn">
      <AlertTriangle aria-hidden="true" />
      {t().couldntSync.redoing}
    </p>
  );
}

// Saves an edit, or redoes a refused one. An edit that changes nothing
// saves nothing; redoing one, the refused change goes, as there is nothing
// left of it to send.
export async function saveEdit(
  w: Wealth,
  redo: Refused | undefined,
  body: object,
  save: (replaces?: string) => Promise<boolean>,
) {
  if (Object.keys(body).length) return save(redo?.id);
  return redo ? w.discard(redo.id) : true;
}

// A redo's form sits low in its sheet: it is brought into view.
const showForm = (node: HTMLElement | null) =>
  node?.scrollIntoView?.({ block: 'center' });

// The date chip a movement's date starts on.
const dateModeOf = (date: string) =>
  date === today() ? 'today' : date === yesterday() ? 'yesterday' : 'other';

// `also`: the categories the record has or had, whatever its type.
export const categoryChips = (
  type: MovementType,
  ...also: (string | undefined)[]
): ChipOption[] =>
  categoriesFor(type, ...also).map((value) => ({
    id: value,
    label: categoryLabel(value),
  }));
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

// The save button's place. Once saved, it says what was done instead, for a
// moment, and the sheet closes. It stays above the on-screen keyboard.
export function Footer({
  children,
  saved = '',
}: {
  children: ReactNode;
  saved?: string;
}) {
  useKeyboardInset();
  return (
    <div className="sheet-foot">
      {saved ? (
        <output className="saved">
          <Check aria-hidden="true" />
          {saved}
        </output>
      ) : (
        children
      )}
    </div>
  );
}

// Long enough to read a short sentence, short enough not to wait for.
const SAVED_MS = 900;

// What a sheet says once saved; setting it closes the sheet a moment later.
export function useSaved(close: () => void) {
  const [saved, setSaved] = useState('');
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  });
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => closeRef.current(), SAVED_MS);
    return () => clearTimeout(timer);
  }, [saved]);
  return [saved, setSaved] as const;
}

// "Expense of €10.00 recorded".
export const recordedText = (effect: Effect, amount: string) =>
  t().saved.recorded(t().effects[effect], money(amount));

/* ================================================================== Quick add */
export function QuickAdd({ w, open }: FlowProps) {
  return (
    <div className="quick-sheet">
      <div className="tiles">
        {PRESETS.map((preset) => {
          const info = t().presets[preset];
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
      <p className="sheet-section-label">{t().quickAdd.create}</p>
      <div className="create-list">
        <button type="button" onClick={() => open({ kind: 'new-account' })}>
          <Landmark /> {t().quickAdd.account}
        </button>
        <button
          type="button"
          disabled={!w.data.accounts.length}
          onClick={() => open({ kind: 'new-bucket' })}
        >
          <PieChart /> {t().quickAdd.bucket}
        </button>
        <button
          type="button"
          disabled={!w.buckets.length}
          onClick={() => open({ kind: 'new-goal' })}
        >
          <Target /> {t().quickAdd.goal}
        </button>
        <button
          type="button"
          disabled={!w.data.accounts.length}
          onClick={() => open({ kind: 'movement', repeat: true })}
        >
          <Repeat /> {t().quickAdd.recurring}
        </button>
      </div>
    </div>
  );
}

/* ================================================================== Movement */
// One side of a movement: outside the app, an account, or one of its buckets,
// listed under the account they belong to. The sides used last come first.
// Once chosen, the list folds down to the choice, so the form stays short.
function SidePicker({
  w,
  end,
  label,
  outside,
  value,
  exclude,
  amount = '',
  error = '',
  onChange,
}: {
  w: Wealth;
  end: 'from' | 'to';
  label: string;
  outside: string;
  value: string;
  exclude: string;
  // Buckets holding less than this are marked, on the "from" side.
  amount?: string;
  error?: string;
  onChange: (key: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const options = new Map<string, ChipOption>();
  options.set(OUTSIDE, {
    id: OUTSIDE,
    label: t().common.outside,
    sub: outside,
    color: OVERFLOW,
    hatched: true,
  });
  w.data.accounts.forEach((account, index) => {
    options.set(accountSide(account.id), {
      id: accountSide(account.id),
      label: account.name,
      sub: money(account.currentAmount),
      color: placeColor(index),
    });
    for (const bucket of account.buckets)
      options.set(bucketSide(bucket.id), {
        id: bucketSide(bucket.id),
        label: bucket.name,
        sub: money(bucket.currentAmount),
        color: bucketColor(w, bucket.id),
        short: Boolean(amount) && Number(amount) > Number(bucket.currentAmount),
      });
  });
  // Read once: the order should not shift while the person is choosing.
  const [recent] = useState(() => recentSides(end, new Set(options.keys())));
  const pick = (key: string) => {
    setEditing(false);
    onChange(key);
  };
  const chip = (key: string) => {
    const option = options.get(key);
    return !option || key === exclude ? null : (
      <Chip key={key} option={option} pressed={value === key} onPick={pick} />
    );
  };
  const chosen = value && value !== exclude ? options.get(value) : undefined;
  const folded = Boolean(chosen) && !editing;
  const shown = recent.filter((key) => key !== exclude);
  return (
    <fieldset className="field side-picker">
      <legend className="field-label">{label}</legend>
      {folded ? (
        <div className="side-chosen">
          {chip(value)}
          <button
            type="button"
            className="text-btn"
            onClick={() => setEditing(true)}
          >
            {t().movementForm.change}
          </button>
        </div>
      ) : (
        <>
          {shown.length > 0 && (
            <div className="side-recent">
              <span>{t().movementForm.recent}</span>
              <div className="chips">{shown.map(chip)}</div>
            </div>
          )}
          <div className="chips">{chip(OUTSIDE)}</div>
          {w.data.accounts.map((account) => (
            <div className="side-group" key={account.id}>
              <div className="chips">{chip(accountSide(account.id))}</div>
              {account.buckets.length > 0 && (
                <div className="chips side-buckets">
                  {account.buckets.map((bucket) => chip(bucketSide(bucket.id)))}
                </div>
              )}
            </div>
          ))}
        </>
      )}
      {error && (
        <p className="field-hint out" role="alert">
          {error}
        </p>
      )}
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
  redo,
}: FlowProps & {
  preset?: Preset;
  initial?: Partial<Draft>;
  repeat?: boolean;
  redo?: Refused;
}) {
  const places = w.places;
  const [draft, setDraft] = useState<Draft>(() => ({
    ...blankDraft(today()),
    ...(preset ? presetDraft(preset, places) : {}),
    ...start,
  }));
  const [raw, setRaw] = useState(
    start.amount ? amountForInput(start.amount) : '',
  );
  const [dateMode, setDateMode] = useState<'today' | 'yesterday' | 'other'>(
    () => dateModeOf(start.occurredAt ?? today()),
  );
  const [more, setMore] = useState(
    Boolean(start.description) ||
      (start.category !== undefined && start.category !== 'OTHER'),
  );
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
    (repeating && !name.trim() ? t().common.nameRecurring : '');
  const sentence = outline(full, places);
  const needsAccount =
    !places.accounts.length ||
    (preset === 'TRANSFER' && places.accounts.length < 2);
  const [saved, setSaved] = useSaved(close);
  // A bucket cannot go below zero: say so under "from", with what to do.
  const fromSide = parseSide(draft.from);
  const fromBucket =
    fromSide?.kind === 'bucket'
      ? places.buckets.find((item) => item.id === fromSide.id)
      : undefined;
  const short =
    !repeating &&
    fromBucket &&
    full.amount &&
    Number(full.amount) > Number(fromBucket.currentAmount)
      ? t().movement.bucketShort(
          fromBucket.name,
          money(fromBucket.currentAmount),
        )
      : '';

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (todo || blocked || saved) return;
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
      : await w.record(toMovement(full), redo?.id);
    if (!ok) return;
    rememberSides(full.from, full.to);
    if (repeating) setSaved(t().saved.recurring(name.trim()));
    else if (effect) setSaved(recordedText(effect, full.amount));
    else close();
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
            <Plus />{' '}
            {needsAccount ? t().common.addAccount : t().common.createBucket}
          </button>
        </div>
      </div>
    );

  return (
    <form className="flow" onSubmit={submit}>
      {redo && <Redoing />}
      <p
        className="effect-tag"
        data-kind={effect?.toLowerCase()}
        aria-live="polite"
      >
        {effect ? (
          <>
            <EffectIcon effect={effect} /> {t().effects[effect]}
          </>
        ) : (
          t().movementForm.typeFollows
        )}
      </p>
      <AmountInput
        hero
        value={raw}
        onChange={setRaw}
        focusOnMount={!start.amount}
      />

      <SidePicker
        w={w}
        end="from"
        label={t().common.from}
        outside={t().common.newMoney}
        value={draft.from}
        exclude=""
        amount={repeating ? '' : full.amount}
        error={short}
        onChange={(from) =>
          patch({ from, to: draft.to === from ? '' : draft.to })
        }
      />
      <SidePicker
        w={w}
        end="to"
        label={t().common.to}
        outside={t().common.spent}
        value={draft.to}
        exclude={draft.from}
        onChange={(to) => patch({ to })}
      />

      {/* A redo replaces one movement: it cannot become a recurring. */}
      {!redo && (
        <div className="toggle-row">
          <span>
            <b id="movement-repeat">{t().movementForm.repeat}</b>
            <small>{t().movementForm.repeatHint}</small>
          </span>
          <Switch
            labelledBy="movement-repeat"
            checked={repeating}
            onChange={setRepeating}
          />
        </div>
      )}

      {repeating ? (
        <div className="nested">
          <Field label={t().common.name}>
            <input
              className="input"
              required
              maxLength={255}
              placeholder={t().movementForm.namePlaceholder}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <ScheduleFields value={schedule} onChange={setSchedule} />
        </div>
      ) : (
        <div className="field">
          <span className="field-label">{t().movementForm.when}</span>
          <div className="chips">
            {(
              [
                ['today', t().common.today],
                ['yesterday', t().common.yesterday],
                ['other', t().common.otherDay],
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
              aria-label={t().common.transactionDate}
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
            <Field label={t().common.note}>
              <input
                className="input"
                maxLength={255}
                placeholder={t().movementForm.notePlaceholder}
                value={draft.description}
                onChange={(event) => patch({ description: event.target.value })}
              />
            </Field>
          )}
          <Chips
            label={t().common.category}
            options={categoryChips(
              typeOf(draft.from, draft.to),
              start.category,
              draft.category,
            )}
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
          <Plus />{' '}
          {repeating ? t().common.category : t().movementForm.noteAndCategory}
        </button>
      )}

      <p className="preview" data-label={t().movementForm.whatHappens}>
        {repeating && effect
          ? t().movementForm.repeatPreview(
              scheduleText(schedule),
              shortDay(schedule.startsOn),
              schedule.endsOn ? shortDay(schedule.endsOn) : '',
              `${sentence.charAt(0).toLowerCase()}${sentence.slice(1)}`,
            )
          : sentence}
      </p>
      {w.error && <Alert>{w.error}</Alert>}
      <Footer saved={saved}>
        <button
          type="submit"
          className="btn primary wide"
          disabled={w.busy || Boolean(todo)}
        >
          {w.busy
            ? t().common.saving
            : todo ||
              (repeating ? t().common.createRecurring : t().common.save)}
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
  const [saved, setSaved] = useSaved(close);
  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saved) return;
    if (await w.createAccount(name.trim(), type, parseAmount(raw)))
      setSaved(t().saved.account(name.trim()));
  }
  return (
    <form className="flow" onSubmit={submit}>
      <Field label={t().common.name}>
        <input
          className="input"
          required
          maxLength={255}
          placeholder={t().newAccount.namePlaceholder}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <div className="field">
        <span className="field-label">{t().common.type}</span>
        <div className="tiles two">
          {ACCOUNT_TYPES.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={type === value}
              className="tile choice"
              onClick={() => setType(value)}
            >
              <span className="tile-icon">
                {value === 'SAVINGS' ? <Landmark /> : <TrendingUp />}
              </span>
              <b>{t().accountTypes[value].label}</b>
              <small>{t().accountTypes[value].hint}</small>
            </button>
          ))}
        </div>
      </div>
      <AmountInput
        label={t().newAccount.howMuch}
        value={raw}
        onChange={setRaw}
      />
      <p className="field-hint">{t().newAccount.alreadyYours}</p>
      {w.error && <Alert>{w.error}</Alert>}
      <Footer saved={saved}>
        <button
          type="submit"
          className="btn primary wide"
          disabled={w.busy || !name.trim()}
        >
          {w.busy ? t().common.creating : t().newAccount.create}
        </button>
      </Footer>
    </form>
  );
}

/* ================================================================== New purpose */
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
  const [saved, setSaved] = useSaved(close);
  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accountId || saved) return;
    const ok = await w.createBucket(
      accountId,
      name.trim(),
      amount,
      goal ? { amount: parseAmount(goalRaw), date } : undefined,
    );
    if (ok) setSaved(t().saved.bucket(name.trim()));
  }
  if (!accounts.length)
    return (
      <div className="flow">
        <div className="blocked">
          <p>{t().newBucket.needsAccount}</p>
          <button
            type="button"
            className="btn primary"
            onClick={() => open({ kind: 'new-account' })}
          >
            <Plus /> {t().common.addAccount}
          </button>
        </div>
      </div>
    );
  return (
    <form className="flow" onSubmit={submit}>
      <Field label={t().common.name}>
        <input
          className="input"
          required
          maxLength={255}
          placeholder={t().newBucket.namePlaceholder}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <div className="chips suggestions">
        {t()
          .newBucket.suggestions.filter((item) => !taken.has(item))
          .map((item) => (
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
        label={t().newBucket.whichAccount}
        options={accounts.map((item, index) => ({
          id: item.id,
          label: item.name,
          sub: t().common.toAllocate(money(item.availableAmount)),
          color: placeColor(index),
        }))}
        value={accountId}
        onChange={setAccountId}
      />
      {account && (
        <>
          <AmountInput
            label={t().newBucket.howMuch}
            value={raw}
            onChange={setRaw}
          />
          {over > 0 ? (
            <p className="field-hint warn">
              <AlertTriangle aria-hidden="true" />{' '}
              {t().newBucket.overAllocates(money(over), account.name)}
            </p>
          ) : (
            <p className="field-hint">
              {t().newBucket.comesFrom(account.name, money(free))}{' '}
              {free > 0 && (
                <button
                  type="button"
                  className="text-btn inline"
                  onClick={() => setRaw(amountForInput(free))}
                >
                  {t().newBucket.useAll}
                </button>
              )}
            </p>
          )}
        </>
      )}
      <div className="toggle-row">
        <span>
          <b id="bucket-goal-toggle">{t().newBucket.setGoal}</b>
          <small>{t().newBucket.setGoalHint}</small>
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
            label={t().common.wantToSave}
            value={goalRaw}
            onChange={setGoalRaw}
          />
          <Field label={t().common.byWhenOptional}>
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
      <Footer saved={saved}>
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
            ? t().common.creating
            : accountId
              ? t().common.createBucket
              : t().newBucket.chooseAccount}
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
  const [saved, setSaved] = useSaved(close);
  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saved) return;
    if (await w.createGoal(bucket, parseAmount(raw), date))
      setSaved(t().saved.goal(money(parseAmount(raw))));
  }
  return (
    <form className="flow" onSubmit={submit}>
      {!bucketId && (
        <Chips
          label={t().newGoal.whichBucket}
          options={bucketChips(w)}
          value={bucket}
          onChange={setBucket}
        />
      )}
      <AmountInput
        hero
        label={t().common.wantToSave}
        value={raw}
        onChange={setRaw}
        focusOnMount={Boolean(bucketId)}
      />
      <Field label={t().common.byWhenOptional}>
        <input
          type="date"
          className="input"
          min={today()}
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
      </Field>
      <p className="field-hint">{t().newGoal.hint}</p>
      {w.error && <Alert>{w.error}</Alert>}
      <Footer saved={saved}>
        <button
          type="submit"
          className="btn primary wide"
          disabled={w.busy || !bucket || !parseAmount(raw)}
        >
          {w.busy ? t().common.saving : t().newGoal.create}
        </button>
      </Footer>
    </form>
  );
}

/* ================================================================== Account */
export function AccountSheet({
  w,
  open,
  id,
  redo,
}: FlowProps & { id: string; redo?: Refused }) {
  useNeed(w, 'valuations', 'assets', 'history', 'recurring');
  const account = w.data.accounts.find((item) => item.id === id);
  // A refused edit to redo opens the form with what it asked for.
  const asked =
    redo?.call === 'updateAccount' ? (redo.args[1] as AccountUpdate) : null;
  const [editing, setEditing] = useState(Boolean(asked));
  const [name, setName] = useState(asked?.name ?? account?.name ?? '');
  const [type, setType] = useState<AccountType | ''>(asked?.type ?? '');
  const [tracking, setTracking] = useState(false);
  if (!account) return <p className="footnote">{t().accountSheet.gone}</p>;
  const valuations = w.valuations[account.id] || [];
  const sorted = [...valuations].sort((a, b) =>
    b.valuedAt.localeCompare(a.valuedAt),
  );
  const latest = sorted[0];
  const balance = Number(account.currentAmount);
  const invested = latest ? investedOf(latest, balance) : balance;
  const gain = latest ? Number(latest.value) - invested : 0;
  const investing =
    account.type === 'INVESTMENT' ||
    account.marketValue != null ||
    valuations.length > 0;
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

  return (
    <div className="flow">
      <div className="detail-hero">
        <Money
          value={latest ? Number(latest.value) : balance}
          className="detail-figure"
        />
        <p>
          {latest
            ? t().accountSheet.valueOn(day(latest.valuedAt))
            : t().accountSheet.recordedBalance}
          {latest && (
            <em className={gain < 0 ? 'out' : 'in'}>
              {' '}
              {signed(gain)}
              {invested
                ? ` (${Math.abs(percent(gain, invested)).toLocaleString(locale(), { maximumFractionDigits: 1 })}%)`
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
          <ArrowDownLeft /> {t().presets.INCOME.title}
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
          <ArrowUpRight /> {t().presets.EXPENSE.title}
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
          <ArrowLeftRight /> {t().presets.TRANSFER.title}
        </button>
      </div>

      <section className="block">
        <div className="block-head">
          <h3>{t().tabs.finalidades}</h3>
          <button
            type="button"
            className="text-btn"
            onClick={() => open({ kind: 'new-bucket', accountId: account.id })}
          >
            <Plus /> {t().accountSheet.newBucket}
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
              <b>{t().accountSheet.givePurpose}</b>
              <small>
                {t().accountSheet.allUnallocated(money(account.currentAmount))}
              </small>
            </span>
          </button>
        )}
      </section>

      {investing || tracking ? (
        <section className="block">
          <h3>{t().accountSheet.marketValue}</h3>
          {w.valuationsLoading && !valuations.length ? (
            <div className="skeleton chart" />
          ) : (
            <ValuationChart
              accountId={account.id}
              valuations={valuations}
              balance={balance}
            />
          )}
          {latest && (
            <InvestedIn
              w={w}
              open={open}
              account={account}
              valuation={latest}
            />
          )}
          <RecordValue
            w={w}
            open={open}
            account={account}
            focusOnMount={tracking}
          />
          {sorted.length > 0 && (
            <details className="disclosure">
              <summary>{t().accountSheet.allValues(sorted.length)}</summary>
              <ul className="kv-list value-list">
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
                      <button
                        type="button"
                        className="icon-btn small"
                        aria-label={t().holdings.correctOn(day(item.valuedAt))}
                        onClick={() =>
                          open({
                            kind: 'valuation',
                            accountId: account.id,
                            id: item.id,
                          })
                        }
                      >
                        <Pencil />
                      </button>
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
            <b>{t().accountSheet.trackMarket}</b>
            <small>{t().accountSheet.trackMarketHint}</small>
          </span>
        </button>
      )}

      <RecurringsFor w={w} open={open} accountId={account.id} />

      {movements.length > 0 && (
        <section className="block">
          <h3>{t().common.recentTransactions}</h3>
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
                await saveEdit(w, asked ? redo : undefined, body, (replaces) =>
                  w.updateAccount(account.id, body, replaces),
                )
              )
                setEditing(false);
            }}
            ref={asked ? showForm : undefined}
          >
            {asked && <Redoing />}
            <Field label={t().common.name}>
              <input
                className="input"
                required
                maxLength={255}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <Chips
              label={t().common.type}
              options={[
                { id: '', label: t().accountSheet.keep },
                ...ACCOUNT_TYPES.map((value) => ({
                  id: value,
                  label: t().accountTypes[value].label,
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
                {t().common.cancel}
              </button>
              <button type="submit" className="btn primary" disabled={w.busy}>
                {t().common.save}
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            className="btn ghost wide"
            onClick={() => setEditing(true)}
          >
            <Pencil /> {t().accountSheet.edit}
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
  redo,
}: FlowProps & { id: string; redo?: Refused }) {
  useNeed(w, 'recurring');
  const bucket = w.buckets.find((item) => item.id === id);
  // A refused edit of the bucket or of one of its goals, to redo: its form
  // opens with what it asked for.
  const asked =
    redo?.call === 'updateBucket' ? (redo.args[1] as BucketUpdate) : null;
  const goalAsked =
    redo?.call === 'updateGoal' ? (redo.args[1] as GoalUpdate) : null;
  const redoneGoal = goalAsked
    ? bucket?.goals.find((goal) => goal.id === redo!.args[0])
    : undefined;
  const [editing, setEditing] = useState(Boolean(asked));
  const [name, setName] = useState(asked?.name ?? bucket?.name ?? '');
  const [raw, setRaw] = useState(() => {
    const amount = asked?.currentAmount ?? bucket?.currentAmount;
    return amount === undefined ? '' : amountForInput(amount);
  });
  // Only an empty bucket can move, and the account chips show only then.
  const [moveTo, setMoveTo] = useState(
    (Number(bucket?.currentAmount) === 0 ? asked?.accountId : undefined) ??
      bucket?.accountId ??
      '',
  );
  const [editingGoal, setEditingGoal] = useState(redoneGoal?.id ?? '');
  const [goalRaw, setGoalRaw] = useState(() => {
    const amount = goalAsked?.goalAmount ?? redoneGoal?.goalAmount;
    return amount === undefined ? '' : amountForInput(amount);
  });
  const [goalDate, setGoalDate] = useState(
    (goalAsked?.goalObjective === undefined
      ? redoneGoal?.goalObjective
      : goalAsked.goalObjective) ?? '',
  );
  const [confirming, setConfirming] = useState(false);
  if (!bucket) return <p className="footnote">{t().bucketSheet.gone}</p>;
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
              ? `${t().bucketSheet.of(money(line.target))} · ${line.text}`
              : t().bucketSheet.noGoalSet}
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
          <Plus /> {t().bucketSheet.allocateHere}
        </button>
        <button type="button" disabled={!holdsMoney} onClick={takeOut}>
          <ArrowLeftRight /> {t().bucketSheet.move}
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
          <ArrowUpRight /> {t().bucketSheet.spend}
        </button>
      </div>
      {account && free < 0 && (
        <p className="field-hint warn">
          <AlertTriangle aria-hidden="true" />{' '}
          {t().bucketSheet.accountExceeded(account.name, money(-free))}
        </p>
      )}

      <section className="block">
        <div className="block-head">
          <h3>{t().bucketSheet.goals}</h3>
          <button
            type="button"
            className="text-btn"
            onClick={() => open({ kind: 'new-goal', bucketId: bucket.id })}
          >
            <Plus /> {t().bucketSheet.newGoal}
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
                      const redoing =
                        goal.id === redoneGoal?.id ? redo : undefined;
                      if (
                        await saveEdit(w, redoing, body, (replaces) =>
                          w.updateGoal(goal.id, body, replaces),
                        )
                      )
                        setEditingGoal('');
                    }}
                    ref={goal.id === redoneGoal?.id ? showForm : undefined}
                  >
                    {goal.id === redoneGoal?.id && <Redoing />}
                    <AmountInput
                      label={t().common.amount}
                      value={goalRaw}
                      onChange={setGoalRaw}
                    />
                    <Field label={t().bucketSheet.byWhen}>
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
                        {t().common.cancel}
                      </button>
                      <button
                        type="submit"
                        className="btn primary"
                        disabled={w.busy}
                      >
                        {t().common.save}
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
                        ? t().bucketSheet.until(monthYear(goal.goalObjective))
                        : t().common.noDate}
                      {progress.reached
                        ? t().bucketSheet.reached
                        : t().bucketSheet.progress(
                            progress.done.toFixed(0),
                            money(progress.left),
                          )}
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
                    aria-label={t().bucketSheet.editGoal}
                    onClick={() => {
                      setGoalRaw(amountForInput(goal.goalAmount));
                      setGoalDate(goal.goalObjective ?? '');
                      setEditingGoal(goal.id);
                    }}
                  >
                    <Pencil />
                  </button>
                  <button
                    type="button"
                    className="icon-btn danger"
                    aria-label={t().bucketSheet.removeGoal}
                    disabled={w.busy}
                    onClick={() => void w.deleteGoal(goal.id)}
                  >
                    <Trash2 />
                  </button>
                  {/* Quiet until the money is there; spending recorded
                      already can mark any goal. */}
                  <button
                    type="button"
                    className={
                      progress.reached
                        ? 'btn primary compact goal-spent'
                        : 'text-btn goal-spent'
                    }
                    aria-label={t().bucketSheet.markSpentOf(
                      money(goal.goalAmount),
                    )}
                    onClick={() =>
                      open({
                        kind: 'complete-goal',
                        id: goal.id,
                        bucketId: bucket.id,
                      })
                    }
                  >
                    <Check /> {t().bucketSheet.markSpent}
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
              <b>{t().bucketSheet.setGoal}</b>
              <small>{t().bucketSheet.setGoalHint}</small>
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
                await saveEdit(w, asked ? redo : undefined, body, (replaces) =>
                  w.updateBucket(bucket.id, body, replaces),
                )
              )
                setEditing(false);
            }}
            ref={asked ? showForm : undefined}
          >
            {asked && <Redoing />}
            <Field label={t().common.name}>
              <input
                className="input"
                required
                maxLength={255}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <AmountInput
              label={t().bucketSheet.allocated}
              value={raw}
              onChange={setRaw}
            />
            <p className="field-hint">
              {t().bucketSheet.correcting(account?.name ?? '')}
            </p>
            {w.data.accounts.length > 1 &&
              (holdsMoney ? (
                <div className="field">
                  <span className="field-label">{t().common.account}</span>
                  <p className="field-hint">
                    {t().bucketSheet.onlyEmptyMoves(
                      account?.name ?? '…',
                      money(balance),
                    )}{' '}
                    <button
                      type="button"
                      className="text-btn inline"
                      onClick={takeOut}
                    >
                      {t().bucketSheet.moveMoney}
                    </button>
                  </p>
                </div>
              ) : (
                <Chips
                  label={t().common.account}
                  hint={t().bucketSheet.emptyCanMove}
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
                {t().common.cancel}
              </button>
              <button type="submit" className="btn primary" disabled={w.busy}>
                {t().common.save}
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            className="btn ghost wide"
            onClick={() => setEditing(true)}
          >
            <Pencil /> {t().bucketSheet.edit}
          </button>
        )}
      </section>

      <section className="block danger-zone">
        {confirming ? (
          <>
            <p className="field-hint">{t().bucketSheet.archiveWarning}</p>
            <div className="btn-row">
              <button
                type="button"
                className="btn ghost"
                onClick={() => setConfirming(false)}
              >
                {t().common.cancel}
              </button>
              <button
                type="button"
                className="btn danger"
                disabled={w.busy}
                onClick={async () => {
                  if (await w.archiveBucket(bucket.id)) close();
                }}
              >
                <Archive /> {t().bucketSheet.archive}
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
              <Archive /> {t().bucketSheet.archiveBucket}
            </button>
            {holdsMoney && (
              <p className="field-hint center">
                {t().bucketSheet.emptyFirst(money(balance))}
              </p>
            )}
          </>
        )}
      </section>
    </div>
  );
}

/* ================================================================== Movement detail */
export function TransactionSheet({
  w,
  close,
  id,
  redo,
}: FlowProps & { id: string; redo?: Refused }) {
  useNeed(w, 'history');
  const [confirming, setConfirming] = useState(false);
  const item = w.transactions.find((entry) => entry.transactionId === id);
  if (!item && !w.loaded.history) return <SkeletonList rows={2} />;
  if (!item) return <p className="footnote">{t().transactionSheet.gone}</p>;
  const reversed = reversedIds(w.transactions).has(item.transactionId);
  const value = Number(item.transactionAmount) || 0;
  const recorded = recordedOn(item, w.device);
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
          <dt>{t().common.date}</dt>
          <dd>{day(item.occurredAt)}</dd>
        </div>
        <div>
          <dt>{t().common.route}</dt>
          <dd>{movementRoute(item)}</dd>
        </div>
        <div>
          <dt>{t().common.category}</dt>
          <dd>{categoryLabel(item.category)}</dd>
        </div>
        {noteOf(item) && (
          <div>
            <dt>{t().common.note}</dt>
            <dd>{noteOf(item)}</dd>
          </div>
        )}
        {recorded && (
          <div>
            <dt>{t().transactionSheet.recordedOn}</dt>
            <dd>{recorded}</dd>
          </div>
        )}
      </dl>
      {/* A reversal counts under the category of what it undoes. */}
      {!item.reversalOf && (
        <CategoryEdit w={w} close={close} item={item} redo={redo} />
      )}
      {item.reversalOf ? (
        <p className="footnote">{t().transactionSheet.undoesEarlier}</p>
      ) : reversed ? (
        <p className="footnote">{t().transactionSheet.alreadyReversed}</p>
      ) : confirming ? (
        <div className="block danger-zone">
          <p className="field-hint">{t().transactionSheet.reverseWarning}</p>
          {w.error && <Alert>{w.error}</Alert>}
          <div className="btn-row">
            <button
              type="button"
              className="btn ghost"
              onClick={() => setConfirming(false)}
            >
              {t().common.cancel}
            </button>
            <button
              type="button"
              className="btn danger"
              disabled={w.busy}
              onClick={async () => {
                if (await w.reverse(item.transactionId)) close();
              }}
            >
              <Undo2 /> {t().transactionSheet.reverse}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="btn ghost danger wide"
          onClick={() => setConfirming(true)}
        >
          <Undo2 /> {t().transactionSheet.reverseTransaction}
        </button>
      )}
    </div>
  );
}

// Once saved the sheet closes: the history starts over from its newest page,
// which may not hold this movement.
function CategoryEdit({
  w,
  close,
  item,
  redo,
}: Pick<FlowProps, 'w' | 'close'> & { item: Transaction; redo?: Refused }) {
  const [editing, setEditing] = useState(Boolean(redo));
  const [category, setCategory] = useState(
    (redo?.args[1] as TransactionUpdate | undefined)?.category ?? item.category,
  );
  if (!editing)
    return (
      <button
        type="button"
        className="btn ghost wide"
        onClick={() => setEditing(true)}
      >
        <Pencil /> {t().transactionSheet.changeCategory}
      </button>
    );
  return (
    <form
      className="flow"
      onSubmit={async (event) => {
        event.preventDefault();
        const body = category === item.category ? {} : { category };
        if (
          await saveEdit(w, redo, body, (replaces) =>
            w.recategorize(item.transactionId, category, replaces),
          )
        )
          close();
      }}
    >
      {redo && <Redoing />}
      <Chips
        label={t().common.category}
        options={categoryChips(item.type, item.category, category)}
        value={category}
        onChange={setCategory}
      />
      {w.error && <Alert>{w.error}</Alert>}
      <div className="btn-row">
        <button
          type="button"
          className="btn ghost"
          onClick={() => {
            setCategory(item.category);
            setEditing(false);
          }}
        >
          {t().common.cancel}
        </button>
        <button type="submit" className="btn primary" disabled={w.busy}>
          {t().common.save}
        </button>
      </div>
    </form>
  );
}

/* ================================================================== Due occurrence */
// The oldest occurrence of one recurring still waiting. The amount can change
// (a bill that varies); the date defaults to the day it was due.
export function DueSheet({
  w,
  open,
  close,
  id,
  redo,
}: FlowProps & { id: string; redo?: Refused }) {
  useNeed(w, 'recurring');
  const group = dueGroups(w.due).find((item) => item.first.recurringId === id);
  if (!group && !w.loaded.recurring) return <SkeletonList rows={2} />;
  if (!group)
    return (
      <div className="flow">
        <p className="footnote">{t().due.nothingLeft}</p>
        <button type="button" className="btn ghost wide" onClick={close}>
          {t().common.close}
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
      redo={redo}
    />
  );
}

function DueForm({
  w,
  open,
  close,
  group,
  redo,
}: FlowProps & { group: DueGroup; redo?: Refused }) {
  const { first, count } = group;
  const id = first.recurringId;
  const item = w.recurring.find((entry) => entry.id === id);
  // A refused confirm to redo starts from the amount and date it named.
  const asked =
    redo?.call === 'confirmOccurrence' ? (redo.args[1] as ConfirmBody) : {};
  const [raw, setRaw] = useState(
    amountForInput(asked.transactionAmount ?? first.transactionAmount),
  );
  const [when, setWhen] = useState<'due' | 'today' | 'other'>(
    asked.occurredAt && asked.occurredAt !== first.dueOn ? 'other' : 'due',
  );
  const [date, setDate] = useState(asked.occurredAt ?? first.dueOn);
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
      ok = await w.confirmDue(id, body, redo?.id);
    } else ok = await w.skipDue(id, redo?.id);
    setWorking('');
    // With more waiting, the sheet stays open on the next one.
    if (ok && count === 1) close();
  }

  return (
    <div className="flow">
      {redo && <Redoing />}
      <div
        className="detail-hero center due-hero"
        data-type={first.type.toLowerCase()}
      >
        <DateTile date={first.dueOn} effect={effect} big />
        <p>
          {t().due.wasDue(
            dueToday ? t().recurring.today : shortDay(first.dueOn),
          )}
          {route && ` · ${route}`}
        </p>
      </div>
      <AmountInput label={t().common.amount} value={raw} onChange={setRaw} />
      <p className="field-hint">{t().due.amountHint}</p>
      <div className="field">
        <span className="field-label">{t().common.transactionDate}</span>
        <div className="chips">
          <button
            type="button"
            className="chip"
            aria-pressed={when === 'due'}
            onClick={() => setWhen('due')}
          >
            {dueToday
              ? t().common.today
              : t().due.onDueDay(shortDay(first.dueOn))}
          </button>
          {!dueToday && (
            <button
              type="button"
              className="chip"
              aria-pressed={when === 'today'}
              onClick={() => setWhen('today')}
            >
              {t().common.today}
            </button>
          )}
          <button
            type="button"
            className="chip"
            aria-pressed={when === 'other'}
            onClick={() => setWhen('other')}
          >
            {t().common.otherDay}
          </button>
        </div>
        {when === 'other' && (
          <input
            type="date"
            className="input"
            aria-label={t().common.transactionDate}
            required
            max={today()}
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        )}
      </div>
      {count > 1 && (
        <p className="field-hint">{t().due.moreAfter(count - 1)}</p>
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
            {working === 'skip' ? t().common.skipping : t().common.skip}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={w.busy || !amount || (when === 'other' && !date)}
            onClick={() => void act('confirm')}
          >
            {working === 'confirm' ? t().common.confirming : t().common.confirm}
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
  if (!item) return <p className="footnote">{t().recurringSheet.gone}</p>;
  const effect = recurringEffect(item, w.places);
  const route = routeOf(item, w.places);
  const waiting = w.due.filter((entry) => entry.recurringId === item.id);
  const started = item.startsOn <= today();

  function startEditing() {
    setName(item!.name);
    setRaw(amountForInput(item!.transactionAmount));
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
      }) || (!edit.name ? t().common.nameRecurring : '');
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
        <Field label={t().common.name}>
          <input
            className="input"
            required
            maxLength={255}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <AmountInput label={t().common.amount} value={raw} onChange={setRaw} />
        <SidePicker
          w={w}
          end="from"
          label={t().common.from}
          outside={t().common.newMoney}
          value={from}
          exclude=""
          onChange={(next) => {
            setFrom(next);
            if (next === to) setTo('');
          }}
        />
        <SidePicker
          w={w}
          end="to"
          label={t().common.to}
          outside={t().common.spent}
          value={to}
          exclude={from}
          onChange={setTo}
        />
        <Chips
          label={t().common.category}
          options={categoryChips(typeOf(from, to), item.category, category)}
          value={category}
          onChange={setCategory}
        />
        <ScheduleFields value={schedule} onChange={setSchedule} existing />
        {rescheduled && waiting.length > 0 && (
          <p className="field-hint warn">
            <AlertTriangle aria-hidden="true" />
            {t().recurringSheet.rescheduleWarning(waiting.length)}
          </p>
        )}
        {w.error && <Alert>{w.error}</Alert>}
        <div className="btn-row">
          <button
            type="button"
            className="btn ghost"
            onClick={() => setEditing(false)}
          >
            {t().common.cancel}
          </button>
          <button
            type="submit"
            className="btn primary"
            disabled={w.busy || Boolean(todo)}
          >
            {w.busy ? t().common.saving : todo || t().common.save}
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
            ? t().recurringSheet.nextOn(shortDay(item.nextOn))
            : t().recurringSheet.ended}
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
                ? t().recurringSheet.pending(1)
                : t().recurringSheet.pending(waiting.length)}
            </b>
            <small>
              {t().recurringSheet.oldestFrom(shortDay(waiting[0].dueOn))}
            </small>
          </span>
        </button>
      )}

      <dl className="facts">
        <div>
          <dt>{t().common.route}</dt>
          <dd>{route || t().common.noRoute}</dd>
        </div>
        <div>
          <dt>{t().common.category}</dt>
          <dd>{categoryLabel(item.category)}</dd>
        </div>
        <div>
          <dt>
            {started ? t().recurringSheet.started : t().recurringSheet.starts}
          </dt>
          <dd>{shortDay(item.startsOn)}</dd>
        </div>
        <div>
          <dt>{t().recurringSheet.ends}</dt>
          <dd>{item.endsOn ? shortDay(item.endsOn) : t().common.never}</dd>
        </div>
        <div>
          <dt>{t().recurringSheet.recording}</dt>
          <dd>
            {item.mode === 'AUTO'
              ? t().schedule.autoMode
              : t().schedule.confirmMode}
          </dd>
        </div>
      </dl>

      <button type="button" className="btn ghost wide" onClick={startEditing}>
        <Pencil /> {t().recurringSheet.edit}
      </button>

      <section className="block danger-zone">
        {deleting ? (
          <>
            <p className="field-hint">{t().recurringSheet.deleteWarning}</p>
            {w.error && <Alert>{w.error}</Alert>}
            <div className="btn-row">
              <button
                type="button"
                className="btn ghost"
                onClick={() => setDeleting(false)}
              >
                {t().common.cancel}
              </button>
              <button
                type="button"
                className="btn danger"
                disabled={w.busy}
                onClick={async () => {
                  if (await w.deleteRecurring(item.id)) close();
                }}
              >
                <Trash2 /> {t().recurringSheet.delete}
              </button>
            </div>
          </>
        ) : (
          <button
            type="button"
            className="btn ghost danger wide"
            onClick={() => setDeleting(true)}
          >
            <Trash2 /> {t().recurringSheet.deleteRecurring}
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
  onMove,
}: FlowProps & {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  onIntro: () => void;
  // Opens the move of this device's data to a server; local mode only.
  onMove?: () => void;
}) {
  const [leaving, setLeaving] = useState(false);
  // On this device there is nobody signed in, nor anyone to sign out.
  const me = w.mode?.kind === 'server' ? w.me : null;
  // Signing out drops the outbox: what has not reached the server is lost.
  const unsent = w.sync.waiting + w.sync.refused;
  return (
    <div className="flow">
      {me && (
        <div className="profile-card">
          <span className="avatar big">{initial(me.name ?? me.email)}</span>
          <span>
            <b>{me.name ?? t().settings.signedIn}</b>
            <small>{me.email}</small>
          </span>
        </div>
      )}
      {me && (
        <section className="block">
          <h3>{t().settings.session}</h3>
          {leaving ? (
            <div className="confirm">
              <p>{t().settings.signOutHere}</p>
              {unsent > 0 && (
                <p className="confirm-warning" role="alert">
                  <AlertTriangle aria-hidden="true" />
                  {t().settings.signOutLoses(unsent)}
                </p>
              )}
              <div className="btn-row">
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => setLeaving(false)}
                >
                  {t().common.cancel}
                </button>
                <button
                  type="button"
                  className="btn danger"
                  onClick={() => {
                    close();
                    void w.disconnect();
                  }}
                >
                  <LogOut /> {t().settings.signOut}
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
                {t().welcome.signOut}
                <small>{t().settings.signOutHint}</small>
              </span>
            </button>
          )}
        </section>
      )}
      <section className="block">
        <h3>{t().settings.appearance}</h3>
        <Segmented
          label={t().settings.theme}
          options={[
            { value: 'system', label: t().settings.system },
            { value: 'light', label: t().settings.light },
            { value: 'dark', label: t().settings.dark },
          ]}
          value={theme}
          onChange={setTheme}
        />
      </section>
      <section className="block">
        <h3>{t().settings.language}</h3>
        <LanguageSwitch />
      </section>
      <section className="block">
        <h3>{t().settings.help}</h3>
        <button type="button" className="menu-item" onClick={onIntro}>
          <span className="menu-icon">
            <PieChart />
          </span>
          <span className="menu-text">
            {t().settings.introAgain}
            <small>{t().settings.introHint}</small>
          </span>
        </button>
      </section>
      {isNative() && <NativeSettings w={w} />}
      {w.mode && <DataSettings w={w} mode={w.mode} onMove={onMove} />}
      {w.mode?.kind === 'local' && w.data.userId && <BackupSettings w={w} />}
      {w.mode?.kind === 'server' && <ServerSettings w={w} />}
    </div>
  );
}

// Every screen that shows the backups' state reads it again after any change
// to it, so the home reminder and Settings agree.
const backupReaders = new Set<() => void>();

async function changeBackups(change: (backups: Backups) => Promise<void>) {
  await change(await deviceBackups());
  for (const read of backupReaders) read();
}

// The backups of this device's data, once it is open (`on`), and whether the
// browser keeps it: the first use asks it to.
export function useBackups(on: boolean) {
  const [state, setState] = useState<BackupState | null>(null);
  const [persisted, setPersisted] = useState(true);
  useEffect(() => {
    if (!on) return;
    let current = true;
    const read = () =>
      void deviceBackups()
        .then((backups) => backups.state())
        .then((next) => current && setState(next))
        // Without its state the reminder stays hidden; nothing else waits.
        .catch(() => undefined);
    read();
    backupReaders.add(read);
    void keepStorage().then((kept) => current && setPersisted(kept));
    return () => {
      current = false;
      backupReaders.delete(read);
    };
  }, [on]);
  return { state, persisted };
}

// Exports and says how it went. Closing Android's share sheet is no error.
export async function exportNow(w: Wealth) {
  try {
    await changeBackups((backups) => backups.export());
    w.setNotice(t().backup.exported);
  } catch (e) {
    if (!cancelled(e)) w.setError((e as Error).message);
  }
}

export const dismissBackupReminder = () =>
  changeBackups((backups) => backups.dismissReminder());

// The local date of an ISO timestamp, as the app writes dates.
const localDay = (at: string) => day(new Date(at).toLocaleDateString('en-CA'));

export const lastExportLine = (state: BackupState | null) =>
  state?.lastExportAt
    ? t().backup.lastExport(localDay(state.lastExportAt))
    : t().backup.neverExported;

// Export, and import after showing what the file holds. A file that is not a
// backup of this app is refused before anything changes.
function BackupSettings({ w }: { w: Wealth }) {
  const say = t().backup;
  const { state, persisted } = useBackups(true);
  const picker = useRef<HTMLInputElement>(null);
  const [opened, setOpened] = useState<Extract<Opened, { ok: true }>>();
  const [problem, setProblem] = useState('');
  const [working, setWorking] = useState(false);

  async function read(file: File) {
    setProblem('');
    setOpened(undefined);
    try {
      const result = await (await deviceBackups()).open(await file.text());
      if (result.ok) setOpened(result);
      else setProblem(say.refused[result.reason]);
    } catch (e) {
      setProblem((e as Error).message);
    }
  }
  async function replace(backup: CheckedBackup) {
    setWorking(true);
    setProblem('');
    try {
      await changeBackups((backups) => backups.restore(backup));
      setOpened(undefined);
      await w.reload();
      w.setNotice(say.imported);
    } catch (e) {
      setProblem(say.importFailed((e as Error).message));
    } finally {
      setWorking(false);
    }
  }

  const contents = opened?.contents;
  return (
    <section className="block">
      <h3>{say.title}</h3>
      {!persisted && (
        <p className="warn-note">
          <AlertTriangle aria-hidden="true" />
          {say.notPersistent}
        </p>
      )}
      <button
        type="button"
        className="menu-item"
        disabled={working}
        onClick={() => void exportNow(w)}
      >
        <span className="menu-icon">
          <Download />
        </span>
        <span className="menu-text">
          {say.export}
          <small>{lastExportLine(state)}</small>
        </span>
      </button>
      <button
        type="button"
        className="menu-item"
        disabled={working}
        onClick={() => picker.current?.click()}
      >
        <span className="menu-icon">
          <Upload />
        </span>
        <span className="menu-text">
          {say.import}
          <small>{say.importHint}</small>
        </span>
      </button>
      <input
        ref={picker}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          // The same file can be picked again after a refusal.
          event.target.value = '';
          if (file) void read(file);
        }}
      />
      {problem && <Alert>{problem}</Alert>}
      {opened && contents && (
        <div className="confirm">
          <p>{say.replaceWarning}</p>
          <dl className="facts">
            <div>
              <dt>{say.holds}</dt>
              <dd>{say.contents(contents.accounts, contents.movements)}</dd>
            </div>
            {contents.from && contents.to && (
              <div>
                <dt>{say.dates}</dt>
                <dd>{say.range(day(contents.from), day(contents.to))}</dd>
              </div>
            )}
            <div>
              <dt>{say.exportedOn}</dt>
              <dd>{localDay(contents.exportedAt)}</dd>
            </div>
          </dl>
          <div className="btn-row">
            <button
              type="button"
              className="btn ghost"
              disabled={working}
              onClick={() => setOpened(undefined)}
            >
              {t().common.cancel}
            </button>
            <button
              type="button"
              className="btn danger"
              disabled={working}
              onClick={() => void replace(opened.backup)}
            >
              <Upload /> {say.replace}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

// Where the data is kept, and the switch to the other place. Switching
// deletes nothing: the data on this device waits for the next switch back.
function DataSettings({
  w,
  mode,
  onMove,
}: {
  w: Wealth;
  mode: Mode;
  onMove?: () => void;
}) {
  const local = mode.kind === 'local';
  return (
    <section className="block">
      <h3>{t().mode.data}</h3>
      <div className="menu-item">
        <span className="menu-icon">
          {local ? <MonitorSmartphone /> : <Server />}
        </span>
        <span className="menu-text">
          {local ? t().mode.local : t().mode.server}
          <small>
            {local
              ? t().mode.localHint
              : serverUrl().replace(/^https?:\/\//, '') || t().mode.serverHint}
          </small>
        </span>
      </div>
      <button
        type="button"
        className="menu-item"
        onClick={() =>
          void w.chooseMode(
            local ? { kind: 'server', url: serverUrl() } : { kind: 'local' },
          )
        }
      >
        <span className="menu-icon">
          <ArrowLeftRight />
        </span>
        <span className="menu-text">
          {local ? t().mode.useServer : t().mode.useLocal}
          <small>
            {local ? t().mode.useServerHint : t().mode.useLocalHint}
          </small>
        </span>
      </button>
      {local && onMove && w.data.userId && (
        <button type="button" className="menu-item" onClick={onMove}>
          <span className="menu-icon">
            <ServerCog />
          </span>
          <span className="menu-text">
            {t().move.offer}
            <small>{t().move.offerHint}</small>
          </span>
        </button>
      )}
    </section>
  );
}
