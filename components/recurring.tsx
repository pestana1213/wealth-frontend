'use client';
import { useState } from 'react';
import { AlertTriangle, ArrowRight, Plus, Repeat } from 'lucide-react';
import { Empty, Field, Segmented, SkeletonList } from '@/components/kit';
import type { Open } from '@/components/flows';
import { money, today } from '@/lib/format';
import { t } from '@/lib/i18n';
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
      <small>{parts ? parts.month : 'fim'}</small>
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
        <legend className="field-label">Repete</legend>
        <Segmented
          label="Frequência"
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
        label="Começa"
        hint={
          !existing && startsOn && startsOn < today()
            ? 'Começa no passado: as ocorrências desde essa data ficam por confirmar.'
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
          {weekly ? 'Ao dia da semana' : 'Ao dia'}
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
                weekly ? t().recurring.weekdays[index].long : `Dia ${index + 1}`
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
          <small className="field-hint">
            Nos meses mais curtos, calha no último dia.
          </small>
        )}
        {frequency === 'YEARLY' && (
          <small className="field-hint">O mês é o da data de início.</small>
        )}
      </fieldset>

      <fieldset className="field">
        <legend className="field-label">Termina</legend>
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
            Nunca
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={ending}
            onClick={() => setEnding(true)}
          >
            Numa data
          </button>
        </div>
        {ending && (
          <input
            type="date"
            className="input"
            aria-label="Data do fim"
            required
            min={startsOn}
            value={endsOn}
            onChange={(event) => set({ endsOn: event.target.value })}
          />
        )}
      </fieldset>

      <fieldset className="field">
        <legend className="field-label">Como se regista</legend>
        <Segmented<RecurringMode>
          label="Modo"
          options={[
            { value: 'CONFIRM', label: 'Confirmo eu' },
            { value: 'AUTO', label: 'Automático' },
          ]}
          value={mode}
          onChange={(next) => set({ mode: next })}
        />
        {mode === 'CONFIRM' ? (
          <small className="field-hint">
            Quando chegar o dia, aparece no Início para confirmares ou saltares.
          </small>
        ) : (
          <p className="field-hint warn">
            <AlertTriangle aria-hidden="true" />
            O registo automático ainda não está ativo no servidor: até lá, um
            recorrente automático não regista nada sozinho.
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
        <h2 id="due-title">A confirmar</h2>
        <span
          className="due-count"
          aria-label={`${w.due.length} por confirmar`}
        >
          {w.due.length}
        </span>
      </header>
      <ul>
        {groups.map(({ first, count }) => {
          const id = first.recurringId;
          const effect = recurringEffect(first, w.places);
          const route = routeOf(first, w.places);
          return (
            <li key={id} className="due-item">
              <button
                type="button"
                className="tx"
                data-type={first.type.toLowerCase()}
                onClick={() => open({ kind: 'due', id })}
              >
                <DateTile date={first.dueOn} effect={effect} />
                <span className="tx-text">
                  <b>{first.name}</b>
                  {route && <small>{route}</small>}
                  <small className="due-when">
                    {capitalize(dueWhen(first.dueOn))}
                    {count > 1 && ` · +${count - 1} em atraso`}
                  </small>
                </span>
                <span className="tx-amount">
                  {signOf(first.type)}
                  {money(first.transactionAmount)}
                </span>
              </button>
              <div className="due-actions">
                <button
                  type="button"
                  className="btn ghost compact"
                  disabled={w.busy}
                  onClick={() => void act(id, 'skip')}
                >
                  {working === `skip:${id}` ? 'A saltar…' : 'Saltar'}
                </button>
                <button
                  type="button"
                  className="btn primary compact"
                  disabled={w.busy}
                  onClick={() => void act(id, 'confirm')}
                >
                  {working === `confirm:${id}` ? 'A confirmar…' : 'Confirmar'}
                </button>
              </div>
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
          <b>Tens pagamentos fixos?</b>
          <small>
            Renda, salário, subscrições: regista-os uma vez e confirma com um
            toque quando chegar o dia.
          </small>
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
        <h2 id="upcoming-title">Próximos recorrentes</h2>
        <button type="button" className="text-btn" onClick={onSeeAll}>
          Ver todos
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
          Novo recorrente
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
      <h3>Recorrentes</h3>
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
    item.mode === 'AUTO' ? 'automático' : '',
    pending ? `${pending} por confirmar` : '',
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
        <small>{routeOf(item, w.places) || 'Sem origem ou destino'}</small>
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
          Tentar outra vez
        </button>
      </>
    );
  if (!w.recurring.length)
    return (
      <Empty
        icon={<Repeat />}
        title="Ainda sem recorrentes"
        text="Renda, salário, subscrições: regista uma vez e, quando chegar o dia, o wealth pede-te para confirmar."
        action={
          <button
            type="button"
            className="btn primary"
            disabled={!w.data.accounts.length}
            onClick={create}
          >
            <Plus /> Criar recorrente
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
            <dt>Entra por mês</dt>
            <dd className="in">+{money(month.income)}</dd>
          </div>
          <div>
            <dt>Sai por mês</dt>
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
          <summary>Terminados ({ended.length})</summary>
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
        <p className="footnote">
          Por mês: os semanais contam 52 vezes por ano e os anuais a dividir por
          12. As transferências não entram nas contas.
        </p>
      )}
    </>
  );
}
