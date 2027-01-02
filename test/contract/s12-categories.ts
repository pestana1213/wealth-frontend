import { account, type Area, type Step, type Test } from './format';

/*
 * S12. More categories, and a recorded movement can change its own. Nothing
 * else of it can change. There is no version: the last change wins. So a
 * movement created again with its id no longer compares the category, which
 * may have changed since the first time.
 */

const CATEGORIES = `HOUSE EMERGENCY CAR INVESTMENT OTHER SALARY REFUND
  SIDE_INCOME UTILITIES HOUSEWARE GROCERIES RESTAURANTS FUEL TRANSIT LEISURE
  SUBSCRIPTIONS TRAVEL CLOTHES HEALTH GIFTS`.split(/\s+/);

const spend = (more: object = {}, status = 201, returns?: unknown): Step => ({
  method: 'POST',
  path: '/transactions',
  body: {
    id: '@new:lunch',
    fromAccountId: '@account',
    transactionAmount: '12.50',
    category: 'OTHER',
    occurredAt: '@today-1',
    description: 'Lunch',
    ...more,
  },
  status,
  returns,
});
const change = (
  body: object,
  status = 200,
  returns?: unknown,
  more: Partial<Step> = {},
): Step => ({
  method: 'PATCH',
  path: '/transactions/@new:lunch',
  body,
  status,
  returns,
  ...more,
});
const recorded = (...returns: object[]): Step => ({
  method: 'GET',
  path: '/v1/snapshot',
  status: 200,
  returns: { transactions: returns },
});
const start = [account('Main', '100.00'), spend()];
const notFound = { detail: 'Transaction not found' };

const refused = (rule: string, body: object): Test => ({
  rule: `${rule} answers 400 and changes nothing`,
  steps: [...start, change(body, 400), recorded({ category: 'OTHER' })],
});

export default {
  item: 'S12',
  title: 'more categories, and a movement can change its own',
  tests: [
    {
      rule: 'A movement takes every category the app knows',
      steps: [
        ...start,
        ...CATEGORIES.map((category) =>
          change({ category }, 200, { category }),
        ),
      ],
    },
    {
      rule: 'A create and a recurring take a new category',
      steps: [
        account('Main', '100.00'),
        spend({ category: 'RESTAURANTS' }),
        {
          method: 'POST',
          path: '/v1/recurring',
          body: {
            name: 'Music',
            fromAccountId: '@account',
            transactionAmount: '5.00',
            category: 'SUBSCRIPTIONS',
            frequency: 'MONTHLY',
            day: 1,
            startsOn: '@today+40',
            mode: 'CONFIRM',
          },
          status: 201,
          returns: { category: 'SUBSCRIPTIONS' },
        },
        recorded({ category: 'RESTAURANTS' }),
      ],
    },
    {
      rule: 'Changing the category answers as the create does, and leaves the rest of the movement and the balances alone',
      steps: [
        ...start,
        change({ category: 'RESTAURANTS' }, 200, {
          id: '@new:lunch',
          category: 'RESTAURANTS',
        }),
        {
          method: 'GET',
          path: '/v1/snapshot',
          status: 200,
          returns: {
            accounts: [{ id: '@account', currentAmount: '87.50', version: 1 }],
            transactions: [
              {
                id: '@new:lunch',
                category: 'RESTAURANTS',
                transactionAmount: '12.50',
                occurredAt: '@today-1',
                description: 'Lunch',
              },
            ],
          },
        },
      ],
    },
    {
      rule: 'The last change wins, and the same one sent again is taken',
      steps: [
        ...start,
        change({ category: 'FUEL' }),
        change({ category: 'TRAVEL' }, 200, undefined, { times: 2 }),
        recorded({ category: 'TRAVEL' }),
      ],
    },
    {
      rule: 'The same create sent again after the change answers 200 and keeps the new category',
      steps: [
        ...start,
        change({ category: 'FUEL' }),
        spend({}, 200),
        recorded({ category: 'FUEL' }),
      ],
    },
    {
      rule: 'The id used again for another amount still answers 409',
      steps: [...start, spend({ transactionAmount: '13.00' }, 409)],
    },
    {
      rule: 'A reversed movement and its reversal can change too',
      steps: [
        ...start,
        {
          method: 'POST',
          path: '/transactions/@new:lunch/reversal',
          status: 201,
          capture: { undo: 'id' },
        },
        change({ category: 'FUEL' }),
        change({ category: 'REFUND' }, 200, undefined, {
          path: '/transactions/@undo',
        }),
        recorded(
          { id: '@new:lunch', category: 'FUEL' },
          { id: '@undo', category: 'REFUND' },
        ),
      ],
    },
    refused('A category that does not exist', { category: 'FOOD' }),
    refused('No category', {}),
    {
      rule: "Another user's movement, and one that does not exist, answer 404",
      steps: [
        ...start,
        change({ category: 'FUEL' }, 404, notFound, { user: 'other' }),
        change({ category: 'FUEL' }, 404, notFound, {
          path: '/transactions/@new:nobody',
        }),
        recorded({ category: 'OTHER' }),
      ],
    },
  ],
} satisfies Area;
