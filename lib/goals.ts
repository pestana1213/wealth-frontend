import { money, monthYear, percent } from '@/lib/format';
import { t } from '@/lib/i18n';
import type { GoalView } from '@/lib/types';

/*
 * Goals hold no money: each is a target over its bucket's balance, so progress
 * is bucket.currentAmount / goal.goalAmount. A bucket's goals are stages of the
 * same money and arrive nearest deadline first; the one to chase is the first
 * not yet reached.
 */
export type GoalProgress = {
  goal: GoalView;
  // 0..100+, how much of this goal the bucket's balance covers.
  done: number;
  left: number;
  reached: boolean;
};

export const progressOf = (goal: GoalView, balance: number): GoalProgress => {
  const target = Number(goal.goalAmount);
  return {
    goal,
    done: percent(balance, target),
    left: Math.max(0, target - balance),
    reached: balance >= target,
  };
};

export function goalLine(goals: GoalView[], balance: number) {
  const all = goals.map((goal) => progressOf(goal, balance));
  const reached = all.filter((item) => item.reached).length;
  if (!all.length)
    return {
      all,
      reached,
      done: 0,
      target: 0,
      left: 0,
      text: t().goals.noGoal,
    };
  const next =
    all.find((item) => !item.reached) ??
    all.reduce((a, b) =>
      Number(b.goal.goalAmount) > Number(a.goal.goalAmount) ? b : a,
    );
  const count = all.length > 1 ? ` · ${reached}/${all.length}` : '';
  return {
    all,
    reached,
    done: next.done,
    target: Number(next.goal.goalAmount),
    left: next.left,
    text: next.reached
      ? all.length > 1
        ? t().goals.goalsReached
        : t().goals.goalReached
      : `${t().goals.left(money(next.left))}${
          next.goal.goalObjective
            ? ` · ${monthYear(next.goal.goalObjective)}`
            : ''
        }${count}`,
  };
}
export type GoalLine = ReturnType<typeof goalLine>;
