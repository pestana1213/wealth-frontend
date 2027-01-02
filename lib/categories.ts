import { t } from '@/lib/i18n';
import type { Category, MovementType } from '@/lib/types';

/*
 * How the categories are offered and added up. wealth-service takes any
 * category on any movement, so the lists are only what the forms show.
 */

// The expense categories that are read together. EMERGENCY and OTHER stand
// on their own.
const GROUPS = {
  HOME: ['HOUSE', 'UTILITIES', 'HOUSEWARE'],
  FOOD: ['GROCERIES', 'RESTAURANTS'],
  TRANSPORT: ['CAR', 'FUEL', 'TRANSIT'],
  LEISURE: ['LEISURE', 'SUBSCRIPTIONS', 'TRAVEL'],
  PERSONAL: ['CLOTHES', 'HEALTH', 'GIFTS'],
} as const satisfies Record<string, readonly Category[]>;
export type CategoryGroup = keyof typeof GROUPS;

const groups = new Map<string, CategoryGroup>(
  (Object.keys(GROUPS) as CategoryGroup[]).flatMap((group) =>
    GROUPS[group].map((category) => [category, group] as const),
  ),
);
export const groupOf = (category: string): CategoryGroup | undefined =>
  groups.get(category);

export const groupLabel = (group: string) =>
  t().categoryGroups[group as CategoryGroup] ?? '';

const LISTS: Record<MovementType, readonly Category[]> = {
  INCOME: ['SALARY', 'REFUND', 'SIDE_INCOME', 'INVESTMENT', 'OTHER'],
  EXPENSE: [...Object.values(GROUPS).flat(), 'EMERGENCY', 'OTHER'],
  // A transfer is neither, and keeps the ones it always had.
  TRANSFER: ['HOUSE', 'EMERGENCY', 'CAR', 'INVESTMENT', 'OTHER'],
};

// What a form offers for a movement's type. `also`: the categories it has or
// had, which stay there to be picked even when they are not of that type.
export const categoriesFor = (
  type: MovementType,
  ...also: (string | undefined)[]
): string[] => [
  ...new Set([
    ...LISTS[type],
    ...also.filter((category) => category !== undefined),
  ]),
];
