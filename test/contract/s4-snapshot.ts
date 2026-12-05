import { account, bucket, weeklySince, type Area, type Step } from './format';

/*
 * S4. The app keeps a full copy of the user's data and refreshes it with one
 * call, GET /v1/snapshot. Amounts in the snapshot are text ("1100.00"), so no
 * cent is lost to floating point; versions are those of S3.
 *
 * Requests may carry X-Device-Id (a UUID). Movements recorded by such a
 * request keep it, and the history says which device recorded each one.
 */

const movement = (amount: string, headers?: Record<string, string>): Step => ({
  method: 'POST',
  path: '/transactions',
  headers,
  body: {
    toAccountId: '@account',
    transactionAmount: amount,
    category: 'OTHER',
    occurredAt: '@today',
  },
  status: 201,
});

export default {
  item: 'S4',
  title:
    "one call returns all of the user's data, and rows say which device made them",
  tests: [
    {
      rule: 'GET /v1/snapshot returns every record of the user, archived buckets and skips included, with versions and amounts as text',
      steps: [
        {
          method: 'POST',
          path: '/accounts',
          body: {
            name: 'Broker',
            type: 'INVESTMENT',
            currentAmount: '1000.00',
          },
          status: 201,
          capture: { account: 'id' },
        },
        bucket('Car'),
        { ...bucket('Old'), capture: { old: 'id' } },
        { method: 'DELETE', path: '/buckets/@old', status: 204 },
        {
          method: 'POST',
          path: '/goals',
          body: { bucketId: '@bucket', goalAmount: '500.00' },
          status: 201,
          capture: { goal: 'id' },
        },
        { ...movement('100.00'), capture: { salary: 'id' } },
        {
          method: 'POST',
          path: '/accounts/@account/valuations',
          body: { value: '1200.00', valuedAt: '@today' },
          status: 201,
          capture: { valuation: 'id' },
        },
        weeklySince(7),
        { method: 'POST', path: '/v1/recurring/@recurring/skip', status: 204 },
        {
          method: 'GET',
          path: '/v1/snapshot',
          status: 200,
          returns: {
            accounts: [
              {
                id: '@account',
                name: 'Broker',
                type: 'INVESTMENT',
                currentAmount: '1100.00',
                version: '@present',
              },
            ],
            buckets: [
              {
                id: '@bucket',
                accountId: '@account',
                name: 'Car',
                currentAmount: '0.00',
                archived: false,
                version: '@present',
              },
              { id: '@old', archived: true, version: '@present' },
            ],
            goals: [
              {
                id: '@goal',
                bucketId: '@bucket',
                goalAmount: '500.00',
                version: '@present',
              },
            ],
            transactions: [
              {
                id: '@salary',
                transactionAmount: '100.00',
                occurredAt: '@today',
              },
            ],
            valuations: [
              {
                id: '@valuation',
                accountId: '@account',
                value: '1200.00',
                valuedAt: '@today',
              },
            ],
            recurring: [
              {
                id: '@recurring',
                transactionAmount: '10.00',
                nextOn: '@today',
                version: '@present',
              },
            ],
            skips: [{ recurringId: '@recurring', occurrenceOn: '@today-7' }],
          },
        },
      ],
    },
    {
      rule: 'GET /transactions says which device recorded each movement, as deviceId',
      steps: [
        account(),
        {
          ...movement('100.00', { 'X-Device-Id': '@new:phone' }),
          capture: { salary: 'id' },
        },
        {
          method: 'GET',
          path: '/transactions',
          status: 200,
          returns: {
            content: [{ transactionId: '@salary', deviceId: '@new:phone' }],
          },
        },
      ],
    },
    {
      rule: 'The snapshot says which device recorded each movement, and null when the request named none',
      steps: [
        account(),
        {
          ...movement('100.00', { 'X-Device-Id': '@new:phone' }),
          capture: { fromPhone: 'id' },
        },
        { ...movement('50.00'), capture: { fromOldApp: 'id' } },
        {
          method: 'GET',
          path: '/v1/snapshot',
          status: 200,
          returns: {
            transactions: [
              { id: '@fromPhone', deviceId: '@new:phone' },
              { id: '@fromOldApp', deviceId: null },
            ],
          },
        },
      ],
    },
    {
      // The time is measured here, from sending the request to having read
      // the whole answer, so it bounds the service's time from above. The
      // first call warms the service up.
      rule: 'The snapshot of a user with 5 000 movements answers within 500 ms',
      steps: [
        { method: 'GET', path: '/v1/snapshot', status: 200 },
        account(),
        { ...movement('1.00'), times: 5000 },
        { method: 'GET', path: '/v1/snapshot', status: 200 },
        {
          method: 'GET',
          path: '/v1/snapshot',
          status: 200,
          withinMs: 500,
          returns: { transactions: '@items:5000' },
        },
      ],
    },
    {
      rule: 'A movement recorded without X-Device-Id is listed as before',
      asToday: true,
      steps: [
        account(),
        { ...movement('100.00'), capture: { salary: 'id' } },
        {
          method: 'GET',
          path: '/transactions',
          status: 200,
          returns: {
            content: [
              {
                transactionId: '@salary',
                transactionAmount: 100,
                occurredAt: '@today',
              },
            ],
          },
        },
      ],
    },
  ],
} satisfies Area;
