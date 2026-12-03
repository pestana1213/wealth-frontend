import type { ApiError } from '@/lib/api';
import { dateOf } from '@/lib/format';
import { parseDay } from '@/lib/history';
import {
  accountSide,
  blankDraft,
  bucketSide,
  effectOf,
  OUTSIDE,
  parseSide,
  type Effect,
  type Places,
} from '@/lib/movement';
import type {
  DueOccurrence,
  Recurring,
  RecurringFrequency,
  RecurringInput,
  RecurringMode,
  RecurringUpdate,
} from '@/lib/types';

/*
 * Recurring movements: a model movement on a schedule. The sides are written
 * as the movement form writes them (lib/movement), so the same pickers work.
 */

// The ends of a recurring or of one of its occurrences, as the API sends them.
type Ends = Pick<
  Recurring,
  'fromAccountId' | 'fromBucketId' | 'toAccountId' | 'toBucketId'
>;

// A side with a bucket also carries the bucket's account: the bucket wins.
export const sideKey = (accountId: string | null, bucketId: string | null) =>
  bucketId
    ? bucketSide(bucketId)
    : accountId
      ? accountSide(accountId)
      : OUTSIDE;
export const fromKey = (item: Ends) =>
  sideKey(item.fromAccountId, item.fromBucketId);
export const toKey = (item: Ends) => sideKey(item.toAccountId, item.toBucketId);

// The two keys of one side of a request: an account or a bucket, never both.
export function sideBody(end: 'from' | 'to', key: string) {
  const side = parseSide(key);
  return {
    [`${end}AccountId`]: side?.kind === 'account' ? side.id : null,
    [`${end}BucketId`]: side?.kind === 'bucket' ? side.id : null,
  } as Partial<RecurringInput>;
}

// How the movement reads (an allocation is a transfer to the API).
export function recurringEffect(item: Ends & { type: string }, places: Places) {
  return (
    effectOf(
      { ...blankDraft(''), from: fromKey(item), to: toKey(item) },
      places,
    ) ?? (item.type as Effect)
  );
}

// "Banco → Casa", leaving out the outside, as the history does.
export function routeOf(item: Ends, places: Places) {
  const name = (key: string) => {
    const side = parseSide(key);
    if (!side || side.kind === 'outside') return '';
    if (side.kind === 'account')
      return (
        places.accounts.find((entry) => entry.id === side.id)?.name ?? 'Conta'
      );
    return (
      places.buckets.find((entry) => entry.id === side.id)?.name ??
      'Finalidade arquivada'
    );
  };
  return [name(fromKey(item)), name(toKey(item))].filter(Boolean).join(' → ');
}

/* ------------------------------------------------------------------ schedule */
export type Schedule = {
  frequency: RecurringFrequency;
  day: number;
  startsOn: string;
  endsOn: string; // '' never ends
  mode: RecurringMode;
};

export const FREQUENCIES: { value: RecurringFrequency; label: string }[] = [
  { value: 'WEEKLY', label: 'Semanal' },
  { value: 'MONTHLY', label: 'Mensal' },
  { value: 'YEARLY', label: 'Anual' },
];

// 1 = Monday … 7 = Sunday, as the API counts them.
export const WEEKDAYS = [
  { short: 'Seg', long: 'segunda' },
  { short: 'Ter', long: 'terça' },
  { short: 'Qua', long: 'quarta' },
  { short: 'Qui', long: 'quinta' },
  { short: 'Sex', long: 'sexta' },
  { short: 'Sáb', long: 'sábado' },
  { short: 'Dom', long: 'domingo' },
];
// getDay counts from Sunday = 0.
const weekdayOf = (iso: string) =>
  (((parseDay(iso)?.getDay() ?? 1) + 6) % 7) + 1;
const dayOfMonth = (iso: string) => parseDay(iso)?.getDate() ?? 1;
const monthName = (iso: string) =>
  dateOf(iso).toLocaleDateString('pt-PT', { month: 'long' });

// The day a schedule falls on when the person has not chosen one: the start's.
export const defaultDay = (frequency: RecurringFrequency, startsOn: string) =>
  frequency === 'WEEKLY' ? weekdayOf(startsOn) : dayOfMonth(startsOn);

export const blankSchedule = (startsOn: string): Schedule => ({
  frequency: 'MONTHLY',
  day: defaultDay('MONTHLY', startsOn),
  startsOn,
  endsOn: '',
  mode: 'CONFIRM',
});

export const scheduleOf = (item: Recurring): Schedule => ({
  frequency: item.frequency,
  day: item.day,
  startsOn: item.startsOn,
  endsOn: item.endsOn ?? '',
  mode: item.mode,
});

const onWeekday = (day: number) => {
  const name = WEEKDAYS[day - 1]?.long ?? '…';
  return day >= 6 ? `ao ${name}` : `à ${name}`;
};

// "Todos os meses, ao dia 5", for sentences.
export function scheduleText({ frequency, day, startsOn }: Schedule) {
  if (frequency === 'WEEKLY') return `Todas as semanas, ${onWeekday(day)}`;
  if (frequency === 'MONTHLY')
    return day === 31
      ? 'No último dia de cada mês'
      : `Todos os meses, ao dia ${day}`;
  return `Todos os anos, a ${day} de ${monthName(startsOn)}`;
}

// "Mensal, dia 5", for rows.
export function scheduleShort({ frequency, day, startsOn }: Schedule) {
  if (frequency === 'WEEKLY') return `Semanal, ${onWeekday(day)}`;
  if (frequency === 'MONTHLY')
    return day === 31 ? 'Mensal, último dia' : `Mensal, dia ${day}`;
  return `Anual, ${day} de ${monthName(startsOn)}`;
}

// What a recurring weighs in a month, to add up different frequencies.
export function perMonth(item: Recurring) {
  const amount = Number(item.transactionAmount) || 0;
  if (item.frequency === 'WEEKLY') return (amount * 52) / 12;
  if (item.frequency === 'YEARLY') return amount / 12;
  return amount;
}

// Money in and out a month, from the recurrings still running. Transfers
// move money that already exists, so they count on neither side.
export function monthlyTotals(items: Recurring[]) {
  let income = 0;
  let expense = 0;
  for (const item of items) {
    if (!item.nextOn) continue;
    if (item.type === 'INCOME') income += perMonth(item);
    if (item.type === 'EXPENSE') expense += perMonth(item);
  }
  return { income, expense };
}

/* ------------------------------------------------------------------ due */
export type DueGroup = { first: DueOccurrence; count: number };

// One entry per recurring, in the order the server gives (oldest first): only
// the oldest occurrence can be confirmed or skipped.
export function dueGroups(due: DueOccurrence[]): DueGroup[] {
  const groups = new Map<string, DueGroup>();
  for (const item of due) {
    const group = groups.get(item.recurringId);
    if (group) group.count += 1;
    else groups.set(item.recurringId, { first: item, count: 1 });
  }
  return [...groups.values()];
}

// "hoje", "ontem", "há 8 dias".
export function dueWhen(iso: string) {
  const date = parseDay(iso);
  if (!date) return iso;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const days = Math.round((now.getTime() - date.getTime()) / 86400000);
  if (days <= 0) return 'hoje';
  if (days === 1) return 'ontem';
  return `há ${days} dias`;
}

// "hoje", "amanhã", "em 5 dias", then the date itself.
export function untilWhen(iso: string) {
  const date = parseDay(iso);
  if (!date) return iso;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const days = Math.round((date.getTime() - now.getTime()) / 86400000);
  if (days <= 0) return 'hoje';
  if (days === 1) return 'amanhã';
  if (days < 14) return `em ${days} dias`;
  return `a ${shortDay(iso)}`;
}

// "1 out", with the year only when it is not this one.
export function shortDay(iso: string) {
  const date = dateOf(iso);
  // Built by hand: some engines write pt-PT day and month as "1/10".
  const { day, month } = tileParts(iso);
  const text = `${day} ${month}`;
  return date.getFullYear() === new Date().getFullYear()
    ? text
    : `${text} ${date.getFullYear()}`;
}

// The day and short month of a date, for the calendar tile.
export function tileParts(iso: string) {
  const date = dateOf(iso);
  return {
    day: date.getDate(),
    month: date
      .toLocaleDateString('pt-PT', { month: 'short' })
      .replace('.', ''),
  };
}

/* ------------------------------------------------------------------ requests */
export function recurringBody(
  name: string,
  from: string,
  to: string,
  amount: string,
  category: string,
  schedule: Schedule,
): RecurringInput {
  return {
    name,
    ...sideBody('from', from),
    ...sideBody('to', to),
    transactionAmount: amount,
    category,
    frequency: schedule.frequency,
    day: schedule.day,
    startsOn: schedule.startsOn,
    endsOn: schedule.endsOn || null,
    mode: schedule.mode,
  } as RecurringInput;
}

// Only what changed, as a merge patch. Says whether the schedule moved, since
// that restarts it from today and drops the occurrences still waiting.
export function recurringPatch(
  item: Recurring,
  edit: {
    name: string;
    from: string;
    to: string;
    amount: string;
    category: string;
    schedule: Schedule;
  },
) {
  const body: RecurringUpdate = {};
  if (edit.name !== item.name) body.name = edit.name;
  if (edit.amount && Number(edit.amount) !== Number(item.transactionAmount))
    body.transactionAmount = edit.amount;
  if (edit.category !== item.category) body.category = edit.category;
  if (edit.from !== fromKey(item))
    Object.assign(body, sideBody('from', edit.from));
  if (edit.to !== toKey(item)) Object.assign(body, sideBody('to', edit.to));
  const { schedule } = edit;
  if (schedule.frequency !== item.frequency)
    body.frequency = schedule.frequency;
  if (schedule.day !== item.day) body.day = schedule.day;
  if (schedule.startsOn !== item.startsOn) body.startsOn = schedule.startsOn;
  if (schedule.endsOn !== (item.endsOn ?? ''))
    body.endsOn = schedule.endsOn || null;
  if (schedule.mode !== item.mode) body.mode = schedule.mode;
  const rescheduled = ['frequency', 'day', 'startsOn', 'endsOn'].some(
    (key) => key in body,
  );
  return { body, rescheduled };
}

// wealth-service answers in English; this says it as the app does. Unknown
// details fall through to the server's own words.
export function explainRecurring(error: ApiError): string | undefined {
  const detail = error.problem.detail ?? '';
  const next = /next occurrence, on (\d{4}-\d{2}-\d{2}), is not due/i.exec(
    detail,
  );
  if (next) return `A próxima ocorrência é só a ${shortDay(next[1])}.`;
  if (/already handled/i.test(detail))
    return 'Esta ocorrência já tinha sido tratada noutro dispositivo. A lista foi atualizada.';
  if (/changed while it was being/i.test(detail))
    return 'Este recorrente foi alterado noutro dispositivo entretanto. Os dados foram atualizados: revê e tenta outra vez.';
  if (/busy; retry/i.test(detail))
    return 'A conta ou a finalidade estava ocupada com outro movimento. Tenta outra vez.';
  const known: Record<string, string> = {
    'Give an account or a bucket, not both':
      'Em cada lado escolhe uma conta ou uma finalidade, não as duas.',
    'A recurring needs an origin or a destination':
      'Escolhe pelo menos uma conta ou finalidade, de onde sai ou para onde vai.',
    'Origin and destination are the same': 'A origem e o destino são iguais.',
    'day must be between 1 and 7 for WEEKLY':
      'Num recorrente semanal, o dia é de segunda a domingo.',
    'endsOn must not be before startsOn': 'O fim não pode ser antes do início.',
    'Account not found': 'Essa conta já não existe. Atualiza e escolhe outra.',
    'Bucket not found':
      'Essa finalidade já não existe ou foi arquivada. Atualiza e escolhe outra.',
    'Recurring not found': 'Este recorrente já não existe.',
    'This recurring is recorded automatically':
      'Este recorrente é automático: não se confirma nem se salta.',
    'This recurring has finished': 'Este recorrente já terminou.',
  };
  if (known[detail]) return known[detail];
  if (error.message.startsWith('Request validation failed'))
    return error.message.replace(
      /^Request validation failed/,
      'Verifica os dados',
    );
  return undefined;
}
