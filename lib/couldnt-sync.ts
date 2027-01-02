import { day, money } from '@/lib/format';
import { t } from '@/lib/i18n';
import {
  accountSide,
  bucketSide,
  OUTSIDE,
  outline,
  type Draft,
  type Movement,
  type Places,
} from '@/lib/movement';
import { dependsOn, type Entry, type Refused } from '@/lib/store/outbox';
import {
  categoryLabel,
  type AccountType,
  type Asset,
  type AssetClass,
  type CompletedGoal,
  type Completion,
  type ConfirmBody,
  type Goal,
  type Recurring,
  type Transaction,
  type TransactionUpdate,
  type Valuation,
} from '@/lib/types';

/*
 * The "Couldn't sync" list in words: what each refused change was, built from
 * its call and args with the names the copy has now, and why the server
 * refused it.
 */

// What the copy knows by id. A record a refused change was to create is not
// there, so its own args name it.
// Spent goals are apart from the open ones, which come with their bucket.
export type Names = Places & {
  goals: Goal[];
  completed: CompletedGoal[];
  recurring: Recurring[];
  // The part of the history that is loaded.
  transactions: Transaction[];
  assets: Asset[];
  // By account.
  valuations: Record<string, Valuation[]>;
};

type Body = Record<string, unknown>;
const bodyOf = (value: unknown): Body =>
  value !== null && typeof value === 'object' ? (value as Body) : {};
const text = (value: unknown) => (typeof value === 'string' ? value : '');

const accountName = (names: Names, id: unknown) =>
  names.accounts.find((item) => item.id === id)?.name;
const bucketName = (names: Names, id: unknown) =>
  names.buckets.find((item) => item.id === id)?.name;
const recurringName = (names: Names, id: unknown) =>
  names.recurring.find((item) => item.id === id)?.name;
const assetName = (names: Names, id: unknown) =>
  names.assets.find((item) => item.id === id)?.name;
// A spent goal knows its bucket's name itself: the bucket may be archived.
const goalBucket = (names: Names, id: unknown) =>
  bucketName(names, names.goals.find((item) => item.id === id)?.bucketId) ??
  names.completed.find((item) => item.id === id)?.bucketName;

// The movement form's draft for a movement's body.
export function draftOf(movement: Movement): Draft {
  const side = (account: string | null, bucket: string | null, none: string) =>
    bucket ? bucketSide(bucket) : account ? accountSide(account) : none;
  return {
    from: side(movement.fromAccountId, movement.fromBucketId, OUTSIDE),
    to: side(movement.toAccountId, movement.toBucketId, OUTSIDE),
    amount: movement.transactionAmount,
    category: movement.category,
    occurredAt: movement.occurredAt,
    description: movement.description ?? '',
  };
}

// The record an edit or a stale refusal names, as the server last had it.
const named = (entry: Refused | Entry, key: string) =>
  'current' in entry ? text(bodyOf(entry.current)[key]) : '';

// What the change was, and the date it was for when it has one.
export function describe(
  entry: Entry | Refused,
  names: Names,
): { text: string; on?: string } {
  const say = t().couldntSync;
  const [first, second] = entry.args;
  const body = bodyOf(first);
  const patch = bodyOf(second);
  const or = (...values: (string | undefined)[]) =>
    values.find((value) => value) ?? say.unknown;
  switch (entry.call) {
    case 'createTransaction': {
      const movement = body as unknown as Movement;
      return {
        text: outline(draftOf(movement), names),
        on: movement.occurredAt,
      };
    }
    case 'updateTransaction': {
      const category = categoryLabel(
        (patch as Partial<TransactionUpdate>).category ?? '',
      );
      const item = names.transactions.find(
        (entry) => entry.transactionId === first,
      );
      return item
        ? {
            text: say.updateTransactionOf(
              item.description || categoryLabel(item.category),
              money(item.transactionAmount),
              category,
            ),
            on: item.occurredAt,
          }
        : { text: say.updateTransaction(category) };
    }
    case 'reverseTransaction':
      return { text: say.reverse, on: text(patch.occurredAt) || undefined };
    case 'createAccount':
      return {
        text: say.createAccount(
          text(body.name),
          money(text(body.currentAmount) || 0),
        ),
      };
    case 'updateAccount':
      return {
        text: say.updateAccount(
          or(accountName(names, first), named(entry, 'name'), text(patch.name)),
        ),
      };
    case 'createValuation':
      return {
        text: say.createValuation(
          money(text(patch.value) || 0),
          or(accountName(names, first)),
        ),
        on: text(patch.valuedAt) || undefined,
      };
    case 'updateValuation':
      return {
        text: say.updateValuation(or(accountName(names, first))),
        on:
          named(entry, 'valuedAt') ||
          names.valuations[text(first)]?.find((item) => item.id === second)
            ?.valuedAt,
      };
    case 'createAsset':
      return { text: say.createAsset(text(body.name)) };
    case 'updateAsset':
      return {
        text: say.updateAsset(
          or(assetName(names, first), named(entry, 'name'), text(patch.name)),
        ),
      };
    case 'createBucket':
      return {
        text: say.createBucket(
          text(body.name),
          or(accountName(names, body.accountId)),
          money(text(body.currentAmount) || 0),
        ),
      };
    case 'updateBucket':
      return {
        text: say.updateBucket(
          or(bucketName(names, first), named(entry, 'name'), text(patch.name)),
        ),
      };
    case 'archiveBucket':
      return { text: say.archiveBucket(or(bucketName(names, first))) };
    case 'createGoal':
      return {
        text: say.createGoal(
          money(text(body.goalAmount) || 0),
          or(bucketName(names, body.bucketId)),
        ),
        on: text(body.goalObjective) || undefined,
      };
    case 'updateGoal':
      return {
        text: say.updateGoal(
          or(
            goalBucket(names, first),
            bucketName(
              names,
              bodyOf('current' in entry ? entry.current : null).bucketId,
            ),
          ),
        ),
      };
    case 'deleteGoal':
      return { text: say.deleteGoal(or(goalBucket(names, first))) };
    case 'completeGoal': {
      const { completedOn, expense } = patch as Partial<Completion>;
      // The expense is described by the bucket's name.
      const bucket = or(goalBucket(names, first), expense?.description);
      return {
        text: expense
          ? say.completeGoalFor(bucket, money(expense.amount))
          : say.completeGoal(bucket),
        on: completedOn,
      };
    }
    case 'reopenGoal':
      return {
        text: say.reopenGoal(or(goalBucket(names, first))),
        on: text(patch.on) || undefined,
      };
    case 'createGoalPhoto':
      return { text: say.createGoalPhoto(or(goalBucket(names, first))) };
    case 'deleteGoalPhoto':
      return { text: say.deleteGoalPhoto(or(goalBucket(names, first))) };
    case 'createRecurring':
      return { text: say.createRecurring(text(body.name)) };
    case 'updateRecurring':
      return {
        text: say.updateRecurring(
          or(
            recurringName(names, first),
            named(entry, 'name'),
            text(patch.name),
          ),
        ),
      };
    case 'deleteRecurring':
      return { text: say.deleteRecurring(or(recurringName(names, first))) };
    case 'confirmOccurrence': {
      const confirm = patch as ConfirmBody;
      const recurring = names.recurring.find((item) => item.id === first);
      const amount =
        confirm.transactionAmount ?? recurring?.transactionAmount ?? '';
      return {
        text: say.confirm(
          or(recurring?.name),
          amount === '' ? say.unknown : money(amount),
        ),
        on: confirm.occurrenceOn,
      };
    }
    case 'skipOccurrence':
      return {
        text: say.skip(or(recurringName(names, first))),
        on: text(patch.occurrenceOn) || undefined,
      };
  }
}

export const isStale = (entry: Refused) =>
  entry.status === 409 && entry.reason === 'stale';

// Why the server refused it, in a sentence.
export function reasonOf(entry: Refused): string {
  const say = t().couldntSync;
  if (isStale(entry)) return say.stale;
  if (dependsOn(entry) !== undefined) return say.dependsOn;
  return entry.reason || say.noReason;
}

const MONEY = new Set([
  'currentAmount',
  'goalAmount',
  'transactionAmount',
  'value',
]);
const DATES = new Set(['goalObjective', 'startsOn', 'endsOn']);
const PLACES = new Set([
  'accountId',
  'fromAccountId',
  'fromBucketId',
  'toAccountId',
  'toBucketId',
]);
// Not something the person changed.
const BOOKKEEPING = new Set(['version', 'asOf']);

// A valuation's assets, each with its value.
const shownLines = (lines: unknown[], names: Names) =>
  lines
    .map((line) => {
      const { assetId, value } = bodyOf(line);
      const name = assetName(names, assetId) ?? t().couldntSync.unknown;
      return `${name} ${money(value as string | number)}`;
    })
    .join('; ') || '—';

function shown(field: string, given: unknown, names: Names): string {
  if (field === 'lines' && Array.isArray(given))
    return shownLines(given, names);
  // A record's fields are text, numbers or flags; anything else is shown
  // as JSON rather than as "[object Object]".
  const value =
    typeof given === 'object' && given !== null ? JSON.stringify(given) : given;
  if (value === null || value === undefined || value === '')
    return DATES.has(field) ? t().common.noDate : '—';
  if (MONEY.has(field)) return money(value as string | number);
  if (DATES.has(field)) return day(String(value as string));
  if (PLACES.has(field))
    return (
      accountName(names, value) ??
      bucketName(names, value) ??
      t().couldntSync.unknown
    );
  if (field === 'type' && (value === 'SAVINGS' || value === 'INVESTMENT'))
    return t().accountTypes[value as AccountType].label;
  if (field === 'assetClass')
    return t().assetClasses[value as AssetClass] ?? String(value as string);
  if (field === 'category') return categoryLabel(String(value as string));
  return String(value as string | number | boolean);
}

// A stale edit side by side with the record on the server: each field the
// edit set, as the person set it and as the server has it now.
export function staleFields(
  entry: Refused,
  names: Names,
): { field: string; label: string; yours: string; theirs: string }[] {
  if (!isStale(entry)) return [];
  const labels: Record<string, string | undefined> = t().errors.fields;
  const current = bodyOf(entry.current);
  // A valuation is named by its account and its own id, then comes the edit.
  const edit = entry.args[entry.call === 'updateValuation' ? 2 : 1];
  return Object.entries(bodyOf(edit))
    .filter(([field]) => !BOOKKEEPING.has(field))
    .map(([field, value]) => ({
      field,
      label: labels[field] ?? field,
      yours: shown(field, value, names),
      theirs: shown(field, current[field], names),
    }));
}

// The movement form's draft for a refused create, with the category it was
// given afterwards: that change goes when this one is redone.
export function redoDraft(entry: Refused, list: Refused[]): Draft {
  const draft = draftOf(entry.args[0] as Movement);
  const changes = list.filter(
    (later) =>
      later.call === 'updateTransaction' && dependsOn(later) === entry.id,
  );
  const last = changes.at(-1)?.args[1] as TransactionUpdate | undefined;
  return last ? { ...draft, category: last.category } : draft;
}

// Each refused change that depends on no other, with every change that
// depends on it, at any depth, in the order they were made.
export function grouped(
  list: Refused[],
): { entry: Refused; dependants: Refused[] }[] {
  const roots = new Map<string, Refused[]>();
  const rootOf = new Map<string, string>();
  for (const entry of list) {
    const parent = dependsOn(entry);
    const root = parent === undefined ? undefined : rootOf.get(parent);
    if (root === undefined) {
      roots.set(entry.id, []);
      rootOf.set(entry.id, entry.id);
    } else {
      roots.get(root)!.push(entry);
      rootOf.set(entry.id, root);
    }
  }
  return list
    .filter((entry) => roots.has(entry.id))
    .map((entry) => ({ entry, dependants: roots.get(entry.id)! }));
}
