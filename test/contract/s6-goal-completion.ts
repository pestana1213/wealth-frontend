import { account, bucket, type Area, type Step, type Test } from './format';

/*
 * S6. A goal is marked as spent: the money leaves its bucket as an expense,
 * in the same call, and the goal moves to GET /goals/completed, where it
 * keeps photos. Reopening it brings the money back. Photo bytes travel as
 * base64 JPEG, and only when one photo is asked for.
 */

// The service looks at the first three bytes only: FF D8 FF.
const jpeg = (size: number, last = 0) => {
  const data = Buffer.alloc(size, last);
  data.set([0xff, 0xd8, 0xff]);
  return data.toString('base64');
};
const PHOTO = jpeg(4, 1);
const LIMIT = 1_048_576;

const goal: Step = {
  method: 'POST',
  path: '/goals',
  body: { bucketId: '@bucket', goalAmount: '500.00' },
  status: 201,
  capture: { goal: 'id' },
};

// An account with a bucket Trip of 600, whose goal is 500.
const start = [account('Main', '1000.00'), bucket('Trip', '600.00'), goal];

const expense = (more: object = {}) => ({
  id: '@new:expense',
  amount: '500.00',
  category: 'OTHER',
  ...more,
});
const complete = (body: object, status = 201, returns?: unknown): Step => ({
  method: 'POST',
  path: '/goals/@goal/completion',
  body: { completedOn: '@today', ...body },
  status,
  returns,
});
const reopen = (status = 204, query = '', returns?: unknown): Step => ({
  method: 'DELETE',
  path: `/goals/@goal/completion${query}`,
  status,
  returns,
});
const photo = (
  id: string,
  status = 201,
  data = PHOTO,
  returns?: unknown,
): Step => ({
  method: 'POST',
  path: '/goals/@goal/photos',
  body: { id, data },
  status,
  returns,
});
const onPhoto = (
  method: 'GET' | 'DELETE',
  status: number,
  returns?: unknown,
): Step => ({
  method,
  path: '/goals/@goal/photos/@new:photo',
  status,
  returns,
});
const completed = (returns: unknown): Step => ({
  method: 'GET',
  path: '/goals/completed',
  status: 200,
  returns,
});
const snapshot = (returns: unknown): Step => ({
  method: 'GET',
  path: '/v1/snapshot',
  status: 200,
  returns,
});
const says = (detail: string) => ({ detail });
const noGoal = says('Goal not found');
const noPhoto = says('Photo not found');

// A completion refused with 400, which must change nothing.
const badCompletion = (rule: string, body: object): Test => ({
  rule: `${rule} answers 400 and changes nothing`,
  steps: [
    ...start,
    complete(body, 400),
    completed([]),
    snapshot({
      buckets: [{ id: '@bucket', currentAmount: '600.00' }],
      transactions: [],
    }),
  ],
});

export default {
  item: 'S6',
  title: 'a goal is marked as spent, reopened, and keeps photos',
  tests: [
    {
      rule: 'Completing a goal records the expense from its bucket, on that date, by that device, and raises its version by one',
      steps: [
        ...start,
        snapshot({
          goals: [
            {
              id: '@goal',
              version: 0,
              completedOn: null,
              spentTransactionId: null,
            },
          ],
          goalPhotos: [],
        }),
        {
          ...complete(
            {
              completedOn: '@today-2',
              expense: expense({ description: 'Lisbon' }),
            },
            201,
            {
              id: '@goal',
              completedOn: '@today-2',
              spentTransactionId: '@new:expense',
            },
          ),
          headers: { 'X-Device-Id': '@new:phone' },
        },
        snapshot({
          buckets: [{ id: '@bucket', currentAmount: '100.00' }],
          goals: [
            {
              id: '@goal',
              version: 1,
              completedOn: '@today-2',
              spentTransactionId: '@new:expense',
            },
          ],
          transactions: [
            {
              id: '@new:expense',
              fromBucketId: '@bucket',
              toAccountId: null,
              toBucketId: null,
              transactionAmount: '500.00',
              type: 'EXPENSE',
              category: 'OTHER',
              occurredAt: '@today-2',
              description: 'Lisbon',
              deviceId: '@new:phone',
            },
          ],
        }),
      ],
    },
    {
      rule: "The expense's id is optional and its description defaults to the bucket's name",
      steps: [
        ...start,
        {
          ...complete({ expense: { amount: '500.00', category: 'OTHER' } }),
          capture: { expense: 'spentTransactionId' },
        },
        snapshot({ transactions: [{ id: '@expense', description: 'Trip' }] }),
      ],
    },
    {
      rule: 'Completing without an expense moves no money, and the goal need not be reached',
      steps: [
        account('Main', '1000.00'),
        bucket('Trip'),
        goal,
        complete({}, 201, {
          id: '@goal',
          completedOn: '@today',
          spentTransactionId: null,
        }),
        snapshot({ transactions: [] }),
        completed([{ id: '@goal', spentAmount: null }]),
      ],
    },
    {
      rule: 'GET /goals/completed describes the goal, with the amount spent and its photos',
      steps: [
        ...start,
        completed([]),
        complete({ expense: expense({ amount: '450.50' }) }),
        photo('@new:photo'),
        completed([
          {
            id: '@goal',
            bucketId: '@bucket',
            bucketName: 'Trip',
            bucketArchived: false,
            goalAmount: 500,
            goalObjective: null,
            completedOn: '@today',
            spentAmount: 450.5,
            photos: ['@new:photo'],
            version: 1,
          },
        ]),
      ],
    },
    {
      // A list in `returns` matches in any order, so the first of each is
      // captured and then looked at by id.
      rule: 'GET /goals/completed lists the latest completed first, and photos oldest first',
      steps: [
        ...start,
        photo('@new:first'),
        photo('@new:second'),
        complete({ completedOn: '@today-3' }),
        { ...goal, capture: { later: 'id' } },
        {
          ...complete({ completedOn: '@today-1' }),
          path: '/goals/@later/completion',
        },
        {
          ...completed([{ id: '@goal' }, { id: '@later' }]),
          capture: { top: '0.id', oldest: '1.photos.0' },
        },
        { method: 'DELETE', path: '/goals/@top', status: 204 },
        completed([{ id: '@goal' }]),
        {
          method: 'DELETE',
          path: '/goals/@goal/photos/@oldest',
          status: 204,
        },
        completed([{ id: '@goal', photos: ['@new:second'] }]),
      ],
    },
    {
      rule: 'The dashboard and the accounts leave a completed goal out, and show it again once reopened',
      steps: [
        ...start,
        complete({}),
        {
          method: 'GET',
          path: '/dashboard',
          status: 200,
          returns: { accounts: [{ buckets: [{ id: '@bucket', goals: [] }] }] },
        },
        {
          method: 'GET',
          path: '/accounts',
          status: 200,
          returns: [{ buckets: [{ id: '@bucket', goals: [] }] }],
        },
        reopen(),
        {
          method: 'GET',
          path: '/dashboard',
          status: 200,
          returns: {
            accounts: [
              { buckets: [{ id: '@bucket', goals: [{ id: '@goal' }] }] },
            ],
          },
        },
      ],
    },
    {
      rule: 'Completing again with the same date and expense id answers 200 and moves no money',
      steps: [
        ...start,
        complete({ expense: expense() }),
        complete({ expense: expense() }, 200, { id: '@goal' }),
        snapshot({
          buckets: [{ id: '@bucket', currentAmount: '100.00' }],
          goals: [{ id: '@goal', version: 1 }],
          transactions: [{ id: '@new:expense' }],
        }),
      ],
    },
    {
      rule: 'Completing again with the same date and no expense either time answers 200',
      steps: [...start, complete({}), complete({}, 200, { id: '@goal' })],
    },
    {
      rule: 'Completing a completed goal with another date, another expense or none answers 409',
      steps: [
        ...start,
        complete({ expense: expense() }),
        ...[
          { completedOn: '@today-1', expense: expense() },
          { expense: expense({ id: '@new:other', amount: '1.00' }) },
          {},
        ].map((body) => complete(body, 409, says('Goal is already completed'))),
        snapshot({ transactions: [{ id: '@new:expense' }] }),
      ],
    },
    {
      rule: "Completing a missing goal, or another user's, answers 404",
      steps: [
        ...start,
        {
          ...complete({}, 404, noGoal),
          path: '/goals/@new:missing/completion',
        },
        { ...complete({}, 404, noGoal), user: 'other' },
        completed([]),
      ],
    },
    {
      rule: 'An expense id already used answers 409 to its owner and 404 to another user, and leaves the goal open',
      steps: [
        ...start,
        {
          method: 'POST',
          path: '/transactions',
          body: {
            id: '@new:expense',
            toAccountId: '@account',
            transactionAmount: '1.00',
            category: 'OTHER',
            occurredAt: '@today',
          },
          status: 201,
        },
        complete({ expense: expense() }, 409),
        completed([]),
        ...[...start, complete({ expense: expense() }, 404), completed([])].map(
          (step): Step => ({ ...step, user: 'other' }),
        ),
      ],
    },
    badCompletion("An expense above the bucket's balance", {
      expense: expense({ amount: '600.01' }),
    }),
    badCompletion('Completing in the future', { completedOn: '@today+1' }),
    badCompletion('Completing without a date', { completedOn: null }),
    badCompletion('An expense of zero', {
      expense: expense({ amount: '0.00' }),
    }),
    badCompletion('An expense with a third decimal', {
      expense: expense({ amount: '1.001' }),
    }),
    badCompletion('An expense with a description over 255', {
      expense: expense({ description: 'x'.repeat(256) }),
    }),
    {
      rule: 'Archiving a bucket keeps its completed goals listed; none of its goals can be completed or reopened',
      steps: [
        account('Main', '1000.00'),
        bucket('Trip'),
        { ...goal, capture: { open: 'id' } },
        goal,
        complete({}),
        { method: 'DELETE', path: '/buckets/@bucket', status: 204 },
        completed([{ id: '@goal', bucketName: 'Trip', bucketArchived: true }]),
        reopen(409, '', says('Bucket is archived')),
        {
          ...complete({}, 409, says('Bucket is archived')),
          path: '/goals/@open/completion',
        },
      ],
    },
    {
      rule: 'Reopening reverses the expense on the given date, clears the completion and raises the version by one',
      steps: [
        ...start,
        complete({ completedOn: '@today-3', expense: expense() }),
        reopen(204, '?on=@today-1'),
        completed([]),
        snapshot({
          buckets: [{ id: '@bucket', currentAmount: '600.00' }],
          goals: [
            {
              id: '@goal',
              version: 2,
              completedOn: null,
              spentTransactionId: null,
            },
          ],
          transactions: [
            { id: '@new:expense', reversalOf: null },
            {
              reversalOf: '@new:expense',
              occurredAt: '@today-1',
              transactionAmount: '500.00',
            },
          ],
        }),
      ],
    },
    {
      rule: 'Reopening without a date reverses the expense today, and reopening again answers 204 and changes nothing',
      steps: [
        ...start,
        complete({ completedOn: '@today-3', expense: expense() }),
        { ...reopen(), times: 2 },
        snapshot({
          buckets: [{ id: '@bucket', currentAmount: '600.00' }],
          goals: [{ id: '@goal', version: 2 }],
          transactions: [
            { id: '@new:expense' },
            { reversalOf: '@new:expense', occurredAt: '@today' },
          ],
        }),
      ],
    },
    {
      rule: 'An expense reversed from the history leaves the goal completed with nothing spent, and reopening does not reverse it twice',
      steps: [
        ...start,
        complete({ expense: expense() }),
        {
          method: 'POST',
          path: '/transactions/@new:expense/reversal',
          status: 201,
        },
        completed([{ id: '@goal', spentAmount: null }]),
        reopen(),
        completed([]),
        snapshot({
          buckets: [{ id: '@bucket', currentAmount: '600.00' }],
          transactions: '@items:2',
        }),
      ],
    },
    {
      rule: 'A reopened goal can be completed again with a new expense',
      steps: [
        ...start,
        complete({ expense: expense() }),
        reopen(),
        complete({ expense: expense({ id: '@new:again' }) }, 201, {
          spentTransactionId: '@new:again',
        }),
        snapshot({
          buckets: [{ id: '@bucket', currentAmount: '100.00' }],
          goals: [{ id: '@goal', version: 3 }],
        }),
      ],
    },
    {
      rule: 'Reopening in the future answers 400 and leaves the goal completed',
      steps: [
        ...start,
        complete({ expense: expense() }),
        reopen(400, '?on=@today+1'),
        completed([{ id: '@goal', spentAmount: 500 }]),
      ],
    },
    {
      rule: "Reopening a missing goal, or another user's, answers 404",
      steps: [
        ...start,
        complete({}),
        {
          ...reopen(404, '', noGoal),
          path: '/goals/@new:missing/completion',
        },
        { ...reopen(404, '', noGoal), user: 'other' },
        completed([{ id: '@goal' }]),
      ],
    },
    {
      // Only an empty bucket can move, so the expense takes all of it.
      rule: 'Reopening after the bucket moved to another account answers 409 and leaves the goal completed',
      steps: [
        ...start,
        complete({ expense: expense({ amount: '600.00' }) }),
        { ...account('Second'), capture: { second: 'id' } },
        {
          method: 'PATCH',
          path: '/buckets/@bucket',
          body: { accountId: '@second' },
          status: 200,
        },
        reopen(409),
        completed([{ id: '@goal', spentAmount: 600 }]),
      ],
    },
    {
      rule: 'A photo is added to any goal, read back with its bytes, and only named by the snapshot',
      steps: [
        ...start,
        photo('@new:photo', 201, PHOTO, {
          id: '@new:photo',
          goalId: '@goal',
          createdAt: '@present',
        }),
        onPhoto('GET', 200, {
          id: '@new:photo',
          goalId: '@goal',
          createdAt: '@present',
          data: PHOTO,
        }),
        snapshot({
          goals: [{ id: '@goal', version: 0 }],
          goalPhotos: [
            {
              id: '@new:photo',
              goalId: '@goal',
              createdAt: '@present',
              data: undefined,
            },
          ],
        }),
      ],
    },
    {
      rule: "A photo's id is optional",
      steps: [
        ...start,
        {
          method: 'POST',
          path: '/goals/@goal/photos',
          body: { data: PHOTO },
          status: 201,
          returns: { id: '@present', goalId: '@goal' },
        },
      ],
    },
    {
      rule: 'A photo sent again with the same id and bytes answers 200 and is kept once; other bytes answer 409',
      steps: [
        ...start,
        photo('@new:photo'),
        photo('@new:photo', 200, PHOTO, { id: '@new:photo' }),
        photo('@new:photo', 409, jpeg(4, 2)),
        snapshot({ goalPhotos: [{ id: '@new:photo' }] }),
      ],
    },
    {
      rule: 'A photo of 1 048 576 bytes is taken; one byte more, no bytes, or no JPEG answers 400',
      steps: [
        ...start,
        photo('@new:largest', 201, jpeg(LIMIT)),
        photo('@new:larger', 400, jpeg(LIMIT + 1)),
        photo('@new:png', 400, Buffer.from('\x89PNG').toString('base64')),
        photo('@new:empty', 400, ''),
        snapshot({ goalPhotos: [{ id: '@new:largest' }] }),
      ],
    },
    {
      rule: 'An 11th photo answers 409, while the 10th sent again still answers 200',
      steps: [
        ...start,
        ...Array.from({ length: 10 }, (_, index) => photo(`@new:p${index}`)),
        photo('@new:p9', 200),
        photo('@new:p10', 409, PHOTO, says('Goal already has 10 photos')),
        snapshot({ goalPhotos: '@items:10' }),
      ],
    },
    {
      rule: 'Deleting a photo answers 204, and 404 once it is gone',
      steps: [
        ...start,
        photo('@new:photo'),
        onPhoto('DELETE', 204),
        onPhoto('DELETE', 404, noPhoto),
        onPhoto('GET', 404, noPhoto),
        snapshot({ goalPhotos: [] }),
      ],
    },
    {
      rule: "Photos of a missing goal, another goal's or another user's answer 404",
      steps: [
        ...start,
        photo('@new:photo'),
        {
          ...photo('@new:lost', 404, PHOTO, noGoal),
          path: '/goals/@new:missing/photos',
        },
        { ...photo('@new:theirs', 404, PHOTO, noGoal), user: 'other' },
        { ...onPhoto('GET', 404), user: 'other' },
        { ...onPhoto('DELETE', 404), user: 'other' },
        { ...goal, capture: { second: 'id' } },
        {
          ...onPhoto('GET', 404, noPhoto),
          path: '/goals/@second/photos/@new:photo',
        },
        {
          ...onPhoto('DELETE', 404, noPhoto),
          path: '/goals/@second/photos/@new:photo',
        },
        snapshot({ goalPhotos: [{ id: '@new:photo', goalId: '@goal' }] }),
      ],
    },
    {
      rule: 'A reopened goal keeps its photos',
      steps: [
        ...start,
        complete({ expense: expense() }),
        photo('@new:photo'),
        reopen(),
        snapshot({ goalPhotos: [{ id: '@new:photo', goalId: '@goal' }] }),
      ],
    },
    {
      rule: 'Deleting a completed goal removes its photos and leaves the expense',
      steps: [
        ...start,
        complete({ expense: expense() }),
        photo('@new:photo'),
        { method: 'DELETE', path: '/goals/@goal', status: 204 },
        completed([]),
        snapshot({
          buckets: [{ id: '@bucket', currentAmount: '100.00' }],
          goals: [],
          goalPhotos: [],
          transactions: [{ id: '@new:expense' }],
        }),
      ],
    },
  ],
} satisfies Area;
