/*
 * The wealth-service contract for offline sync (plan 3, S1-S5), for spent
 * goals (S6), for categories (S12) and for holdings (S13), written as data.
 * Each file s1-…ts, s2-…ts and so on is one area.
 * An area is a list of tests, and a test is a list of HTTP requests sent in
 * order, each with the answer it must get. A test stops at the first answer
 * that differs.
 *
 * Every test signs in as a new user (and a second one when a step says
 * `user: 'other'`), so it starts with no data.
 *
 * Text anywhere in a step may hold references, replaced before sending:
 * - "@today", "@today-3", "@today+7": a date counted from today, yyyy-mm-dd,
 *   in this machine's time zone (the service's, when both run here);
 * - "@weekday", "@weekday-3": the ISO day of the week of that date
 *   (1 = Monday), as a number;
 * - "@new:phone": a UUIDv7 made by the test, as the app makes ids. The same
 *   name gives the same id for the whole test;
 * - "@account": a value an earlier step captured under that name.
 * A reference can sit inside text, as in "/accounts/@account/valuations".
 *
 * In `returns`:
 * - fields left out are not checked;
 * - a list must hold exactly the items given, in any order;
 * - "@present" is any value but null;
 * - "@items:5000" is a list of 5000 items.
 */

export type Step = {
  // Who sends it: the test's user, or a second user who owns nothing of the
  // first one's.
  user?: 'other';
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  headers?: Record<string, string>;
  body?: unknown;
  // The status the answer must have.
  status: number;
  // What the answer's body must hold.
  returns?: unknown;
  // Values to keep for later steps: name → field of the answer, with dots
  // for nested fields ("id", "content.0.transactionId").
  capture?: Record<string, string>;
  // Send it again, once a second, until the answer matches or the wait ends
  // (CONTRACT_WAIT_SECONDS, 30 by default). For work the service does on its
  // own time.
  eventually?: true;
  // Seconds to wait before sending.
  waitSeconds?: number;
  // Send it this many times, one after another, each with this status.
  times?: number;
  // The answer, body included, must arrive within this many milliseconds.
  withinMs?: number;
};

export type Test = {
  // The rule, in plain words. It is the test's name.
  rule: string;
  // The service already behaves this way and must keep doing so: the app
  // that is deployed today relies on it.
  asToday?: true;
  steps: Step[];
};

export type Area = {
  item: string; // the plan's item: "S1"…
  title: string;
  // What the service must be doing for this area's tests to mean anything.
  needs?: string;
  tests: Test[];
};

// Steps many tests start from.

export const account = (name = 'Main', currentAmount = '0.00'): Step => ({
  method: 'POST',
  path: '/accounts',
  body: { name, type: 'SAVINGS', currentAmount },
  status: 201,
  capture: { account: 'id' },
});

export const bucket = (name = 'Car', currentAmount = '0.00'): Step => ({
  method: 'POST',
  path: '/buckets',
  body: { accountId: '@account', name, currentAmount },
  status: 201,
  capture: { bucket: 'id' },
});

// A weekly recurring whose first occurrence was `daysAgo` days ago, so the
// occurrences on @today-daysAgo, … up to @today are due. Captured as
// @recurring.
export const weeklySince = (daysAgo: number, fields: object = {}): Step => ({
  method: 'POST',
  path: '/v1/recurring',
  body: {
    name: 'Salary',
    toAccountId: '@account',
    transactionAmount: '10.00',
    category: 'OTHER',
    frequency: 'WEEKLY',
    day: `@weekday-${daysAgo}`,
    startsOn: `@today-${daysAgo}`,
    endsOn: null,
    mode: 'CONFIRM',
    ...fields,
  },
  status: 201,
  capture: { recurring: 'id' },
});
