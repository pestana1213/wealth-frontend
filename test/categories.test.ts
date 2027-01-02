import { afterEach, expect, it } from 'vitest';
import { CATEGORY_COLORS } from '@/components/year-chart';
import { categoriesFor, groupLabel, groupOf } from '@/lib/categories';
import { setLanguage } from '@/lib/i18n';
import { CATEGORIES, categoryLabel } from '@/lib/types';

afterEach(() => setLanguage('en'));

it('offersEachTypeItsOwnCategories', () => {
  expect(categoriesFor('INCOME')).toEqual([
    'SALARY',
    'REFUND',
    'SIDE_INCOME',
    'INVESTMENT',
    'OTHER',
  ]);
  expect(categoriesFor('EXPENSE')).toEqual([
    'HOUSE',
    'UTILITIES',
    'HOUSEWARE',
    'GROCERIES',
    'RESTAURANTS',
    'CAR',
    'FUEL',
    'TRANSIT',
    'LEISURE',
    'SUBSCRIPTIONS',
    'TRAVEL',
    'CLOTHES',
    'HEALTH',
    'GIFTS',
    'EMERGENCY',
    'OTHER',
  ]);
  // Each one can be picked somewhere.
  const offered = new Set([
    ...categoriesFor('INCOME'),
    ...categoriesFor('EXPENSE'),
  ]);
  expect([...offered].sort()).toEqual([...CATEGORIES].sort());
});

it('keepsACategoryOutsideTheListOnceAtTheEnd', () => {
  expect(categoriesFor('INCOME', 'CAR', 'CAR', undefined).slice(-2)).toEqual([
    'OTHER',
    'CAR',
  ]);
  expect(categoriesFor('INCOME', 'OTHER')).toEqual(categoriesFor('INCOME'));
});

it('namesEveryCategoryAndGroupApartInBothLanguages', () => {
  const groups = [
    ...new Set(CATEGORIES.flatMap((category) => groupOf(category) ?? [])),
  ];
  expect(groups).toHaveLength(5);
  for (const language of ['en', 'pt'] as const) {
    setLanguage(language);
    const names = [
      ...CATEGORIES.map(categoryLabel),
      ...groups.map((group) => groupLabel(group)),
    ];
    expect(new Set(names).size).toBe(CATEGORIES.length + groups.length);
    for (const name of names) expect(name).not.toMatch(/^$|_/);
  }
});

it('paintsEveryCategoryInAColourOfItsOwn', () => {
  expect(new Set(Object.values(CATEGORY_COLORS)).size).toBe(CATEGORIES.length);
});
