import { all, uuid } from '@/lib/local/rules/input';
import { Refusal, type GoalRow, type PhotoRow } from '@/lib/local/rules/model';
import { repeated } from '@/lib/local/rules/repeat';

/*
 * A goal's photos. Only their rows are kept here: the bytes are in
 * PhotoFiles, so what wealth-service checks on them (a JPEG of at most 1 MiB)
 * is not checked here.
 */

const MAX_PHOTOS = 10;

// POST /goals/{id}/photos. The same photo again changes nothing: null.
// `stored` is the photo with this id, `count` how many the goal has.
export function createGoalPhoto(
  goalId: unknown,
  id: string,
  goal: GoalRow | undefined,
  stored: PhotoRow | undefined,
  count: number,
): PhotoRow | null | Refusal {
  const checked = uuid(goalId);
  if (checked instanceof Refusal) return checked;
  if (!goal) return new Refusal(404, 'goalNotFound');
  const outcome = repeated(stored, (row) => row.goalId === goal.id);
  if (outcome instanceof Refusal) return outcome;
  if (outcome === 'repeat') return null;
  if (count >= MAX_PHOTOS) return new Refusal(409, 'photoLimit');
  return { id, goalId: goal.id };
}

// DELETE /goals/{id}/photos/{photoId}: the photo to remove.
export function deleteGoalPhoto(
  goalId: unknown,
  photoId: unknown,
  goal: GoalRow | undefined,
  stored: PhotoRow | undefined,
): PhotoRow | Refusal {
  const input = all({ goalId: uuid(goalId), photoId: uuid(photoId) });
  if (input instanceof Refusal) return input;
  if (!goal) return new Refusal(404, 'goalNotFound');
  return stored?.goalId === goal.id
    ? stored
    : new Refusal(404, 'photoNotFound');
}
