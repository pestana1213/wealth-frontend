import { account, weeklySince, type Area } from './format';

/*
 * S5. In server mode only the server records AUTO recurrings: every
 * occurrence due up to today, once, in date order. One the ledger refuses
 * (a bucket without the money) stays pending and is listed as due with the
 * reason.
 *
 * The job runs daily and at startup, which a test cannot wait for. So these
 * tests need the service to run the job every few seconds while they run, and
 * wait up to CONTRACT_WAIT_SECONDS (30 by default) for its result. The
 * README names the setting that shortens the schedule.
 *
 * weeklySince(14) is a weekly recurring with occurrences due on @today-14,
 * @today-7 and @today.
 */

export default {
  item: 'S5',
  title: 'the server records AUTO recurrings',
  needs: 'the service runs its AUTO job every few seconds',
  tests: [
    {
      rule: 'AUTO occurrences due up to today are recorded once each, on their own dates',
      steps: [
        account(),
        weeklySince(14, { mode: 'AUTO' }),
        {
          eventually: true,
          method: 'GET',
          path: '/transactions',
          status: 200,
          returns: {
            content: [
              { occurredAt: '@today-14' },
              { occurredAt: '@today-7' },
              { occurredAt: '@today' },
            ],
          },
        },
        // Later runs of the job record nothing more.
        {
          waitSeconds: 10,
          method: 'GET',
          path: '/transactions',
          status: 200,
          returns: { totalElements: 3 },
        },
        {
          method: 'GET',
          path: '/v1/recurring',
          status: 200,
          returns: [{ id: '@recurring', nextOn: '@today+7' }],
        },
        {
          method: 'GET',
          path: '/dashboard',
          status: 200,
          returns: { accounts: [{ id: '@account', currentAmount: 30 }] },
        },
      ],
    },
    {
      // The bucket holds 100.00 and each occurrence takes 50.00, so only two
      // of the three fit. In date order those are @today-14 and @today-7, and
      // the one left pending is today's.
      rule: 'AUTO occurrences are recorded in date order, and one the ledger refuses stays pending and is listed as due with the reason',
      steps: [
        account('Main', '500.00'),
        {
          method: 'POST',
          path: '/buckets',
          body: { accountId: '@account', name: 'Car', currentAmount: '100.00' },
          status: 201,
          capture: { bucket: 'id' },
        },
        weeklySince(14, {
          name: 'Insurance',
          toAccountId: null,
          fromBucketId: '@bucket',
          transactionAmount: '50.00',
          mode: 'AUTO',
        }),
        {
          eventually: true,
          method: 'GET',
          path: '/v1/recurring/due',
          status: 200,
          returns: [
            { recurringId: '@recurring', dueOn: '@today', reason: '@present' },
          ],
        },
        {
          method: 'GET',
          path: '/transactions',
          status: 200,
          returns: {
            content: [{ occurredAt: '@today-14' }, { occurredAt: '@today-7' }],
          },
        },
      ],
    },
    {
      rule: 'The job leaves CONFIRM occurrences for the user to confirm',
      asToday: true,
      steps: [
        account(),
        weeklySince(14),
        {
          waitSeconds: 10,
          method: 'GET',
          path: '/v1/recurring/due',
          status: 200,
          returns: [
            { recurringId: '@recurring', dueOn: '@today-14' },
            { recurringId: '@recurring', dueOn: '@today-7' },
            { recurringId: '@recurring', dueOn: '@today' },
          ],
        },
        {
          method: 'GET',
          path: '/transactions',
          status: 200,
          returns: { content: [] },
        },
      ],
    },
  ],
} satisfies Area;
