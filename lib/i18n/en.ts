// The app's copy in English, the default language. lib/i18n/pt.ts must hold
// the same keys: the compiler checks it against this file. Amounts and dates
// arrive already formatted; a function here only places them in a sentence.

// 1st, 2nd, 3rd, 4th … 11th, 12th, 13th … 21st.
const ordinal = (n: number) => {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${suffix}`;
};

export const en = {
  errors: {
    signedOut: 'Your session has ended. Sign in again to continue.',
    cannotReach: (what: string) => `Could not reach ${what}.`,
    cspHint: (origin: string) =>
      `If the app runs from the Docker image, also check that CSP_CONNECT_SRC includes ${origin}.`,
    serverCheck:
      'Check the address and that the server accepts this origin (CORS_ALLOWED_ORIGINS).',
    identityProvider: 'the identity provider',
    providerCheck:
      'Check your network connection and that the provider accepts this origin.',
    providerStatus: (status: number) =>
      `The identity provider answered ${status} when asked for its configuration.`,
    serverMoved: 'The server address changed in the meantime. Try again.',
    loginCancelled: 'Sign-in was cancelled.',
    noCode: 'The identity provider did not return an access code.',
    renewFailed: 'Could not renew your session. Check your network connection.',
    invalidAddress: 'Invalid server address.',
    httpsOnly:
      'The address must use https (http is only accepted for localhost).',
    noLogin:
      'This server has no app login configured: set OIDC_PUBLIC_CLIENT_ID in wealth-service.',
    addressFirst: 'Enter the server address first.',
    configStatus: (status: number) =>
      `The server answered ${status} when asked for its login configuration.`,
    badConfig: 'The server returned an invalid login configuration.',
    badIssuer: 'The server named an invalid identity provider.',
    issuerHttps:
      'The identity provider the server names must use https (http is only accepted for localhost).',
    tokenRefusedAtLogin:
      "The server refused the identity provider's token. Check that the public client's tokens carry the audience set in OIDC_AUDIENCE and the openid scope.",
    requestFailed: (status: number) => `The request failed (${status}).`,
    // Said when the server gives no detail of its own.
    status: {
      400: 'Check the details and try again.',
      401: 'Your session has ended. Sign in again to continue.',
      404: 'Record not found.',
      409: 'This conflicts with the current state. Refresh and try again.',
      502: 'Could not reach wealth-service. Check that it is running.',
    },
    // Field names of validation errors, as the person knows them.
    fields: {
      transactionAmount: 'Amount',
      occurredAt: 'Date',
      category: 'Category',
      description: 'Note',
      name: 'Name',
      currentAmount: 'Balance',
      goalAmount: 'Goal',
      goalObjective: 'Goal date',
      accountId: 'Account',
      value: 'Value',
      valuedAt: 'Date',
      type: 'Type',
      frequency: 'Frequency',
      day: 'Day',
      startsOn: 'Start',
      endsOn: 'End',
      mode: 'Mode',
    },
  },
  notices: {
    saved: 'Saved',
    pullToRefresh: (done: string) =>
      `${done}. Pull down to refresh the balances.`,
    movementRecorded: 'Transaction recorded',
    movementReversed: 'Transaction reversed',
    reverseMoved:
      'A bucket in this transaction has moved to another account since, so it can no longer be reversed.',
    accountCreated: 'Account created',
    accountUpdated: 'Account updated',
    valueRecorded: 'Value recorded',
    bucketCreated: 'Bucket created',
    accountGone: 'That account no longer exists. Refresh and pick another.',
    bucketMoved: 'Bucket moved to another account',
    bucketUpdated: 'Bucket updated',
    onlyEmptyMoves:
      'Only an empty bucket can move to another account. Take its money out first (Move or Spend), then change the account.',
    bucketArchived: 'Bucket archived',
    goalCreated: 'Goal created',
    goalUpdated: 'Goal updated',
    goalRemoved: 'Goal removed',
    recurringCreated: 'Recurring transaction created',
    recurringUpdated: 'Recurring transaction updated',
    recurringDeleted: 'Recurring transaction deleted',
    occurrenceSkipped: 'Occurrence skipped',
  },
  notifications: {
    channelName: 'Reminders',
    channelDescription: 'Reminders to record values and follow your goals.',
    valuationTitle: 'Time to update your investments',
    valuationBody: 'Record what your investment accounts are worth today.',
    goalFallbackName: 'your goal',
    goalTitle: (days: number, name: string) => `${days} days to go for ${name}`,
    goalBody: (left: string, target: string) =>
      `You still need ${left} to reach ${target}.`,
    pushNotConfigured: 'Push notifications are not set up yet.',
    pushDenied: 'No permission for notifications.',
  },
  accountTypes: {
    SAVINGS: { label: 'Savings', hint: 'Banks, deposits, current accounts.' },
    INVESTMENT: {
      label: 'Investment',
      hint: 'Brokers, funds, shares. You can record what it is worth.',
    },
  },
  categories: {
    OTHER: 'Other',
    HOUSE: 'Home',
    EMERGENCY: 'Emergency',
    CAR: 'Car',
    INVESTMENT: 'Investment',
  },
  effects: {
    INCOME: 'Income',
    EXPENSE: 'Expense',
    TRANSFER: 'Transfer',
    ALLOCATE: 'Allocation',
    DEALLOCATE: 'Deallocation',
    REALLOCATE: 'Reallocation',
  },
  movement: {
    noAccount: 'Add an account first.',
    transferNeedsMore: 'You need another account or a bucket to transfer.',
    allocateNeedsBucket: 'Create a bucket first so you can give it money.',
    missingAmount: 'Enter the amount',
    missingFrom: 'Choose where it comes from',
    missingTo: 'Choose where it goes',
    missingPlace: 'Choose an account or bucket',
    sameSides: 'From and to are the same',
    onlyHas: (name: string, amount: string) => `${name} only has ${amount}`,
    outside: 'outside',
    theAmount: 'The amount',
    pickSides: 'Choose where the money comes from and where it goes.',
    incomeToBucket: (value: string, account: string, bucket: string) =>
      `${value} comes into ${account} and is set aside for ${bucket}. Your total goes up.`,
    income: (value: string, to: string) =>
      `${value} comes into ${to}. Your total goes up.`,
    expenseFromBucket: (value: string, account: string, bucket: string) =>
      `${value} leaves ${account}, paid from ${bucket}. Your total goes down.`,
    expense: (value: string, from: string) =>
      `${value} leaves ${from}. Your total goes down.`,
    transfer: (value: string, from: string, to: string) =>
      `${value} moves from ${from} to ${to}. Your total stays the same.`,
    allocate: (value: string, from: string, to: string) =>
      `${value} from ${from} is set aside for ${to}. The account balance does not change.`,
    deallocate: (value: string, from: string, to: string) =>
      `${value} leaves ${from} and is free again in ${to}. The account balance does not change.`,
    reallocate: (value: string, from: string, to: string, account: string) =>
      `${value} moves from ${from} to ${to}, within ${account}. The account balance does not change.`,
  },
  goals: {
    noGoal: 'No goal',
    goalReached: 'Goal reached',
    goalsReached: 'Goals reached',
    left: (amount: string) => `${amount} to go`,
  },
  history: {
    today: 'Today',
    yesterday: 'Yesterday',
  },
  recurring: {
    unknownAccount: 'Account',
    archivedBucket: 'Archived bucket',
    frequencies: { WEEKLY: 'Weekly', MONTHLY: 'Monthly', YEARLY: 'Yearly' },
    // 1 = Monday … 7 = Sunday, as the API counts them. `on` is for sentences.
    weekdays: [
      { short: 'Mon', long: 'Monday', on: 'on Mondays' },
      { short: 'Tue', long: 'Tuesday', on: 'on Tuesdays' },
      { short: 'Wed', long: 'Wednesday', on: 'on Wednesdays' },
      { short: 'Thu', long: 'Thursday', on: 'on Thursdays' },
      { short: 'Fri', long: 'Friday', on: 'on Fridays' },
      { short: 'Sat', long: 'Saturday', on: 'on Saturdays' },
      { short: 'Sun', long: 'Sunday', on: 'on Sundays' },
    ],
    everyWeek: (on: string) => `Every week, ${on}`,
    everyMonth: (day: number) => `Every month, on the ${ordinal(day)}`,
    everyMonthLast: 'On the last day of every month',
    everyYear: (day: number, month: string) => `Every year, on ${day} ${month}`,
    weekly: (on: string) => `Weekly, ${on}`,
    monthly: (day: number) => `Monthly, on the ${ordinal(day)}`,
    monthlyLast: 'Monthly, last day',
    yearly: (day: number, month: string) => `Yearly, ${day} ${month}`,
    today: 'today',
    yesterday: 'yesterday',
    daysAgo: (days: number) => `${days} days ago`,
    tomorrow: 'tomorrow',
    inDays: (days: number) => `in ${days} days`,
    onDay: (day: string) => `on ${day}`,
    notDueYet: (day: string) => `The next occurrence is not until ${day}.`,
    alreadyHandled:
      'This occurrence was already handled on another device. The list has been refreshed.',
    changedMeanwhile:
      'This recurring transaction was changed on another device in the meantime. The data has been refreshed: review it and try again.',
    busy: 'The account or bucket was busy with another transaction. Try again.',
    checkDetails: 'Check the details',
    // wealth-service's own words, as the app says them.
    known: {
      'Give an account or a bucket, not both':
        'On each side, choose an account or a bucket, not both.',
      'A recurring needs an origin or a destination':
        'Choose at least one account or bucket, where it comes from or where it goes.',
      'Origin and destination are the same': 'From and to are the same.',
      'day must be between 1 and 7 for WEEKLY':
        'For a weekly recurring transaction, the day is Monday to Sunday.',
      'endsOn must not be before startsOn':
        'The end cannot be before the start.',
      'Account not found':
        'That account no longer exists. Refresh and pick another.',
      'Bucket not found':
        'That bucket no longer exists or was archived. Refresh and pick another.',
      'Recurring not found': 'This recurring transaction no longer exists.',
      'This recurring is recorded automatically':
        'This recurring transaction is automatic: it cannot be confirmed or skipped.',
      'This recurring has finished': 'This recurring transaction has finished.',
    },
  },
};
