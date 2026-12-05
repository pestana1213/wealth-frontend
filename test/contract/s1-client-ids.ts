import { account, bucket, type Area, type Step, type Test } from './format';

/*
 * S1. Every create takes an optional "id" (a UUID the app made). The app
 * sends a change again when it cannot tell whether the first send arrived,
 * so a repeat must land once.
 *
 * The same five rules hold for each create endpoint below.
 */

type Create = {
  path: string;
  // What must exist first, made by the same user.
  before: Step[];
  body: object;
  // The same create with different content.
  changed: object;
};

const creates: Create[] = [
  {
    path: '/accounts',
    before: [],
    body: { name: 'Main', type: 'SAVINGS', currentAmount: '10.00' },
    changed: { name: 'Other', type: 'SAVINGS', currentAmount: '10.00' },
  },
  {
    path: '/buckets',
    before: [account()],
    body: { accountId: '@account', name: 'Car', currentAmount: '0.00' },
    changed: { accountId: '@account', name: 'Boat', currentAmount: '0.00' },
  },
  {
    path: '/goals',
    before: [account(), bucket()],
    body: { bucketId: '@bucket', goalAmount: '500.00', goalObjective: null },
    changed: { bucketId: '@bucket', goalAmount: '600.00', goalObjective: null },
  },
  {
    path: '/transactions',
    before: [account()],
    body: {
      toAccountId: '@account',
      transactionAmount: '100.00',
      category: 'OTHER',
      occurredAt: '@today',
      description: 'Salary',
    },
    changed: {
      toAccountId: '@account',
      transactionAmount: '150.00',
      category: 'OTHER',
      occurredAt: '@today',
      description: 'Salary',
    },
  },
  {
    path: '/v1/recurring',
    before: [account()],
    body: {
      name: 'Rent',
      fromAccountId: '@account',
      transactionAmount: '700.00',
      category: 'HOUSE',
      frequency: 'MONTHLY',
      day: 1,
      startsOn: '@today+1',
      endsOn: null,
      mode: 'CONFIRM',
    },
    changed: {
      name: 'Rent',
      fromAccountId: '@account',
      transactionAmount: '750.00',
      category: 'HOUSE',
      frequency: 'MONTHLY',
      day: 1,
      startsOn: '@today+1',
      endsOn: null,
      mode: 'CONFIRM',
    },
  },
  {
    // One valuation per account and date is an existing rule, so the changed
    // content moves the date: otherwise today's service would refuse it with
    // 409 for that reason instead.
    path: '/accounts/@account/valuations',
    before: [
      {
        method: 'POST',
        path: '/accounts',
        body: { name: 'Broker', type: 'INVESTMENT', currentAmount: '1000.00' },
        status: 201,
        capture: { account: 'id' },
      },
    ],
    body: { value: '1200.00', valuedAt: '@today' },
    changed: { value: '1200.00', valuedAt: '@today-1' },
  },
];

const rules = ({ path, before, body, changed }: Create): Test[] => {
  const withId = { id: '@new:record', ...body };
  const post = (sent: object, status: number, returns?: object): Step => ({
    method: 'POST',
    path,
    body: sent,
    status,
    returns,
  });
  return [
    {
      rule: `POST ${path} with an id creates the record under that id`,
      steps: [...before, post(withId, 201, { id: '@new:record' })],
    },
    {
      rule: `POST ${path} sent again with the same id and content answers 200 with the record made the first time`,
      steps: [
        ...before,
        post(withId, 201),
        post(withId, 200, { id: '@new:record' }),
      ],
    },
    {
      rule: `POST ${path} with an id already used for different content answers 409`,
      steps: [
        ...before,
        post(withId, 201),
        post({ id: '@new:record', ...changed }, 409),
      ],
    },
    {
      rule: `POST ${path} with an id another user's record has answers 404`,
      steps: [
        ...before,
        post(withId, 201),
        ...[...before, post(withId, 404)].map(
          (step): Step => ({ ...step, user: 'other' }),
        ),
      ],
    },
    {
      rule: `POST ${path} without an id answers 201 with an id the service made`,
      asToday: true,
      steps: [...before, post(body, 201, { id: '@present' })],
    },
  ];
};

const salary = {
  method: 'POST',
  path: '/transactions',
  body: {
    id: '@new:salary',
    toAccountId: '@account',
    transactionAmount: '100.00',
    category: 'OTHER',
    occurredAt: '@today',
  },
} as const;

export default {
  item: 'S1',
  title: 'creates take an id made by the app',
  tests: [
    ...creates.flatMap(rules),
    {
      rule: 'A movement sent twice with the same id moves the money once',
      steps: [
        account(),
        { ...salary, status: 201 },
        { ...salary, status: 200 },
        {
          method: 'GET',
          path: '/dashboard',
          status: 200,
          returns: { accounts: [{ id: '@account', currentAmount: 100 }] },
        },
      ],
    },
  ],
} satisfies Area;
