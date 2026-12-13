'use client';
import { useState } from 'react';
import { AlertTriangle, ArrowRight, Plus, Repeat } from 'lucide-react';
import { Empty, Field, Segmented, SkeletonList } from '@/components/kit';
import type { Open } from '@/components/flows';
import { money, today } from '@/lib/format';
import { t } from '@/lib/i18n';
import { storedMode } from '@/lib/mode';
import type { Effect } from '@/lib/movement';
import {
  defaultDay,
  dueGroups,
  dueWhen,
  FREQUENCIES,
  monthlyTotals,
  recurringEffect,
  routeOf,
  scheduleOf,
  scheduleShort,
  tileParts,
  untilWhen,
  type Schedule,
} from '@/lib/recurring';
import type { MovementType, Recurring, RecurringMode } from '@/lib/types';
import type { Wealth } from '@/lib/use-wealth';

const capitalize = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

export const signOf = (type: MovementType) =>
  type === 'INCOME' ? '+' : type === 'EXPENSE' ? '−' : '';

/* ------------------------------------------------------------------ Date tile
   A recurring is about when: a leaf of a desk calendar, banded in the colour of
   what the movement does. Movements carry an arrow; recurrings carry a date. */
export function DateTile({
  date,
  effect,
  big = false,
}: {
  date: string | null;
  effect?: Effect;
  big?: boolean;
}) {
  const parts = date ? tileParts(date) : null;
  return (
    <span
      className={big ? 'date-tile big' : 'date-tile'}
      data-kind={effect?.toLowerCase()}
      aria-hidden="true"
    >
      <b>{parts ? parts.day : '—'}</b>
      <small>{parts ? parts.month : t().schedule.end}</small>
    </span>
  );
}

/* ------------------------------------------------------------------ Schedule
   How often, from when, until when. The day follows the start date until the
   person picks one, so the common case is a single tap on the frequency. */
export function ScheduleFields({
  value,
  onChange,
  existing = false,
}: {
  value: Schedule;
  onChange: (next: Schedule) => void;
  // An existing recurring already has its day; a new one borrows the start's.
  // Editing its schedule restarts it from today, so a past start means nothing.
  existing?: boolean;
}) {
  const [chosen, setChosen] = useState(existing);
  const [ending, setEnding] = useState(Boolean(value.endsOn));
  const { frequency, day, startsOn, endsOn, mode } = value;
  const weekly = frequency === 'WEEKLY';
  const set = (next: Partial<Schedule>) => onChange({ ...value, ...next });

  return (
    <>
      <fieldset className="field">
        <legend className="field-label">{t().schedule.repeats}</legend>
        <Segmented
          label={t().schedule.frequency}
          options={FREQUENCIES.map((value) => ({
            value,
            label: t().recurring.frequencies[value],
          }))}
          value={frequency}
          onChange={(next) => {
            // A weekday and a day of the month do not translate into each other.
            const keep = chosen && weekly === (next === 'WEEKLY');
            if (!keep) setChosen(false);
            set({
              frequency: next,
              day: keep ? day : defaultDay(next, startsOn),
            });
          }}
        />
      </fieldset>

      <Field
        label={t().schedule.starts}
        hint={
          !existing && startsOn && startsOn < today()
            ? t().schedule.startsInPast
            : undefined
        }
      >
        <input
          type="date"
          className="input"
          required
          value={startsOn}
          onChange={(event) => {
            const next = event.target.value;
            if (!next) return;
            set({
              startsOn: next,
              ...(chosen ? {} : { day: defaultDay(frequency, next) }),
              ...(endsOn && endsOn < next ? { endsOn: next } : {}),
            });
          }}
        />
      </Field>

      <fieldset className="field">
        <legend className="field-label">
          {weekly ? t().schedule.onWeekday : t().schedule.onDay}
        </legend>
        <div className={weekly ? 'day-grid week' : 'day-grid'}>
          {(weekly
            ? t().recurring.weekdays.map((item) => item.short)
            : Array.from({ length: 31 }, (_, index) => String(index + 1))
          ).map((label, index) => (
            <button
              key={label}
              type="button"
              aria-pressed={day === index + 1}
              aria-label={
                weekly
                  ? t().recurring.weekdays[index].long
                  : t().schedule.day(index + 1)
              }
              onClick={() => {
                setChosen(true);
                set({ day: index + 1 });
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {!weekly && day >= 29 && (
          <small className="field-hint">{t().schedule.shortMonths}</small>
        )}
        {frequency === 'YEARLY' && (
          <small className="field-hint">{t().schedule.yearMonth}</small>
        )}
      </fieldset>

      <fieldset className="field">
        <legend className="field-label">{t().schedule.ends}</legend>
        <div className="chips">
          <button
            type="button"
            className="chip"
            aria-pressed={!ending}
            onClick={() => {
              setEnding(false);
              set({ endsOn: '' });
            }}
          >
            {t().common.never}
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={ending}
            onClick={() => setEnding(true)}
          >
            {t().schedule.onADate}
          </button>
        </div>
        {ending && (
          <input
            type="date"
            className="input"
            aria-label={t().schedule.endDate}
            required
            min={startsOn}
            value={endsOn}
            onChange={(event) => set({ endsOn: event.target.value })}
          />
        )}
      </fieldset>

      <fieldset className="field">
        <legend className="field-label">{t().schedule.howRecorded}</legend>
        <Segmented<RecurringMode>
          label={t().schedule.mode}
          options={[
            { value: 'CONFIRM', label: t().schedule.confirmMode },
            { value: 'AUTO', label: t().schedule.autoMode },
          ]}
          value={mode}
          onChange={(next) => set({ mode: next })}
        />
        {mode === 'CONFIRM' ? (
          <small className="field-hint">{t().schedule.confirmHint}</small>
        ) : storedMode()?.kind === 'local' ? (
          <small className="field-hint">{t().mode.autoOnDevice}</small>
        ) : (
          <p className="field-hint warn">
            <AlertTriangle aria-hidden="true" />
            {t().schedule.autoNotActive}
          </p>
        )}
      </fieldset>
    </>
  );
}

/* ------------------------------------------------------------------ Due card
   What has come due and is waiting for the person, on the home screen. One
   entry per recurring: only its oldest occurrence can be handled. */
export function DueCard({ w, open }: { w: Wealth; open: Open }) {
  const [working, setWorking] = useState('');
  const groups = dueGroups(w.due);
  if (!groups.length) return null;

  async function act(id: string, action: 'confirm' | 'skip') {
    setWorking(`${action}:${id}`);
    await (action === 'confirm' ? w.confirmDue(id) : w.skipDue(id));
    setWorking('');
  }

  return (
    <section className="card due" aria-labelledby="due-title">
      <header className="due-head">
        <h2 id="due-title">{t().due.title}</h2>
        <span
          className="due-count"
          aria-label={t().common.toConfirm(w.due.length)}
        >
          {w.due.length}
        </span>
      </header>
      <ul>
        {groups.map(({ first, count }) => {
          const id = first.recurringId;
          const effect = recurringEffect(first, w.places);
          const route = routeOf(first, w.places);
          // An automatic one the server could not record: nobody can
          // confirm or skip it, so it says why and opens the recurring.
          const stuck = first.reason ?? '';
          return (
            <li key={id} className="due-item">
              <button
                type="button"
                className="tx"
                data-type={first.type.toLowerCase()}
                onClick={() =>
                  open(stuck ? { kind: 'recurring', id } : { kind: 'due', id })
                }
              >
                <DateTile date={first.dueOn} effect={effect} />
                <span className="tx-text">
                  <b>{first.name}</b>
                  {route && <small>{route}</small>}
                  <small className="due-when">
                    {capitalize(dueWhen(first.dueOn))}
                    {count > 1 && t().due.overdue(count - 1)}
                  </small>
                </span>
                <span className="tx-amount">
                  {signOf(first.type)}
                  {money(first.transactionAmount)}
                </span>
              </button>
              {stuck ? (
                <div className="due-actions">
                  <p className="field-hint warn">
                    <AlertTriangle aria-hidden="true" />
                    <span>
                      {t().due.notRecorded(stuck)} {t().due.triedAgain}
                    </span>
                  </p>
                </div>
              ) : (
                <div className="due-actions">
                  <button
                    type="button"
                    className="btn ghost compact"
                    disabled={w.busy}
                    onClick={() => void act(id, 'skip')}
                  >
                    {working === `skip:${id}`
                      ? t().common.skipping
                      : t().common.skip}
                  </button>
                  <button
                    type="button"
                    className="btn primary compact"
                    disabled={w.busy}
                    onClick={() => void act(id, 'confirm')}
                  >
                    {working === `confirm:${id}`
                      ? t().common.confirming
                      : t().common.confirm}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ------------------------------------------------------------------ Upcoming
   The next recurrings on the home screen, as a strip of calendar leaves, so
   they can be found without going looking. What is already waiting is in the
   card above, not repeated here. */
export function UpcomingRail({
  w,
  open,
  invite,
  onSeeAll,
}: {
  w: Wealth;
  open: Open;
  // Off while the first steps card is showing: it already asks for one.
  invite: boolean;
  onSeeAll: () => void;
}) {
  const create = () => open({ kind: 'movement', repeat: true });
  if (!w.loaded.recurring) return null;
  if (!w.recurring.length) {
    // An invitation, once the person is using the app and has none.
    if (
      !invite ||
      w.recurringError ||
      !w.data.accounts.length ||
      !w.transactions.length
    )
      return null;
    return (
      <button type="button" className="card nudge subtle" onClick={create}>
        <span className="nudge-icon">
          <Repeat />
        </span>
        <span>
          <b>{t().recurringList.invite}</b>
          <small>{t().recurringList.inviteHint}</small>
        </span>
        <ArrowRight className="chev" />
      </button>
    );
  }
  const waiting = new Set(w.due.map((item) => item.recurringId));
  const upcoming = w.recurring
    .filter((item) => item.nextOn && !waiting.has(item.id))
    .slice(0, 6);
  return (
    <section aria-labelledby="upcoming-title">
      <div className="section-head">
        <h2 id="upcoming-title">{t().recurringList.upcoming}</h2>
        <button type="button" className="text-btn" onClick={onSeeAll}>
          {t().recurringList.seeAll}
        </button>
      </div>
      <div className="rail">
        {upcoming.map((item) => (
          <button
            key={item.id}
            type="button"
            className="upcoming-card"
            data-type={item.type.toLowerCase()}
            onClick={() => open({ kind: 'recurring', id: item.id })}
          >
            <span className="upcoming-top">
              <DateTile
                date={item.nextOn}
                effect={recurringEffect(item, w.places)}
              />
              <small>{untilWhen(item.nextOn!)}</small>
            </span>
            <b>{item.name}</b>
            <span className="tx-amount">
              {signOf(item.type)}
              {money(item.transactionAmount)}
            </span>
          </button>
        ))}
        <button type="button" className="upcoming-card add" onClick={create}>
          <Plus />
          {t().common.newRecurring}
        </button>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ In a sheet
   The running recurrings that move money in or out of one account or bucket. A bucket
   side also names its account, so an account's list includes its buckets'. */
export function RecurringsFor({
  w,
  open,
  accountId,
  bucketId,
}: {
  w: Wealth;
  open: Open;
  accountId?: string;
  bucketId?: string;
}) {
  // Only what is still running: finished ones stay in the History.
  const items = w.recurring.filter((item) =>
    !item.nextOn
      ? false
      : bucketId
        ? item.fromBucketId === bucketId || item.toBucketId === bucketId
        : item.fromAccountId === accountId || item.toAccountId === accountId,
  );
  if (!items.length) return null;
  return (
    <section className="block">
      <h3>{t().recurringList.title}</h3>
      <div className="card list flat">
        {items.map((item) => (
          <RecurringRow
            key={item.id}
            w={w}
            item={item}
            pending={
              w.due.filter((entry) => entry.recurringId === item.id).length
            }
            onOpen={() => open({ kind: 'recurring', id: item.id })}
          />
        ))}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ List */
function RecurringRow({
  w,
  item,
  pending,
  onOpen,
}: {
  w: Wealth;
  item: Recurring;
  pending: number;
  onOpen: () => void;
}) {
  const ended = !item.nextOn;
  const details = [
    scheduleShort(scheduleOf(item)),
    item.mode === 'AUTO' ? t().recurringList.automatic : '',
    pending ? t().common.toConfirm(pending) : '',
  ].filter(Boolean);
  return (
    <button
      type="button"
      className={`tx${ended ? ' is-ended' : ''}`}
      data-type={item.type.toLowerCase()}
      onClick={onOpen}
    >
      <DateTile date={item.nextOn} effect={recurringEffect(item, w.places)} />
      <span className="tx-text">
        <b>{item.name}</b>
        <small>{routeOf(item, w.places) || t().common.noRoute}</small>
        <small>{details.join(' · ')}</small>
      </span>
      <span className="tx-amount">
        {signOf(item.type)}
        {money(item.transactionAmount)}
      </span>
    </button>
  );
}

export function RecurringList({ w, open }: { w: Wealth; open: Open }) {
  const active = w.recurring.filter((item) => item.nextOn);
  const ended = w.recurring.filter((item) => !item.nextOn);
  const month = monthlyTotals(w.recurring);
  const pending = (id: string) =>
    w.due.filter((item) => item.recurringId === id).length;
  const create = () => open({ kind: 'movement', repeat: true });

  if (!w.loaded.recurring && !w.recurringError)
    return <SkeletonList rows={4} />;
  if (w.recurringError && !w.recurring.length)
    return (
      <>
        <p className="alert">{w.recurringError}</p>
        <button
          type="button"
          className="btn ghost wide"
          onClick={() => void w.reload()}
        >
          {t().common.retry}
        </button>
      </>
    );
  if (!w.recurring.length)
    return (
      <Empty
        icon={<Repeat />}
        title={t().recurringList.emptyTitle}
        text={t().recurringList.emptyText}
        action={
          <button
            type="button"
            className="btn primary"
            disabled={!w.data.accounts.length}
            onClick={create}
          >
            <Plus /> {t().common.createRecurring}
          </button>
        }
      />
    );

  return (
    <>
      {w.recurringError && <p className="alert">{w.recurringError}</p>}
      {(month.income > 0 || month.expense > 0) && (
        <dl className="totals">
          <div>
            <dt>{t().recurringList.inPerMonth}</dt>
            <dd className="in">+{money(month.income)}</dd>
          </div>
          <div>
            <dt>{t().recurringList.outPerMonth}</dt>
            <dd className="out">−{money(month.expense)}</dd>
          </div>
        </dl>
      )}
      {active.length > 0 && (
        <div className="card list">
          {active.map((item) => (
            <RecurringRow
              key={item.id}
              w={w}
              item={item}
              pending={pending(item.id)}
              onOpen={() => open({ kind: 'recurring', id: item.id })}
            />
          ))}
        </div>
      )}
      {ended.length > 0 && (
        <details className="disclosure" open={!active.length}>
          <summary>{t().recurringList.ended(ended.length)}</summary>
          <div className="card list">
            {ended.map((item) => (
              <RecurringRow
                key={item.id}
                w={w}
                item={item}
                pending={0}
                onOpen={() => open({ kind: 'recurring', id: item.id })}
              />
            ))}
          </div>
        </details>
      )}
      {(month.income > 0 || month.expense > 0) && (
        <p className="footnote">{t().recurringList.perMonthNote}</p>
      )}
    </>
  );
}
