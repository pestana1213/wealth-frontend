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
    badSnapshot: 'The server sent data this app cannot read.',
    issuerHttps:
      'The identity provider the server names must use https (http is only accepted for localhost).',
    tokenRefusedAtLogin:
      "The server refused the identity provider's token. Check that the public client's tokens carry the audience set in OIDC_AUDIENCE and the openid scope.",
    // A photo waiting to be sent whose file is gone.
    photoGone: 'This photo is no longer on this device.',
    badPhoto: 'This file could not be opened as a photo. Choose another one.',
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
      completedOn: 'Date',
      'expense.amount': 'Amount',
      'expense.category': 'Category',
      accountId: 'Account',
      value: 'Value',
      valuedAt: 'Date',
      type: 'Type',
      frequency: 'Frequency',
      day: 'Day',
      startsOn: 'Start',
      endsOn: 'End',
      mode: 'Mode',
      assetClass: 'Class',
      lines: 'Assets',
    },
    // Why data kept on this device refused a change: the same refusals, for
    // the same reasons, as wealth-service.
    refused: {
      amount: 'Enter an amount with at most two decimals.',
      amountPositive: 'The amount must be more than zero.',
      amountNotNegative: 'The amount cannot be negative.',
      name: 'Enter a name.',
      tooLong: 'Keep it to 255 characters.',
      date: 'Enter a valid date.',
      futureDate: 'The date cannot be in the future.',
      category: 'Pick one of the categories.',
      accountType: 'Pick an account type.',
      assetClass: 'Pick an asset class.',
      id: 'That reference is not valid.',
      noSides: 'A transaction needs an origin or a destination.',
      sameSides: 'The origin and the destination are the same.',
      accountOrBucket: 'Each side is an account or a bucket, not both.',
      accountNotFound: 'Account not found.',
      bucketNotFound: 'Bucket not found.',
      goalNotFound: 'Goal not found.',
      goalCompleted: 'This goal is already marked as spent.',
      photoNotFound: 'Photo not found.',
      photoLimit: 'A goal can have at most 10 photos.',
      transactionNotFound: 'Transaction not found.',
      bucketBelowZero: 'A bucket cannot go below zero.',
      bucketElsewhere: 'The bucket is no longer in that account.',
      reversalOfReversal:
        'A reversal cannot be reversed. Record a new transaction instead.',
      alreadyReversed: 'This transaction was already reversed.',
      reversalBucketArchived:
        'A bucket in this transaction is archived, so it can no longer be reversed.',
      reversalBucketMoved:
        'A bucket in this transaction has moved to another account, so it can no longer be reversed.',
      bucketArchived: 'This bucket is archived.',
      archiveNotEmpty:
        'The bucket still holds money. Move it out before archiving the bucket.',
      moveNotEmpty:
        'The bucket still holds money. Move it out before changing its account.',
      valuationNotInvestment:
        'Values can only be recorded for investment accounts.',
      valuationExists: 'A value is already recorded for this date.',
      valuationNotFound: 'Value not found.',
      assetNotFound: 'Asset not found.',
      lines: 'The assets of this value are not valid.',
      linePositive: "Each asset's value must be more than zero.",
      lineTwice: 'Each asset can be there only once.',
      linesOverValue: 'The assets add up to more than the value.',
      frequency: 'Pick how often it repeats.',
      mode: 'Pick whether you confirm it or it is recorded automatically.',
      day: 'Pick a day of the month, from 1 to 31.',
      weekday:
        'For a weekly recurring transaction, the day is Monday to Sunday.',
      endsBeforeStart: 'The end cannot be before the start.',
      recurringNotFound: 'Recurring transaction not found.',
      recurringAuto:
        'This recurring transaction is automatic: it cannot be confirmed or skipped.',
      recurringFinished: 'This recurring transaction has finished.',
      recurringNotDue: 'Its next occurrence is not due yet.',
      version: 'That version reference is not valid.',
      clientIdTaken: 'This id already belongs to a different record.',
      notAnOccurrence: 'That date is not an occurrence of this schedule.',
      occurrenceNotDue: 'That occurrence is not due yet.',
      occurrenceHandled: 'That occurrence was already handled.',
      occurrenceOutOfOrder: 'Handle the oldest pending occurrence first.',
      occurrenceSkipped:
        'That occurrence was skipped, so it can no longer be confirmed.',
      occurrenceRecorded:
        'That occurrence was recorded, so it can no longer be skipped.',
    },
  },
  notices: {
    saved: 'Saved',
    pullToRefresh: (done: string) =>
      `${done}. Pull down to refresh the balances.`,
    movementRecorded: 'Transaction recorded',
    movementReversed: 'Transaction reversed',
    categoryChanged: 'Category changed',
    reverseMoved:
      'A bucket in this transaction has moved to another account since, so it can no longer be reversed.',
    accountCreated: 'Account created',
    accountUpdated: 'Account updated',
    valueRecorded: 'Value recorded',
    valueCorrected: 'Value corrected',
    assetUpdated: 'Asset updated',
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
    goalCompleted: 'Goal marked as spent',
    goalReopened: 'Goal reopened',
    photosAdded: (count: number) =>
      count === 1 ? 'Photo added' : `${count} photos added`,
    photoRemoved: 'Photo removed',
    recurringCreated: 'Recurring transaction created',
    recurringUpdated: 'Recurring transaction updated',
    recurringDeleted: 'Recurring transaction deleted',
    occurrenceSkipped: 'Occurrence skipped',
    // An automatic recurring the device could not record. Nobody can confirm
    // it by hand, so it waits for the next try.
    autoStuck: (name: string, due: string, reason: string) =>
      `“${name}”, due ${due}, was not recorded automatically. ${reason} It is tried again each time you open the app.`,
    autoStuckMany: (names: string) =>
      `These automatic transactions were not recorded: ${names}. They are tried again each time you open the app.`,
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
    HOUSE: 'Housing',
    EMERGENCY: 'Emergency',
    CAR: 'Car',
    INVESTMENT: 'Investment',
    SALARY: 'Salary',
    REFUND: 'Refund',
    SIDE_INCOME: 'Side income',
    UTILITIES: 'Utilities',
    HOUSEWARE: 'Household goods',
    GROCERIES: 'Groceries',
    RESTAURANTS: 'Restaurants',
    FUEL: 'Fuel',
    TRANSIT: 'Public transport',
    LEISURE: 'Entertainment',
    SUBSCRIPTIONS: 'Subscriptions',
    TRAVEL: 'Travel',
    CLOTHES: 'Clothes',
    HEALTH: 'Health',
    GIFTS: 'Gifts',
  },
  // What the Year screen adds categories up in (lib/categories.ts). None
  // shares its name with a category inside it.
  categoryGroups: {
    HOME: 'Home',
    FOOD: 'Food',
    TRANSPORT: 'Transport',
    LEISURE: 'Leisure',
    PERSONAL: 'Personal',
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
    // Under the "from" picker: what is wrong and what to do about it.
    bucketShort: (name: string, amount: string) =>
      `${name} only has ${amount}. Lower the amount or take it from somewhere else.`,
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
    // Which device recorded a movement, in server mode.
    thisDevice: 'This device',
    anotherDevice: 'Another device',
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
  common: {
    save: 'Save',
    saving: 'Saving…',
    cancel: 'Cancel',
    creating: 'Creating…',
    close: 'Close',
    retry: 'Try again',
    loading: 'Loading',
    today: 'Today',
    yesterday: 'Yesterday',
    otherDay: 'Another day',
    name: 'Name',
    amount: 'Amount',
    category: 'Category',
    note: 'Note',
    date: 'Date',
    type: 'Type',
    account: 'Account',
    route: 'Route',
    from: 'From',
    to: 'To',
    outside: 'Outside',
    newMoney: 'New money',
    spent: 'Spent',
    skip: 'Skip',
    skipping: 'Skipping…',
    confirm: 'Confirm',
    confirming: 'Confirming…',
    never: 'Never',
    noDate: 'no date',
    noRoute: 'No source or destination',
    transactionDate: 'Transaction date',
    toConfirm: (count: number) => `${count} to confirm`,
    toAllocate: (amount: string) => `${amount} unallocated`,
    bucketIn: (account: string) => `Bucket in ${account}`,
    recentTransactions: 'Recent transactions',
    addAccount: 'Add account',
    createBucket: 'Create bucket',
    recordTransaction: 'Record transaction',
    createRecurring: 'Create recurring transaction',
    newRecurring: 'New recurring transaction',
    nameRecurring: 'Name the recurring transaction',
    wantToSave: 'I want to save',
    byWhenOptional: 'By when (optional)',
  },
  tabs: {
    inicio: 'Home',
    contas: 'Accounts',
    finalidades: 'Buckets',
    historico: 'History',
  },
  shell: {
    signingIn: 'Signing in',
    settings: 'Settings',
    profileAndSettings: 'Profile and settings',
    hello: 'Hi,',
    welcome: 'there',
    refresh: 'Refresh',
    settingsAndSession: 'Settings and session',
    navigation: 'Navigation',
    recordOrCreate: 'Record or create',
    offline: 'Offline',
    offlineKept:
      'Your changes are kept on this device and sent when the server answers.',
    offlineWaiting: (count: number) =>
      `${count} ${count === 1 ? 'change is' : 'changes are'} waiting to be sent.`,
    offlineSince: (when: string) => `Showing your data as of ${when}.`,
    syncing: 'Syncing',
    // The header's connection indicator, read aloud.
    syncState: (state: string, waiting: number, refused: number) =>
      [
        state,
        waiting ? `${waiting} waiting` : '',
        refused ? `${refused} could not sync` : '',
      ]
        .filter(Boolean)
        .join(', '),
  },
  welcome: {
    hello: (name?: string) => (name ? `Hi, ${name}.` : 'Hi.'),
    failed: 'Something went wrong.',
    couldNotLoad: 'Could not load your accounts.',
    signOut: 'Sign out',
    signInTitle: 'Sign in to your account.',
    signInHint:
      'Enter the address of your wealth-service and sign in with your identity provider.',
    signingIn: 'Signing in…',
    signIn: 'Sign in',
  },
  // Where the data is kept: on this device, or on the person's own server.
  mode: {
    question: 'How do you want to keep your data?',
    hint: 'You can change this later in Settings.',
    local: 'On this device',
    localHint: 'Nothing leaves this device. No account or server needed.',
    server: 'On my server',
    serverHint: 'Connect to your own wealth-service and sign in.',
    localInstead: 'Keep my data on this device instead',
    data: 'Data',
    useServer: 'Use my server instead',
    useServerHint: 'Your data on this device stays here, untouched.',
    useLocal: 'Use this device instead',
    useLocalHint: 'Your server and its data stay as they are.',
    // Two tabs of the app in one browser: one at a time keeps the data.
    elsewhere: 'The app is open in another tab.',
    elsewhereHint:
      'Only one tab at a time can change your data, so nothing gets overwritten.',
    useHere: 'Use it here',
    // An AUTO recurring in local mode: the device records it, not a server.
    autoOnDevice:
      'Recorded automatically on its day, the next time you open the app. If it cannot be recorded, the app tells you.',
    autoOnServer:
      'Your server records it on its day, within the hour, with the app open or not. If it cannot be recorded, the app tells you.',
  },
  // Moving the data on this device into an empty account on a server.
  move: {
    offer: 'Move my data to my server',
    offerHint:
      'Sign in, see what will be sent, then send it. This device keeps its copy.',
    title: 'Move your data to your server',
    signInHint:
      'Sign in to the server account that should hold your data. It must be empty.',
    signIn: 'Sign in',
    checking: 'Checking your server…',
    preview: 'This will be sent to your server:',
    accounts: 'Accounts',
    buckets: 'Buckets',
    goals: 'Goals',
    completed: 'Achieved goals',
    photos: 'Photos',
    photosMissing: (count: number) =>
      `${count} ${count === 1 ? 'photo has' : 'photos have'} no file on this device any more and will not be sent.`,
    recurrings: 'Recurring transactions',
    movements: 'Transactions',
    assets: 'Assets',
    valuations: 'Valuations',
    dates: 'Dates',
    resumes: (done: number, total: number) =>
      `A move was started before: ${done} of ${total} steps are copied. It goes on from there.`,
    keep: 'The data on this device stays here, untouched.',
    start: 'Move my data',
    copying: (done: number, total: number) =>
      `Copying ${done} of ${total} changes…`,
    sending: (done: number, total: number) =>
      `Sending ${done} of ${total} changes…`,
    doNotClose:
      'Keep the app open. If it stops, start the move again: it goes on where it was.',
    done: 'Your data is on your server.',
    doneHint:
      'From now on the app uses your server. The data on this device stays here.',
    useServer: 'Use my server now',
    useAnyway: 'Use my server anyway',
    differs:
      'Everything was sent, but your server does not show the same data as this device:',
    tryAgain: 'Try again',
    cancel: 'Not now',
    interrupted:
      'Your server stopped answering. What was copied is kept: try again to go on.',
    refused: {
      notEmpty:
        'This server account already holds data. Your data can only move into an empty account: sign in with another one.',
      unbalanced:
        'Some balances on this device are not what their history adds up to, so they cannot be rebuilt on the server:',
      differs:
        'Your data could not be rebuilt on the server exactly as it is here:',
      refused: 'Your server refused part of your data:',
    },
  },
  backup: {
    title: 'Backup',
    export: 'Export a backup',
    lastExport: (date: string) => `Last backup on ${date}.`,
    neverExported: 'No backup yet.',
    import: 'Import a backup',
    importHint: 'Replaces everything on this device.',
    // The browser has not promised to keep the data (navigator.storage).
    notPersistent:
      'This browser may delete the data on this device when it runs short of space. Export a backup and keep it where you like.',
    contents: (accounts: number, movements: number) =>
      `${accounts} ${accounts === 1 ? 'account' : 'accounts'} and ${movements} ${movements === 1 ? 'transaction' : 'transactions'}`,
    holds: 'In the backup',
    dates: 'Dates',
    range: (from: string, to: string) => `${from} to ${to}`,
    exportedOn: 'Exported',
    replaceWarning:
      'Importing replaces all the data on this device with this backup. It cannot be undone.',
    replace: 'Replace my data',
    exported: 'Backup exported.',
    imported: 'Backup imported.',
    refused: {
      unreadable: 'This file is not a wealth backup: it could not be read.',
      notBackup: 'This file is not a wealth backup.',
      version:
        'This backup was made by another version of the app and cannot be read here.',
      damaged: 'This backup is damaged. Nothing was imported.',
    },
    importFailed: (detail: string) =>
      `The import failed and your data was not changed. ${detail}`,
    reminderTitle: 'Time for a backup',
    reminderNever:
      'Your data lives only on this device. Export a copy to keep it safe.',
    exportNow: 'Export',
    remindLater: 'Remind me in 30 days',
  },
  intro: {
    label: 'Introduction',
    skip: 'Skip',
    next: 'Next',
    start: 'Get started',
    allTitle: 'All your money in one place',
    allText:
      'See how much you have, where it is and what it is for. No spreadsheets.',
    accountsTitle: 'Accounts: where it is',
    accountsText:
      'A bank, a broker, a piggy bank. Each account keeps its balance and, if you invest, what it is worth today.',
    bucketsTitle: 'Buckets: what it is for',
    bucketsText:
      'Each account splits its money into buckets like Home or Emergency, and each bucket can have several goals. The total does not change, it just gets organised.',
    recurringTitle: 'Recurring: what repeats',
    recurringText:
      'Rent, salary, subscriptions. Add them once and, when the day comes, the app asks you to confirm or skip.',
    plusTitle: 'It all starts with +',
    plusText:
      'Type the amount, choose where it comes from and where it goes, save. Whether it is income, an expense, a transfer or an allocation, the app works it out.',
    // The sample figures on the slides, written as the language writes money.
    worth: ['€24,850', '.00'],
    gain: '▲ + €1,240 in the market',
    bank: 'Bank',
    bankAmount: '€8,200',
    broker: 'Broker',
    brokerAmount: '€16,400',
    piggy: 'Piggy bank',
    piggyAmount: '€250',
    rent: 'Rent',
    rentAmount: '−€750',
    salary: 'Salary',
    salaryAmount: '+€1,800',
    netflixAmount: '−€13.99',
  },
  presets: {
    INCOME: { title: 'Income', hint: 'New money: salary, refund, interest.' },
    EXPENSE: { title: 'Expense', hint: 'Money you spent or that went out.' },
    TRANSFER: {
      title: 'Transfer',
      hint: 'Between accounts, or to a bucket in another account.',
    },
    ALLOCATE: {
      title: 'Allocate',
      hint: 'Give money a purpose without it leaving the account.',
    },
  },
  sheets: {
    quick: 'What do you want to do?',
    newRecurringHint: 'A transaction that repeats.',
    recurring: 'Recurring transaction',
    recurringSubtitle: 'Recurring',
    due: 'To confirm',
    account: 'Account',
    bucket: 'Bucket',
    transaction: 'Transaction',
    newAccount: 'New account',
    newAccountHint: 'A place where you keep money.',
    newBucket: 'New bucket',
    newBucketHint: "A purpose for part of an account's money.",
    newGoal: 'New goal',
    newGoalHint: 'How much you want to save.',
    completeGoal: 'Mark as spent',
    achievement: 'Achieved goal',
    valuation: 'Correct a value',
    asset: 'Asset',
    settings: 'Settings',
    sync: 'Sync',
  },
  quickAdd: {
    create: 'Create',
    account: 'Account',
    bucket: 'Bucket',
    goal: 'Goal',
    recurring: 'Recurring',
  },
  movementForm: {
    recent: 'Recent',
    change: 'Change',
    typeFollows: 'The type follows from and to',
    whatHappens: 'What will happen',
    repeat: 'Repeat',
    repeatHint: 'Rent, salary, subscriptions.',
    namePlaceholder: 'E.g. Rent, Salary, Netflix',
    when: 'When?',
    notePlaceholder: 'E.g. October salary',
    noteAndCategory: 'Note and category',
    repeatPreview: (
      schedule: string,
      from: string,
      until: string,
      sentence: string,
    ) =>
      `${schedule}, from ${from}${until ? ` until ${until}` : ''}: ${sentence}`,
  },
  newAccount: {
    namePlaceholder: 'E.g. Bank, Broker, Piggy bank',
    howMuch: 'How much is in it today?',
    alreadyYours:
      'This is money you already have, so it does not count as income. You can leave it at zero.',
    create: 'Create account',
  },
  newBucket: {
    suggestions: ['Emergency', 'Home', 'Holidays', 'Car', 'Retirement'],
    needsAccount:
      "A bucket is part of an account's money. Add an account first.",
    namePlaceholder: 'E.g. Emergency',
    whichAccount: 'Which account holds the money?',
    howMuch: 'How much is in it already?',
    overAllocates: (amount: string, account: string) =>
      `This over-allocates ${amount} in ${account}: the buckets will add up to more than the balance. That is allowed, but it gets flagged.`,
    comesFrom: (account: string, free: string) =>
      `It comes out of what is unallocated in ${account} (${free}).`,
    useAll: 'Use all',
    setGoal: 'Set a goal',
    setGoalHint: 'Track how much is left and by when.',
    chooseAccount: 'Choose the account',
  },
  newGoal: {
    whichBucket: 'For which bucket?',
    hint: "Progress counts the bucket's balance. To raise it, allocate money to it.",
    create: 'Create goal',
  },
  accountSheet: {
    newBucket: 'New',
    gone: 'This account no longer exists.',
    valueOn: (date: string) => `Value on ${date}`,
    recordedBalance: 'Recorded balance',
    givePurpose: 'Give part of this money a purpose',
    allUnallocated: (amount: string) => `All ${amount} is unallocated.`,
    marketValue: 'Market value',
    worthToday: 'What is it worth today?',
    valueDate: 'Value date',
    record: 'Record',
    recordHint:
      'Recording a value does not change the balance or create a transaction.',
    allValues: (count: number) => `All values (${count})`,
    trackMarket: 'Track market value',
    trackMarketHint: 'For accounts that go up and down, like funds or shares.',
    keep: 'Keep',
    edit: 'Edit name or type',
  },
  bucketSheet: {
    newGoal: 'New',
    gone: 'This bucket no longer exists.',
    of: (amount: string) => `of ${amount}`,
    noGoalSet: 'No goal set',
    allocateHere: 'Allocate here',
    move: 'Move',
    spend: 'Spend',
    accountExceeded: (account: string, amount: string) =>
      `The buckets in ${account} add up to ${amount} more than the account balance.`,
    goals: 'Goals',
    byWhen: 'By when',
    until: (date: string) => `by ${date}`,
    reached: ' · reached',
    progress: (done: string, left: string) => ` · ${done}% · ${left} to go`,
    editGoal: 'Edit goal',
    removeGoal: 'Remove goal',
    markSpent: 'Mark as spent',
    markSpentOf: (amount: string) => `Mark as spent: goal of ${amount}`,
    setGoal: 'Set a goal',
    setGoalHint: 'How much you want to save here, and by when.',
    allocated: 'Allocated amount',
    correcting: (account: string) =>
      `Correcting the amount does not create a transaction or touch the account balance: it only changes how much is left unallocated${account ? ` in ${account}` : ''}.`,
    onlyEmptyMoves: (account: string, amount: string) =>
      `It is in ${account}. Only an empty bucket can change account: take out its ${amount} first.`,
    moveMoney: 'Move the money',
    emptyCanMove: 'The bucket is empty, so it can change account.',
    edit: 'Edit name, amount or account',
    archiveWarning:
      'It leaves the map and stops accepting transactions. The history stays, and so do its achieved goals; the goals still open go with it. This cannot be undone.',
    archive: 'Archive',
    archiveBucket: 'Archive bucket',
    emptyFirst: (amount: string) =>
      `Take the ${amount} out of this bucket before archiving it.`,
  },
  // Marking a goal as spent.
  completeGoal: {
    gone: 'This goal is no longer open.',
    recorded: 'I already recorded this spending',
    recordedHint: 'Then no money moves now.',
    howMuch: 'How much did you spend?',
    when: 'When did you spend it?',
    onlyHas: (bucket: string, amount: string) =>
      `${bucket} only has ${amount}. Enter less, or say you already recorded this spending.`,
    empty: (bucket: string) =>
      `${bucket} is empty, so there is nothing to spend from it.`,
    staysIn: (amount: string, bucket: string) =>
      `${amount} stays in ${bucket}.`,
    noMoney: 'No money moves: your balances stay as they are.',
    goesToAchieved: 'The goal moves to Achieved.',
    submit: 'Mark as spent',
    missingAmount: 'Enter the amount',
    missingDate: 'Choose the date',
  },
  // The Buckets tab's second view, and the sheet of one goal in it.
  achieved: {
    view: 'View',
    buckets: 'Buckets',
    title: 'Achieved',
    count: (count: number) =>
      count === 1 ? '1 goal achieved' : `${count} goals achieved`,
    emptyTitle: 'No achieved goals yet',
    emptyText:
      'When you spend what you saved for a goal, open its bucket and mark the goal as spent. It is kept here, with your photos.',
    gone: 'This goal is no longer among the achieved ones.',
    congratulations: 'You did it!',
    congratulationsHint:
      'You saved for it and it is yours. Add a photo to remember it.',
    spent: 'Spent',
    goal: 'Goal',
    on: 'Achieved on',
    bucket: 'Bucket',
    archivedBucket: (name: string) => `${name} (archived)`,
    photos: 'Photos',
    photoOf: (index: number, total: number, bucket: string) =>
      `${bucket}: photo ${index} of ${total}`,
    noPhotos: 'No photos yet.',
    addPhotos: 'Add photos',
    addingPhotos: 'Adding…',
    photoLimit: (limit: number) => `A goal can have at most ${limit} photos.`,
    photosLeftOut: (count: number, limit: number) =>
      `${count === 1 ? '1 photo was' : `${count} photos were`} left out: a goal can have at most ${limit}.`,
    photoOffline: 'This photo shows when you are online again.',
    photoMissing: 'This photo could not be loaded.',
    removePhoto: (index: number) => `Remove photo ${index}`,
    removePhotoWarning: (index: number) =>
      `Remove photo ${index}? This cannot be undone.`,
    remove: 'Remove',
    reopen: 'Reopen',
    reopenGoal: 'Reopen goal',
    reopenWarning: (amount: string, bucket: string) =>
      `The ${amount} you spent comes back to ${bucket}, and the goal is open again. Its photos are kept for when you mark it as spent again.`,
    reopenNoMoney: (bucket: string) =>
      `The goal is open again in ${bucket}. No money moves. Its photos are kept for when you mark it as spent again.`,
    delete: 'Delete',
    deleteGoal: 'Delete goal',
    deleteWarning:
      'The goal and its photos are deleted. The expense stays in the history. This cannot be undone.',
  },
  transactionSheet: {
    recordedOn: 'Recorded on',
    changeCategory: 'Change category',
    gone: 'This transaction no longer exists.',
    undoesEarlier: 'This transaction undoes an earlier one.',
    alreadyReversed: 'Already reversed.',
    reverseWarning:
      'Records the opposite transaction: balances go back to what they were. Both stay in the history.',
    reverse: 'Reverse',
    reverseTransaction: 'Reverse transaction',
  },
  due: {
    nothingLeft: 'Nothing left to confirm for this recurring transaction.',
    wasDue: (when: string) => `Due ${when}`,
    amountHint:
      'If it was different this time, like an electricity bill, change the amount for this occurrence only.',
    onDueDay: (day: string) => `On the due date (${day})`,
    moreAfter: (count: number) =>
      count === 1
        ? 'After this one, there is one more to confirm.'
        : `After this one, there are ${count} more to confirm, one at a time, oldest first.`,
    title: 'To confirm',
    overdue: (count: number) => ` · +${count} overdue`,
    // An automatic recurring wealth-service could not record. Nobody can
    // confirm it by hand; the server tries again.
    notRecorded: (reason: string) => `Not recorded automatically: ${reason}`,
    triedAgain:
      'The server tries again later. Fix what stops it, or change the recurring transaction.',
  },
  recurringSheet: {
    gone: 'This recurring transaction no longer exists.',
    rescheduleWarning: (count: number) =>
      count === 1
        ? 'Changing the schedule restarts it from today and drops the occurrence waiting to be confirmed.'
        : `Changing the schedule restarts it from today and drops the ${count} occurrences waiting to be confirmed.`,
    nextOn: (day: string) => ` · next on ${day}`,
    ended: ' · ended',
    pending: (count: number) =>
      count === 1
        ? '1 occurrence to confirm'
        : `${count} occurrences to confirm`,
    oldestFrom: (day: string) => `The oldest is from ${day}.`,
    started: 'Started',
    starts: 'Starts',
    ends: 'Ends',
    recording: 'Recording',
    edit: 'Edit recurring transaction',
    deleteWarning:
      'It stops repeating and leaves the list. The transactions it already recorded stay in the history.',
    delete: 'Delete',
    deleteRecurring: 'Delete recurring transaction',
  },
  schedule: {
    end: 'end',
    repeats: 'Repeats',
    frequency: 'Frequency',
    starts: 'Starts',
    startsInPast:
      'Starts in the past: occurrences since that date will be waiting for you to confirm.',
    onWeekday: 'On weekday',
    onDay: 'On day',
    day: (day: number) => `Day ${day}`,
    shortMonths: 'In shorter months, it falls on the last day.',
    yearMonth: 'The month is taken from the start date.',
    ends: 'Ends',
    onADate: 'On a date',
    endDate: 'End date',
    howRecorded: 'How it is recorded',
    mode: 'Mode',
    confirmMode: 'I confirm',
    autoMode: 'Automatic',
    confirmHint:
      'When the day comes, it shows up on Home for you to confirm or skip.',
  },
  recurringList: {
    seeAll: 'See all',
    invite: 'Got regular payments?',
    inviteHint:
      'Rent, salary, subscriptions: add them once and confirm with one tap when the day comes.',
    upcoming: 'Upcoming recurring',
    title: 'Recurring',
    automatic: 'automatic',
    emptyTitle: 'No recurring transactions yet',
    emptyText:
      'Rent, salary, subscriptions: add them once and, when the day comes, wealth asks you to confirm.',
    inPerMonth: 'In per month',
    outPerMonth: 'Out per month',
    ended: (count: number) => `Ended (${count})`,
    perMonthNote:
      'Per month: weekly ones count 52 times a year and yearly ones are divided by 12. Transfers are left out.',
  },
  home: {
    seeAllBuckets: 'See all',
    seeAllTransactions: 'See all',
    overAllocated: (account: string, amount: string) =>
      `${account}: ${amount} over-allocated`,
    bucketsExceed: 'The buckets add up to more than the account balance.',
    steps: {
      account: 'Account',
      accountTitle: 'Add your first account',
      accountWhy: 'Say where your money is: a bank, a broker, a piggy bank.',
      bucket: 'Bucket',
      bucketTitle: 'Create a bucket',
      bucketWhy:
        'Give part of your money a purpose, like Emergency or Holidays, and see how much is left to go.',
      movement: 'Transaction',
      movementTitle: 'Record your first transaction',
      movementWhy:
        'Whenever you receive, spend or move money, record it so your balances stay right.',
      recurring: 'Recurring',
      recurringTitle: 'Record what repeats',
      recurringWhy:
        'Rent, salary, subscriptions: create them once and, when the day comes, confirm with one tap.',
    },
    worth: 'Net worth',
    inMarket: 'in the market',
    inBuckets: 'In buckets',
    unallocated: 'Unallocated',
    quickActions: 'Quick actions',
    setupStep: (step: number, total: number) =>
      `Set up wealth · step ${step} of ${total}`,
    hideSetup: 'Hide the first steps',
    progress: 'Progress',
    withoutBucket: (amount: string) => `${amount} without a bucket`,
    allocateTo: (bucket: string, left: string) =>
      `Allocate to ${bucket}: ${left} to go`,
    givePurpose: 'Give it a purpose in two taps.',
  },
  // The year's recap, opened from Home.
  year: {
    title: 'Year',
    eyebrow: 'Your year in money',
    yours: (year: number) => `Your ${year}`,
    cardText: 'See where your money came from and where it went.',
    see: 'See my year',
    hideCard: 'Close',
    pick: 'Year',
    period: (from: string, to: string) => `From ${from} to ${to}`,
    chartTitle: 'Where the money went',
    chartOf: (year: number) =>
      `Chart of where the money went in ${year}. The same figures are listed below.`,
    show: 'Show',
    amounts: 'Amounts',
    percentages: 'Percentages',
    ofIncome: 'Percentages of income',
    ofTotal: 'Percentages of the total',
    total: 'Total',
    tapGroup: 'Tap a group to see its categories.',
    openGroup: (group: string) => `See the categories of ${group}`,
    allGroups: 'All groups',
    saved: 'Kept in savings',
    // On the other side of the chart: money that came back or was undone.
    fromSaved: 'From savings',
    fromAccount: (account: string) => `From ${account}`,
    refund: (category: string) => `${category}: refunds`,
    undone: (category: string) => `${category}: income reversed`,
    cameFrom: 'Where it came from',
    wentTo: 'Where it went',
    noFlow: 'No money came in or went out.',
    savingsRate: 'Savings rate',
    marketGain: 'Market gain',
    firstValued: (accounts: string, year: number, count: number) =>
      `${accounts}: first value recorded in ${year}, so what ${count === 1 ? 'it' : 'they'} had gained before counts in this year too.`,
    goals: 'Goals achieved',
    share: 'Share image',
    sharing: 'Preparing the image…',
    imageFailed: 'The image could not be made on this device.',
    emptyTitle: 'Nothing to show yet',
    emptyText:
      'Record what you receive, spend and invest, and your year takes shape here.',
  },
  assetClasses: {
    STOCK: 'Shares',
    FUND: 'Fund or ETF',
    BOND: 'Bonds',
    CRYPTO: 'Crypto',
    CASH: 'Cash',
    RETIREMENT: 'Retirement',
    OTHER: 'Other',
  },
  // What a recorded value is made of: in the account's sheet, when recording
  // or correcting a value, and in an asset's own sheet.
  holdings: {
    title: 'Where it is invested',
    asOf: (date: string) => `On ${date}`,
    notBrokenDown: 'Not broken down',
    unknownAsset: 'Unknown asset',
    say: 'Say where it is invested',
    sayHint: 'Split this value between shares, funds, cash and so on.',
    split: 'Split it by asset',
    onlyTotal: 'Record only the total',
    recordNew: 'Record a new value',
    assets: 'Assets',
    assetsHint: 'One left empty or at zero is not recorded.',
    valueOf: (asset: string) => `Value of ${asset}`,
    remove: (asset: string) => `Remove ${asset}`,
    add: 'Add asset',
    search: 'Name of the asset',
    searchPlaceholder: 'E.g. World ETF',
    yours: 'Your assets',
    classOfNew: 'Class of the new asset',
    create: (name: string) => `Create “${name}”`,
    over: (sum: string, by: string) =>
      `The assets add up to ${sum}, which is ${by} more than the value.`,
    takeSum: (sum: string) => `Use ${sum} as the value`,
    value: 'Value',
    review: 'Review the correction',
    correct: 'Correct',
    correctOn: (date: string) => `Correct the value on ${date}`,
    keepsDate: (date: string) =>
      `Value on ${date}. The date and the money you had put in by then stay as they are.`,
    nothingChanged: 'Nothing has changed.',
    change: (date: string, before: string, after: string) =>
      `${date}: ${before} → ${after}`,
    same: (date: string, value: string) => `${date}: ${value}, unchanged`,
    assetChange: (asset: string, before: string, after: string) =>
      `${asset}: ${before} → ${after}`,
    noValue: 'nothing',
    replaces: 'What was there before is not kept.',
    gone: 'This value no longer exists.',
    assetGone: 'This asset no longer exists.',
    heldIn: 'Where you hold it',
    notHeld: 'No account holds it at its latest value.',
    class: 'Class',
    renameHint: 'The change shows wherever this asset appears.',
  },
  portfolio: {
    title: 'Portfolio',
    eyebrow: 'What you are invested in',
    cardText: 'See all your investments together.',
    valuesOn: (date: string) => `Values recorded on ${date}.`,
    oldestValue: (date: string) =>
      `Each account at its latest value. The oldest is from ${date}.`,
    unvalued: (accounts: string, count: number) =>
      `${accounts}: no value recorded yet, so ${count === 1 ? 'it is' : 'they are'} not counted here.`,
    marketValue: 'Market value',
    profit: 'Unrealised profit',
    cash: 'Cash',
    chartTitle: 'By asset',
    chartOf:
      'Chart of your portfolio by asset. The same figures are listed below.',
    ofValue: 'Percentages of the market value; the profit, of what you put in',
    others: 'Others',
    topThree: 'Top three',
    all: 'All holdings',
    total: 'Total',
    count: (count: number) => `${count} ${count === 1 ? 'asset' : 'assets'}`,
    noAccountsTitle: 'No investment accounts yet',
    noAccountsText:
      'Add an investment account, such as a broker, and record what it is worth.',
    noValuesTitle: 'No values recorded yet',
    noValuesText:
      'Open an investment account and record what it is worth today, split by asset if you like.',
    noHoldingsTitle: 'Nothing is split by asset yet',
    noHoldingsText:
      'Say what a recorded value is made of, and your portfolio takes shape here.',
    openAccount: (account: string) => `Open ${account}`,
  },
  accounts: {
    new: 'New',
    eyebrow: 'Where your money is',
    total: 'Total in accounts',
    worthToday: (worth: string, gain: string) =>
      `Worth ${worth} today (${gain})`,
    footnote:
      "Buckets are slices of each account's balance. Tap an investment account to record what it is worth today.",
    emptyTitle: 'No accounts yet',
    emptyText:
      'Start with where your money is: a bank, a broker, a piggy bank.',
  },
  buckets: {
    new: 'New',
    eyebrow: 'What your money is for',
    share: (percent: string) => `${percent}% of what you have in your accounts`,
    bucketsIn: (account: string) => `Buckets in ${account}`,
    over: (amount: string) => `${amount} over`,
    exceed: (amount: string) =>
      `These buckets add up to more than the account's ${amount}.`,
    footnote:
      "Each bucket is a slice of an account's balance, and all of a bucket's goals read that same balance. Allocating does not change the total.",
    emptyTitle: 'Give your money a purpose',
    emptyText:
      "Home, emergencies, holidays: each bucket is part of an account's money. The total does not change, it just gets organised, and you can set several goals for each one.",
  },
  historyScreen: {
    new: 'New',
    all: 'All',
    income: 'Income',
    expenses: 'Expenses',
    transfers: 'Transfers',
    transactions: 'Transactions',
    recurring: 'Recurring',
    transactionCount: (count: number) =>
      count === 1 ? '1 transaction' : `${count} transactions`,
    recurringCount: (count: number) =>
      count === 1
        ? '1 recurring transaction'
        : `${count} recurring transactions`,
    view: 'View',
    searchLabel: 'Search transactions',
    search: 'Search',
    filter: 'Filter by type',
    incomeIn: (month: string) => `Income in ${month}`,
    expensesIn: (month: string) => `Expenses in ${month}`,
    transfersIn: (month: string) => `Transfers in ${month}`,
    monthPartial: (month: string) =>
      `Counts the ${month} transactions loaded so far. Older ones load as you scroll.`,
    dayNet: (amount: string) => `Net for the day ${amount}`,
    noMatchFor: (query: string) => `Nothing matches “${query}”`,
    noMatchType: 'No transactions of this type',
    noMatchText:
      'Search looks in descriptions, categories, accounts and buckets.',
    clearSearch: 'Clear search',
    showMore: 'Show more',
    loadingMore: 'Loading more transactions…',
    emptyTitle: 'No transactions yet',
    emptyText:
      'Record your first income, expense or transfer and it will show up here.',
  },
  parts: {
    reversal: 'Reversal',
    reversed: 'Reversed · ',
    ofTotal: (percent: string) => `${percent}% of total`,
    allocated: 'Allocated',
    overAllocated: 'Over-allocated',
    unallocated: 'Unallocated',
    more: (count: number) => `${count} more`,
    accountShort: (amount: string) =>
      `This account's buckets add up to ${amount} more than its balance. Take money out of a bucket or record the missing money.`,
  },
  chart: {
    all: 'All',
    year: '1Y',
    marketValue: 'Market value',
    invested: 'Invested',
    value: 'Value',
    period: 'Period',
    needTwo: 'Record at least two values to see how it changes.',
    notEnough: 'Not enough values in this period. Choose a longer one.',
    recordedBalance: 'Recorded balance',
  },
  settings: {
    signedIn: 'Signed in',
    session: 'Session',
    signOutHere: 'Sign out on this device?',
    signOut: 'Sign out',
    signOutHint: 'Leaves your account. You will need to sign in again.',
    signOutLoses: (count: number) =>
      count === 1
        ? 'One change has not reached the server. Signing out deletes it from this device.'
        : `${count} changes have not reached the server. Signing out deletes them from this device.`,
    appearance: 'Appearance',
    language: 'Language',
    theme: 'Theme',
    system: 'System',
    light: 'Light',
    dark: 'Dark',
    help: 'Help',
    introAgain: 'See the introduction again',
    introHint: 'How accounts, buckets and transactions work.',
    server: 'Server',
    addressSaved: 'Address saved.',
    addressSavedSignIn: 'Address saved. Sign in again on this server.',
    httpsHint: 'It must be HTTPS: every request carries your session token.',
    serverAddress: 'wealth-service address',
    reminders: 'Reminders',
    updateInvestments: 'Update investments',
    updateInvestmentsHint: 'On the 1st of every month, at 10:00.',
    goalDeadlines: 'Goal deadlines',
    goalDeadlinesHint: '30 days before the date of a goal not yet reached.',
    notificationsDenied:
      "Android did not allow notifications. Turn them on in your phone's settings.",
    push: 'Push notifications',
    pushNotSetUp: 'Not set up in this version of the app yet.',
    turnOnPush: 'Turn on push notifications',
  },
  // Server mode's connection state and the changes the server refused.
  couldntSync: {
    online: 'Online',
    lastSynced: (when: string) => `Last synced ${when}.`,
    allSent: 'Every change has reached the server.',
    title: "Couldn't sync",
    hint: 'The server refused these changes, so they are not in your balances. Redo one to change it and save it again, or discard it.',
    redo: 'Redo',
    discard: 'Discard',
    discardThis: 'Discard this change?',
    discardAll: (count: number) =>
      count === 1
        ? 'Discard this change and the one that depends on it?'
        : `Discard this change and the ${count} that depend on it?`,
    discarded: 'Change discarded',
    dependants:
      'These depend on it, and go with it when you redo or discard it:',
    dependsOn: 'Depends on a change that could not sync.',
    stale: 'Changed on another device after you made this change.',
    field: 'Field',
    yours: 'Your change',
    theirs: 'On the server',
    noReason: 'The server gave no reason.',
    onlyDiscard:
      'Nothing here to change: do it again from its screen if you still want it.',
    redoing: "Redoing a change that couldn't sync. Saving replaces it.",
    on: (day: string) => `On ${day}`,
    // What each change was, in plain words.
    reverse: 'Reverse a transaction',
    updateTransaction: (category: string) =>
      `Change a transaction's category to “${category}”`,
    updateTransactionOf: (title: string, amount: string, category: string) =>
      `Change the category of “${title}” (${amount}) to “${category}”`,
    createAccount: (name: string, amount: string) =>
      `Create the account “${name}” with ${amount}`,
    updateAccount: (name: string) => `Edit the account “${name}”`,
    createValuation: (value: string, account: string) =>
      `Record ${value} as the value of “${account}”`,
    updateValuation: (account: string) =>
      `Correct a recorded value of “${account}”`,
    createAsset: (name: string) => `Create the asset “${name}”`,
    updateAsset: (name: string) => `Edit the asset “${name}”`,
    createBucket: (name: string, account: string, amount: string) =>
      `Create the bucket “${name}” in “${account}” with ${amount}`,
    updateBucket: (name: string) => `Edit the bucket “${name}”`,
    archiveBucket: (name: string) => `Archive the bucket “${name}”`,
    createGoal: (amount: string, bucket: string) =>
      `Set a goal of ${amount} for “${bucket}”`,
    updateGoal: (bucket: string) => `Edit a goal of “${bucket}”`,
    deleteGoal: (bucket: string) => `Remove a goal of “${bucket}”`,
    completeGoal: (bucket: string) => `Mark a goal of “${bucket}” as spent`,
    completeGoalFor: (bucket: string, amount: string) =>
      `Mark a goal of “${bucket}” as spent, for ${amount}`,
    reopenGoal: (bucket: string) => `Reopen an achieved goal of “${bucket}”`,
    createGoalPhoto: (bucket: string) =>
      `Add a photo to an achieved goal of “${bucket}”`,
    deleteGoalPhoto: (bucket: string) =>
      `Remove a photo from an achieved goal of “${bucket}”`,
    createRecurring: (name: string) =>
      `Create the recurring transaction “${name}”`,
    updateRecurring: (name: string) =>
      `Edit the recurring transaction “${name}”`,
    deleteRecurring: (name: string) =>
      `Delete the recurring transaction “${name}”`,
    confirm: (name: string, amount: string) =>
      `Confirm “${name}” for ${amount}`,
    skip: (name: string) => `Skip “${name}”`,
    unknown: '…',
  },
  // Shown in place of the save button for a moment after it worked.
  saved: {
    recorded: (what: string, amount: string) => `${what} of ${amount} recorded`,
    recurring: (name: string) => `Recurring “${name}” created`,
    account: (name: string) => `Account “${name}” created`,
    bucket: (name: string) => `Bucket “${name}” created`,
    goal: (amount: string) => `Goal of ${amount} set`,
  },
};
