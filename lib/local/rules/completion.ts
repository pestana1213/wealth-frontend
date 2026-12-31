import { toEuros, type Cents } from '@/lib/local/money';
import {
  all,
  amount,
  category,
  note,
  optionalUuid,
  pastOrPresent,
  uuid,
} from '@/lib/local/rules/input';
import { post, type Posting } from '@/lib/local/rules/ledger';
import {
  Refusal,
  type GoalRow,
  type Places,
  type TransactionRow,
} from '@/lib/local/rules/model';
import { reverse } from '@/lib/local/rules/reversal';
import type { CompletedGoal, Completion } from '@/lib/types';

/*
 * A goal is marked as spent by its completion date and, when the spending was
 * not recorded already, by an expense from its bucket (wealth-service's goal
 * completion). Both are kept on the goal: reopening clears them and reverses
 * the expense, unless the history reversed it first.
 */

// What completing or reopening writes: the goal, and the money that moved.
type Changed = { goal: GoalRow; posting: Posting | null };

// The expense's fields, as the request's validation checks them.
const expenseInput = (expense: Completion['expense']) =>
  expense == null
    ? null
    : all({
        id: optionalUuid(expense.id),
        amount: amount(expense.amount, 'positive'),
        category: category(expense.category),
        description: note(expense.description),
      });

// POST /goals/{id}/completion. A repeat of the completion the goal already
// has changes nothing: null. `taken` says whether a movement has the
// expense's id; `newId` is for an expense that names none.
export function completeGoal(
  goalId: unknown,
  body: Completion,
  goal: GoalRow | undefined,
  taken: boolean,
  places: Places,
  today: string,
  newId: string,
): Changed | null | Refusal {
  const input = all({
    id: uuid(goalId),
    completedOn: pastOrPresent(body.completedOn, today),
    expense: expenseInput(body.expense),
  });
  if (input instanceof Refusal) return input;
  if (!goal) return new Refusal(404, 'goalNotFound');
  const { completedOn, expense } = input;
  if (goal.completedOn !== null) {
    const sameExpense = expense
      ? expense.id !== null && expense.id === goal.spentTransactionId
      : goal.spentTransactionId === null;
    return completedOn === goal.completedOn && sameExpense
      ? null
      : new Refusal(409, 'goalCompleted');
  }
  const bucket = places.buckets.get(goal.bucketId);
  if (!bucket) return new Refusal(404, 'bucketNotFound');
  if (bucket.archived) return new Refusal(409, 'bucketArchived');
  if (!expense) return { goal: { ...goal, completedOn }, posting: null };
  if (taken) return new Refusal(409, 'clientIdTaken');
  const posting = post(
    {
      from: { accountId: bucket.accountId, bucketId: bucket.id },
      to: null,
      amount: expense.amount,
      category: expense.category,
      occurredAt: completedOn,
      description: expense.description ?? bucket.name,
      reversalOf: null,
    },
    places,
    expense.id ?? newId,
  );
  if (posting instanceof Refusal) return posting;
  return {
    goal: { ...goal, completedOn, spentTransactionId: posting.transaction.id },
    posting,
  };
}

// DELETE /goals/{id}/completion: the money comes back on the day `on` names,
// or today. An open goal stays as it is: null.
export function reopenGoal(
  goalId: unknown,
  on: unknown,
  goal: GoalRow | undefined,
  expense: TransactionRow | undefined,
  reversed: boolean,
  places: Places,
  today: string,
  newId: string,
): Changed | null | Refusal {
  const input = all({
    id: uuid(goalId),
    on: on == null ? today : pastOrPresent(on, today),
  });
  if (input instanceof Refusal) return input;
  if (!goal) return new Refusal(404, 'goalNotFound');
  if (goal.completedOn === null) return null;
  if (places.buckets.get(goal.bucketId)?.archived)
    return new Refusal(409, 'bucketArchived');
  const open = { ...goal, completedOn: null, spentTransactionId: null };
  if (goal.spentTransactionId === null || reversed)
    return { goal: open, posting: null };
  const posting = reverse(
    goal.spentTransactionId,
    { occurredAt: input.on },
    expense,
    false,
    places,
    today,
    newId,
  );
  return posting instanceof Refusal ? posting : { goal: open, posting };
}

// GET /goals/completed, from goals already in order. `spent` has the amount
// of each expense not reversed, by its id; `photos` the ids of each goal's
// photos, oldest first.
export const listCompleted = (
  goals: GoalRow[],
  places: Places,
  spent: ReadonlyMap<string, Cents>,
  photos: ReadonlyMap<string, string[]>,
): CompletedGoal[] =>
  goals.map((goal) => {
    const bucket = places.buckets.get(goal.bucketId);
    if (!bucket) throw new Error(`Missing bucket ${goal.bucketId}`);
    const amount = spent.get(goal.spentTransactionId ?? '');
    return {
      id: goal.id,
      bucketId: bucket.id,
      bucketName: bucket.name,
      bucketArchived: bucket.archived,
      goalAmount: toEuros(goal.amount),
      goalObjective: goal.objective,
      completedOn: goal.completedOn!,
      spentAmount: amount === undefined ? null : toEuros(amount),
      photos: photos.get(goal.id) ?? [],
      ...(goal.version === null ? {} : { version: goal.version }),
    };
  });
