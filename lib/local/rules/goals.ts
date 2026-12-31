import {
  all,
  amount,
  optionalAmount,
  optionalDate,
  optionalVersion,
  uuid,
} from '@/lib/local/rules/input';
import {
  Refusal,
  stale,
  type GoalRow,
  type Places,
  type Version,
} from '@/lib/local/rules/model';
import type { GoalUpdate } from '@/lib/types';

type GoalInput = {
  bucketId: string;
  goalAmount: string;
  goalObjective: string | null;
};

// A new goal's fields, as the request's validation checks them.
export const goalInput = (input: GoalInput) =>
  all({
    bucketId: uuid(input.bucketId),
    amount: amount(input.goalAmount, 'positive'),
    objective: optionalDate(input.goalObjective),
  });

// POST /goals. A goal on an archived bucket would never be shown.
export function createGoal(
  input: GoalInput,
  places: Places,
  id: string,
  version: Version,
): GoalRow | Refusal {
  const fields = goalInput(input);
  if (fields instanceof Refusal) return fields;
  const bucket = places.buckets.get(fields.bucketId);
  if (!bucket) return new Refusal(404, 'bucketNotFound');
  if (bucket.archived) return new Refusal(409, 'bucketArchived');
  return {
    id,
    ...fields,
    completedOn: null,
    spentTransactionId: null,
    version,
  };
}

// PATCH /goals/{id}, a JSON Merge Patch: an omitted field stays, and
// goalObjective: null removes the date.
export function updateGoal(
  goalId: unknown,
  body: GoalUpdate,
  goal: GoalRow | undefined,
): GoalRow | Refusal {
  const input = all({
    id: uuid(goalId),
    amount: optionalAmount(body.goalAmount, 'positive'),
    objective: optionalDate(body.goalObjective),
    version: optionalVersion(body.version),
  });
  if (input instanceof Refusal) return input;
  if (!goal) return new Refusal(404, 'goalNotFound');
  if (stale(input.version, goal.version)) return new Refusal(409, 'stale');
  return {
    ...goal,
    amount: input.amount ?? goal.amount,
    objective:
      body.goalObjective === undefined ? goal.objective : input.objective,
  };
}

// DELETE /goals/{id}: the goal to remove.
export function deleteGoal(
  goalId: unknown,
  goal: GoalRow | undefined,
): GoalRow | Refusal {
  const id = uuid(goalId);
  if (id instanceof Refusal) return id;
  return goal ?? new Refusal(404, 'goalNotFound');
}
