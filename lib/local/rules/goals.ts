import {
  all,
  amount,
  optionalAmount,
  optionalDate,
  uuid,
} from '@/lib/local/rules/input';
import { Refusal, type GoalRow, type Places } from '@/lib/local/rules/model';
import type { GoalUpdate } from '@/lib/types';

// POST /goals. A goal on an archived bucket would never be shown.
export function createGoal(
  input: { bucketId: string; goalAmount: string; goalObjective: string | null },
  places: Places,
  id: string,
): GoalRow | Refusal {
  const fields = all({
    bucketId: uuid(input.bucketId),
    amount: amount(input.goalAmount, 'positive'),
    objective: optionalDate(input.goalObjective),
  });
  if (fields instanceof Refusal) return fields;
  const bucket = places.buckets.get(fields.bucketId);
  if (!bucket) return new Refusal(404, 'bucketNotFound');
  if (bucket.archived) return new Refusal(409, 'bucketArchived');
  return { id, ...fields };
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
  });
  if (input instanceof Refusal) return input;
  if (!goal) return new Refusal(404, 'goalNotFound');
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
