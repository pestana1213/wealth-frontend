import { account, weeklySince, type Area } from './format';

/*
 * S2. A change made offline is sent when the server is back, maybe days
 * later. The day it applies to travels with it instead of being the server's
 * today: "occurredAt" on a reversal, "occurrenceOn" on a confirm or skip,
 * "asOf" on a schedule change. Without them, the server's today, as now.
 *
 * weeklySince(7) is a weekly CONFIRM recurring with occurrences due on
 * @today-7 and @today.
 */

export default {
  item: 'S2',
  title: 'replayed actions carry their own date',
  tests: [
    {
      rule: 'A reversal with occurredAt is dated on that day',
      steps: [
        account(),
        {
          method: 'POST',
          path: '/transactions',
          body: {
            toAccountId: '@account',
            transactionAmount: '100.00',
            category: 'OTHER',
            occurredAt: '@today-3',
          },
          status: 201,
          capture: { salary: 'id' },
        },
        {
          method: 'POST',
          path: '/transactions/@salary/reversal',
          body: { occurredAt: '@today-2' },
          status: 201,
          returns: { reversalOf: '@salary', occurredAt: '@today-2' },
        },
      ],
    },
    {
      rule: 'A reversal without occurredAt is dated today',
      asToday: true,
      steps: [
        account(),
        {
          method: 'POST',
          path: '/transactions',
          body: {
            toAccountId: '@account',
            transactionAmount: '100.00',
            category: 'OTHER',
            occurredAt: '@today-3',
          },
          status: 201,
          capture: { salary: 'id' },
        },
        {
          method: 'POST',
          path: '/transactions/@salary/reversal',
          status: 201,
          returns: { reversalOf: '@salary', occurredAt: '@today' },
        },
      ],
    },
    {
      rule: 'Confirming an occurrence already confirmed answers 200 with the transaction recorded the first time, and records nothing more',
      steps: [
        account(),
        weeklySince(7),
        {
          method: 'POST',
          path: '/v1/recurring/@recurring/confirm',
          body: { occurrenceOn: '@today-7' },
          status: 201,
          returns: { occurredAt: '@today-7' },
          capture: { first: 'id' },
        },
        {
          method: 'POST',
          path: '/v1/recurring/@recurring/confirm',
          body: { occurrenceOn: '@today-7' },
          status: 200,
          returns: { id: '@first', occurredAt: '@today-7' },
        },
        {
          method: 'GET',
          path: '/v1/recurring/due',
          status: 200,
          returns: [{ recurringId: '@recurring', dueOn: '@today' }],
        },
      ],
    },
    {
      rule: 'Confirming a day that is not an occurrence of the schedule answers 400',
      steps: [
        account(),
        weeklySince(7),
        {
          method: 'POST',
          path: '/v1/recurring/@recurring/confirm',
          body: { occurrenceOn: '@today-3' },
          status: 400,
        },
      ],
    },
    {
      rule: 'Confirming an occurrence that is not due yet answers 400',
      steps: [
        account(),
        weeklySince(7),
        {
          method: 'POST',
          path: '/v1/recurring/@recurring/confirm',
          body: { occurrenceOn: '@today+7' },
          status: 400,
        },
      ],
    },
    {
      rule: 'A confirm without occurrenceOn records the oldest due occurrence',
      asToday: true,
      steps: [
        account(),
        weeklySince(7),
        {
          method: 'POST',
          path: '/v1/recurring/@recurring/confirm',
          status: 201,
          returns: { occurredAt: '@today-7' },
        },
      ],
    },
    {
      rule: 'Skipping an occurrence already skipped answers 200 and skips nothing more',
      steps: [
        account(),
        weeklySince(7),
        {
          method: 'POST',
          path: '/v1/recurring/@recurring/skip',
          body: { occurrenceOn: '@today-7' },
          status: 204,
        },
        {
          method: 'POST',
          path: '/v1/recurring/@recurring/skip',
          body: { occurrenceOn: '@today-7' },
          status: 200,
        },
        {
          method: 'GET',
          path: '/v1/recurring/due',
          status: 200,
          returns: [{ recurringId: '@recurring', dueOn: '@today' }],
        },
      ],
    },
    {
      rule: 'Skipping a day that is not an occurrence of the schedule answers 400',
      steps: [
        account(),
        weeklySince(7),
        {
          method: 'POST',
          path: '/v1/recurring/@recurring/skip',
          body: { occurrenceOn: '@today-3' },
          status: 400,
        },
      ],
    },
    {
      rule: 'Skipping an occurrence that is not due yet answers 400',
      steps: [
        account(),
        weeklySince(7),
        {
          method: 'POST',
          path: '/v1/recurring/@recurring/skip',
          body: { occurrenceOn: '@today+7' },
          status: 400,
        },
      ],
    },
    {
      rule: 'A skip without occurrenceOn skips the oldest due occurrence',
      asToday: true,
      steps: [
        account(),
        weeklySince(7),
        { method: 'POST', path: '/v1/recurring/@recurring/skip', status: 204 },
        {
          method: 'GET',
          path: '/v1/recurring/due',
          status: 200,
          returns: [{ recurringId: '@recurring', dueOn: '@today' }],
        },
      ],
    },
    {
      // Occurrences on @today-14, -7 and today are pending. Moved to the
      // weekday of @today-3 as of @today-5, the next one is @today-3; counted
      // from today it would be @today+4.
      rule: 'A schedule change with asOf counts the next occurrence from that day',
      steps: [
        account(),
        weeklySince(14),
        {
          method: 'PATCH',
          path: '/v1/recurring/@recurring',
          body: { day: '@weekday-3', asOf: '@today-5' },
          status: 200,
          returns: { nextOn: '@today-3' },
        },
      ],
    },
    {
      rule: 'A schedule change without asOf counts the next occurrence from today',
      asToday: true,
      steps: [
        account(),
        weeklySince(14),
        {
          method: 'PATCH',
          path: '/v1/recurring/@recurring',
          body: { day: '@weekday-3' },
          status: 200,
          returns: { nextOn: '@today+4' },
        },
      ],
    },
  ],
} satisfies Area;
