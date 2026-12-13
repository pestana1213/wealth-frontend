import { toEuros, type Cents } from '@/lib/local/money';
import {
  all,
  amount,
  category,
  date,
  name,
  optionalAmount,
  optionalDate,
  optionalUuid,
  optionalVersion,
  pastOrPresent,
  uuid,
} from '@/lib/local/rules/input';
import { post, type Posting } from '@/lib/local/rules/ledger';
import {
  Refusal,
  stale,
  type Leg,
  type Places,
  type RefusalKey,
  type Version,
} from '@/lib/local/rules/model';
import type {
  Category,
  ConfirmBody,
  SkipBody,
  DueOccurrence,
  MovementType,
  Recurring,
  RecurringFrequency,
  RecurringInput,
  RecurringMode,
  RecurringUpdate,
} from '@/lib/types';

/*
 * Recurring movements, ported from wealth-service's Recurring entity and its
 * actions. A schedule repeats weekly on a day of the week (1 = Monday …
 * 7 = Sunday), or monthly or yearly on a day of the month, clamped to the
 * month's last day; yearly takes its month from startsOn. nextOn is the first
 * occurrence not yet handled, and null once the schedule is past endsOn.
 * Confirm and skip take the oldest occurrence that is due, or the one the body
 * names, which must be that same one; confirm posts through the ledger. Dates
 * are yyyy-mm-dd.
 */

export type Schedule = {
  frequency: RecurringFrequency;
  day: number;
  startsOn: string;
  endsOn: string | null;
};

const DAY = 86_400_000;
const time = (date: string) => Date.parse(`${date}T00:00:00Z`);
const addDays = (date: string, days: number) =>
  new Date(time(date) + days * DAY).toISOString().slice(0, 10);
const weekday = (date: string) =>
  ((new Date(time(date)).getUTCDay() + 6) % 7) + 1;
const yearOf = (date: string) => Number(date.slice(0, 4));
const monthOf = (date: string) => Number(date.slice(5, 7));

const LENGTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const leap = (year: number) =>
  year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
const pad = (n: number, width: number) => String(n).padStart(width, '0');

// `day` in the given month (13 is January of the next year), or the month's
// last day when it is shorter.
function dayIn(year: number, month: number, day: number): string {
  if (month > 12) return dayIn(year + 1, month - 12, day);
  const length = month === 2 && leap(year) ? 29 : LENGTHS[month - 1];
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(Math.min(day, length), 2)}`;
}

// The first occurrence on or after `from`, endsOn aside.
const ON_OR_AFTER: Record<
  RecurringFrequency,
  (from: string, schedule: Schedule) => string
> = {
  WEEKLY: (from, { day }) => addDays(from, (day - weekday(from) + 7) % 7),
  MONTHLY: (from, { day }) => {
    const inMonth = dayIn(yearOf(from), monthOf(from), day);
    return inMonth < from
      ? dayIn(yearOf(from), monthOf(from) + 1, day)
      : inMonth;
  },
  YEARLY: (from, { day, startsOn }) => {
    const inYear = dayIn(yearOf(from), monthOf(startsOn), day);
    return inYear < from
      ? dayIn(yearOf(from) + 1, monthOf(startsOn), day)
      : inYear;
  },
};

// The first occurrence on or after `date`, or null when it falls after endsOn.
export function occurrenceOnOrAfter(
  schedule: Schedule,
  date: string,
): string | null {
  const from = date < schedule.startsOn ? schedule.startsOn : date;
  const occurrence = ON_OR_AFTER[schedule.frequency](from, schedule);
  return schedule.endsOn !== null && occurrence > schedule.endsOn
    ? null
    : occurrence;
}

const occurrenceAfter = (schedule: Schedule, on: string) =>
  occurrenceOnOrAfter(schedule, addDays(on, 1));

// True for occurrences already handled too, as the service's isOccurrence.
const isOccurrence = (schedule: Schedule, date: string) =>
  occurrenceOnOrAfter(schedule, date) === date;

// The occurrences from nextOn through `until`, oldest first.
export function occurrencesThrough(
  recurring: Schedule & { nextOn: string | null },
  until: string,
): string[] {
  const found: string[] = [];
  for (
    let on = recurring.nextOn;
    on !== null && on <= until;
    on = occurrenceAfter(recurring, on)
  )
    found.push(on);
  return found;
}

export type RecurringRow = Schedule & {
  id: string;
  name: string;
  from: Leg | null;
  to: Leg | null;
  amount: Cents;
  category: Category;
  mode: RecurringMode;
  nextOn: string | null;
  version: Version;
  // Server mode: why the server's AUTO job could not record the occurrence
  // at nextOn. Null or absent otherwise.
  pendingReason?: string | null;
};

// Which occurrence of which recurring a movement records.
export type Occurrence = { recurringId: string; on: string };

// One occurrence recorded: its posting, linked to it, and the recurring
// moved past it.
export type Recorded = {
  posting: Posting;
  occurrence: Occurrence;
  recurring: RecurringRow;
};

const oneOf =
  <T extends string>(known: readonly T[], key: RefusalKey) =>
  (value: unknown): T | Refusal =>
    known.find((item) => item === value) ?? new Refusal(400, key);
const parseFrequency = oneOf<RecurringFrequency>(
  ['WEEKLY', 'MONTHLY', 'YEARLY'],
  'frequency',
);
const parseMode = oneOf<RecurringMode>(['CONFIRM', 'AUTO'], 'mode');
// @Min(1) @Max(31). A weekly day is held to 7 once the frequency is known.
const parseDay = (value: unknown): number | Refusal =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= 1 &&
  value <= 31
    ? value
    : new Refusal(400, 'day');

// The service checks a new recurring's name but keeps it as written; only an
// edit trims it.
function asWritten(value: unknown): string | Refusal {
  const checked = name(value);
  return checked instanceof Refusal ? checked : (value as string);
}

// A JSON Merge Patch field: undefined when the body leaves it out, null when
// the body removes it.
const patch = <T>(
  value: unknown,
  parse: (value: unknown) => T | Refusal,
): T | null | undefined | Refusal =>
  value === undefined ? undefined : value === null ? null : parse(value);

function schedule({
  frequency,
  day,
  startsOn,
  endsOn,
}: Schedule): Schedule | Refusal {
  if (frequency === 'WEEKLY' && day > 7) return new Refusal(400, 'weekday');
  if (endsOn !== null && endsOn < startsOn)
    return new Refusal(400, 'endsBeforeStart');
  return { frequency, day, startsOn, endsOn };
}

// A side as the service's RecurringLegResolver finds it: an account, or an
// active bucket in the account it is in now.
function leg(
  accountId: string | null,
  bucketId: string | null,
  places: Places,
): Leg | null | Refusal {
  if (accountId !== null && bucketId !== null)
    return new Refusal(400, 'accountOrBucket');
  if (bucketId !== null) {
    const bucket = places.buckets.get(bucketId);
    return bucket && !bucket.archived
      ? { accountId: bucket.accountId, bucketId }
      : new Refusal(400, 'bucketNotFound');
  }
  if (accountId === null) return null;
  return places.accounts.has(accountId)
    ? { accountId, bucketId: null }
    : new Refusal(400, 'accountNotFound');
}

// Both sides, refused up front where the ledger would refuse them.
function sides(
  from: Leg | null | Refusal,
  to: Leg | null | Refusal,
): { from: Leg | null; to: Leg | null } | Refusal {
  if (from instanceof Refusal) return from;
  if (to instanceof Refusal) return to;
  if (!from && !to) return new Refusal(400, 'noSides');
  if (
    from &&
    to &&
    from.accountId === to.accountId &&
    from.bucketId === to.bucketId
  )
    return new Refusal(400, 'sameSides');
  return { from, to };
}

// A new recurring's fields, as the request's validation and the service's
// first checks take them.
export function recurringInput(body: RecurringInput) {
  const input = all({
    name: asWritten(body.name),
    fromAccountId: optionalUuid(body.fromAccountId),
    fromBucketId: optionalUuid(body.fromBucketId),
    toAccountId: optionalUuid(body.toAccountId),
    toBucketId: optionalUuid(body.toBucketId),
    amount: amount(body.transactionAmount, 'positive'),
    category: category(body.category),
    frequency: parseFrequency(body.frequency),
    day: parseDay(body.day),
    startsOn: date(body.startsOn),
    endsOn: optionalDate(body.endsOn),
    mode: parseMode(body.mode),
  });
  if (input instanceof Refusal) return input;
  const repeats = schedule(input);
  return repeats instanceof Refusal ? repeats : { ...input, ...repeats };
}

// POST /v1/recurring
export function createRecurring(
  body: RecurringInput,
  places: Places,
  id: string,
  version: Version,
): RecurringRow | Refusal {
  const input = recurringInput(body);
  if (input instanceof Refusal) return input;
  const ends = sides(
    leg(input.fromAccountId, input.fromBucketId, places),
    leg(input.toAccountId, input.toBucketId, places),
  );
  if (ends instanceof Refusal) return ends;
  const repeats = schedule(input);
  if (repeats instanceof Refusal) return repeats;
  return {
    id,
    name: input.name,
    ...ends,
    amount: input.amount,
    category: input.category,
    ...repeats,
    mode: input.mode,
    nextOn: occurrenceOnOrAfter(repeats, repeats.startsOn),
    version,
  };
}

// One side of an edit, as UpdateRecurringAction reads it: kept when neither
// key is sent, found again when one names something, removed when both are
// sent as null. Removing only the bucket keeps its account.
function side(
  current: Leg | null,
  accountId: string | null | undefined,
  bucketId: string | null | undefined,
  places: Places,
): Leg | null | Refusal {
  if (accountId === undefined && bucketId === undefined) return current;
  if (accountId != null || bucketId != null)
    return leg(accountId ?? null, bucketId ?? null, places);
  if (accountId === undefined && current)
    return { accountId: current.accountId, bucketId: null };
  return null;
}

// PATCH /v1/recurring/{id}: an omitted field stays, and sides or endsOn sent
// as null are removed. A schedule change recomputes nextOn from asOf (today
// when absent) or nextOn, whichever is later, so occurrences pending before
// asOf are dropped.
export function updateRecurring(
  recurringId: unknown,
  body: RecurringUpdate,
  recurring: RecurringRow | undefined,
  places: Places,
  today: string,
): RecurringRow | Refusal {
  const input = all({
    id: uuid(recurringId),
    name: patch(body.name, name),
    fromAccountId: patch(body.fromAccountId, uuid),
    fromBucketId: patch(body.fromBucketId, uuid),
    toAccountId: patch(body.toAccountId, uuid),
    toBucketId: patch(body.toBucketId, uuid),
    amount: patch(body.transactionAmount, (value) => amount(value, 'positive')),
    category: patch(body.category, category),
    frequency: patch(body.frequency, parseFrequency),
    day: patch(body.day, parseDay),
    startsOn: patch(body.startsOn, date),
    endsOn: patch(body.endsOn, date),
    mode: patch(body.mode, parseMode),
    asOf: body.asOf == null ? today : pastOrPresent(body.asOf, today),
    version: optionalVersion(body.version),
  });
  if (input instanceof Refusal) return input;
  if (!recurring) return new Refusal(404, 'recurringNotFound');
  if (stale(input.version, recurring.version)) return new Refusal(409, 'stale');
  const ends = sides(
    side(recurring.from, input.fromAccountId, input.fromBucketId, places),
    side(recurring.to, input.toAccountId, input.toBucketId, places),
  );
  if (ends instanceof Refusal) return ends;
  const updated: RecurringRow = {
    ...recurring,
    ...ends,
    name: input.name ?? recurring.name,
    amount: input.amount ?? recurring.amount,
    category: input.category ?? recurring.category,
    mode: input.mode ?? recurring.mode,
  };
  if (
    input.frequency == null &&
    input.day == null &&
    input.startsOn == null &&
    input.endsOn === undefined
  )
    return updated;
  const repeats = schedule({
    frequency: input.frequency ?? recurring.frequency,
    day: input.day ?? recurring.day,
    startsOn: input.startsOn ?? recurring.startsOn,
    endsOn: input.endsOn === undefined ? recurring.endsOn : input.endsOn,
  });
  if (repeats instanceof Refusal) return repeats;
  const from =
    recurring.nextOn === null || input.asOf > recurring.nextOn
      ? input.asOf
      : recurring.nextOn;
  return { ...updated, ...repeats, nextOn: occurrenceOnOrAfter(repeats, from) };
}

// DELETE /v1/recurring/{id}: the recurring to remove. What it recorded stays
// in the history.
export function deleteRecurring(
  recurringId: unknown,
  recurring: RecurringRow | undefined,
): RecurringRow | Refusal {
  const id = uuid(recurringId);
  if (id instanceof Refusal) return id;
  return recurring ?? new Refusal(404, 'recurringNotFound');
}

const movedPast = (recurring: RecurringRow, on: string): RecurringRow => ({
  ...recurring,
  nextOn: occurrenceAfter(recurring, on),
});

// The occurrence confirm and skip take when the body names none: the oldest
// that is due, and only of a recurring the person confirms (the service's
// DueOccurrence.of).
export function oldestDue(
  recurring: RecurringRow,
  today: string,
): string | Refusal {
  if (recurring.mode !== 'CONFIRM') return new Refusal(409, 'recurringAuto');
  if (recurring.nextOn === null) return new Refusal(409, 'recurringFinished');
  if (recurring.nextOn > today) return new Refusal(409, 'recurringNotDue');
  return recurring.nextOn;
}

// The occurrence the body names, which must be the oldest pending, since
// occurrences go in order (DueOccurrence.named). One already handled is the
// caller's to answer first.
function named(
  recurring: RecurringRow,
  on: string,
  today: string,
): string | Refusal {
  if (recurring.mode !== 'CONFIRM') return new Refusal(409, 'recurringAuto');
  if (!isOccurrence(recurring, on)) return new Refusal(400, 'notAnOccurrence');
  if (on > today) return new Refusal(400, 'occurrenceNotDue');
  if (recurring.nextOn === null || on < recurring.nextOn)
    return new Refusal(409, 'occurrenceHandled');
  if (on > recurring.nextOn) return new Refusal(409, 'occurrenceOutOfOrder');
  return on;
}

// How the occurrence a body names was handled already, if it was.
export type Handled = 'recorded' | 'skipped' | null;

// The occurrence to take, or null for a repeat of what was done to it.
function chosen(
  recurring: RecurringRow | undefined,
  on: string | null,
  handled: Handled,
  repeat: Handled,
  today: string,
): { recurring: RecurringRow; on: string } | null | Refusal {
  if (!recurring) return new Refusal(404, 'recurringNotFound');
  if (on === null) {
    const due = oldestDue(recurring, today);
    return due instanceof Refusal ? due : { recurring, on: due };
  }
  if (handled === repeat) return null;
  if (handled === 'skipped') return new Refusal(409, 'occurrenceSkipped');
  if (handled === 'recorded') return new Refusal(409, 'occurrenceRecorded');
  const due = named(recurring, on, today);
  return due instanceof Refusal ? due : { recurring, on: due };
}

// Posts the occurrence on `on` through the ledger, described by the
// recurring's name and linked to the occurrence.
function record(
  recurring: RecurringRow,
  on: string,
  cents: Cents,
  occurredAt: string,
  places: Places,
  id: string,
): Recorded | Refusal {
  const posting = post(
    {
      from: recurring.from,
      to: recurring.to,
      amount: cents,
      category: recurring.category,
      occurredAt,
      description: recurring.name,
      reversalOf: null,
    },
    places,
    id,
  );
  if (posting instanceof Refusal) return posting;
  return {
    posting,
    occurrence: { recurringId: recurring.id, on },
    recurring: movedPast(recurring, on),
  };
}

const occurrenceOn = (value: unknown, today: string) =>
  value == null ? null : pastOrPresent(value, today);

// POST /v1/recurring/{id}/confirm: the recurring's amount, dated on the day
// it was due, unless the body says otherwise. `handled` is what was done to
// the occurrence the body names. Confirming one confirmed before changes
// nothing: null.
export function confirm(
  recurringId: unknown,
  body: ConfirmBody,
  recurring: RecurringRow | undefined,
  handled: Handled,
  places: Places,
  today: string,
  id: string,
): Recorded | null | Refusal {
  const input = all({
    id: uuid(recurringId),
    amount: optionalAmount(body.transactionAmount, 'positive'),
    occurredAt: patch(body.occurredAt, (value) => pastOrPresent(value, today)),
    occurrenceOn: occurrenceOn(body.occurrenceOn, today),
  });
  if (input instanceof Refusal) return input;
  const due = chosen(recurring, input.occurrenceOn, handled, 'recorded', today);
  if (due === null || due instanceof Refusal) return due;
  return record(
    due.recurring,
    due.on,
    input.amount ?? due.recurring.amount,
    input.occurredAt ?? due.on,
    places,
    id,
  );
}

// POST /v1/recurring/{id}/skip: the occurrence to mark skipped, so it is
// never due again, and the recurring moved past it. Skipping one skipped
// before changes nothing: null.
export function skip(
  recurringId: unknown,
  body: SkipBody,
  recurring: RecurringRow | undefined,
  handled: Handled,
  today: string,
): { occurrence: Occurrence; recurring: RecurringRow } | null | Refusal {
  const input = all({
    id: uuid(recurringId),
    occurrenceOn: occurrenceOn(body.occurrenceOn, today),
  });
  if (input instanceof Refusal) return input;
  const due = chosen(recurring, input.occurrenceOn, handled, 'skipped', today);
  if (due === null || due instanceof Refusal) return due;
  return {
    occurrence: { recurringId: due.recurring.id, on: due.on },
    recurring: movedPast(due.recurring, due.on),
  };
}

const typeOf = ({ from, to }: RecurringRow): MovementType =>
  !from ? 'INCOME' : !to ? 'EXPENSE' : 'TRANSFER';

// What a recurring and each of its due occurrences show of the movement.
const movement = (recurring: RecurringRow) => ({
  fromAccountId: recurring.from?.accountId ?? null,
  fromBucketId: recurring.from?.bucketId ?? null,
  toAccountId: recurring.to?.accountId ?? null,
  toBucketId: recurring.to?.bucketId ?? null,
  transactionAmount: toEuros(recurring.amount),
  type: typeOf(recurring),
  category: recurring.category,
});

const codeUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
// PostgreSQL's en_US.utf8 collation, as the dashboard sorts names.
const collator = new Intl.Collator('en-US');

// GET /v1/recurring: soonest next occurrence first and finished ones last,
// then by name and id, as the service's ORDER BY next_on NULLS LAST, name, id.
export function listRecurring(rows: RecurringRow[]): Recurring[] {
  const soonest = (a: string | null, b: string | null) =>
    a === b ? 0 : a === null ? 1 : b === null ? -1 : codeUnits(a, b);
  return [...rows]
    .sort(
      (a, b) =>
        soonest(a.nextOn, b.nextOn) ||
        collator.compare(a.name, b.name) ||
        codeUnits(a.id, b.id),
    )
    .map((recurring) => ({
      id: recurring.id,
      name: recurring.name,
      ...movement(recurring),
      frequency: recurring.frequency,
      day: recurring.day,
      startsOn: recurring.startsOn,
      endsOn: recurring.endsOn,
      mode: recurring.mode,
      nextOn: recurring.nextOn,
    }));
}

// Every occurrence due through today, oldest first, then by name and id in
// Java's String and UUID order, as the service sorts what is due.
const dueThrough = (rows: RecurringRow[], today: string) =>
  rows
    .flatMap((recurring) =>
      occurrencesThrough(recurring, today).map((on) => ({ recurring, on })),
    )
    .sort(
      (a, b) =>
        codeUnits(a.on, b.on) ||
        codeUnits(a.recurring.name, b.recurring.name) ||
        codeUnits(a.recurring.id, b.recurring.id),
    );

// GET /v1/recurring/due: each CONFIRM occurrence due through today and not
// yet confirmed or skipped, and each AUTO one the server's job could not
// record, with its reason. One late by three periods is there three times.
export const dueOccurrences = (
  rows: RecurringRow[],
  today: string,
): DueOccurrence[] =>
  dueThrough(
    rows.filter(
      (recurring) => recurring.mode === 'CONFIRM' || recurring.pendingReason,
    ),
    today,
  ).map(({ recurring, on }) => ({
    recurringId: recurring.id,
    name: recurring.name,
    dueOn: on,
    ...movement(recurring),
    reason:
      recurring.mode === 'AUTO' ? (recurring.pendingReason ?? null) : null,
  }));

// An AUTO recurring the ledger refused to record: its oldest occurrence
// still waiting, and why. Nobody can confirm it by hand, so the person needs
// to hear of it.
export type Stuck = {
  recurringId: string;
  name: string;
  dueOn: string;
  reason: RefusalKey;
};

// The AUTO occurrences due through today, recorded in date order as a daily
// job would have, each against the balances the ones before it left. The
// service's job records nothing yet, so this part is the device's own: an
// occurrence the ledger refuses (a bucket too low, archived or moved) is
// neither recorded nor skipped. It and the later ones of its recurring stay
// pending for the next catch-up, while other recurrings go on; `stuck` names
// each such recurring once. Each recorded occurrence moves its recurring past
// it, so a second run finds nothing new.
export function catchUp(
  rows: RecurringRow[],
  places: Places,
  today: string,
  newId: () => string,
): { recorded: Recorded[]; stuck: Stuck[] } {
  const accounts = new Map(places.accounts);
  const buckets = new Map(places.buckets);
  const stuck = new Map<string, Stuck>();
  const recorded: Recorded[] = [];
  const auto = rows.filter((recurring) => recurring.mode === 'AUTO');
  for (const { recurring, on } of dueThrough(auto, today)) {
    if (stuck.has(recurring.id)) continue;
    const done = record(
      recurring,
      on,
      recurring.amount,
      on,
      { accounts, buckets },
      newId(),
    );
    if (done instanceof Refusal) {
      stuck.set(recurring.id, {
        recurringId: recurring.id,
        name: recurring.name,
        dueOn: on,
        // The ledger's refusals are all in the catalog.
        reason: done.key as RefusalKey,
      });
      continue;
    }
    for (const account of done.posting.accounts)
      accounts.set(account.id, account);
    for (const bucket of done.posting.buckets) buckets.set(bucket.id, bucket);
    recorded.push(done);
  }
  return { recorded, stuck: [...stuck.values()] };
}
