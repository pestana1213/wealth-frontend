// @vitest-environment node
import '../local/node-page';
import { writeFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { exportBackup } from '@/lib/local/backup';
import { openNodeDb } from '@/lib/local/node-db';
import { memoryPhotoFiles } from '@/lib/local/photo-files';
import { openLocalStore, type LocalStore } from '@/lib/local/store';

vi.mock('@/lib/platform', () => ({ isNative: () => false }));

/*
 * The demo data behind the screenshots in docs/screenshots: three months of a
 * plausible household, built through the local store so every balance is the
 * ledger's own. To write it as a backup file to import on a device:
 *
 *   DEMO_BACKUP=/path/demo.json npx vitest run test/docs/demo-backup.test.ts
 *
 * Without DEMO_BACKUP it only checks that the data still builds.
 */

const TODAY = '2026-12-15';

type Side = { account: string } | { bucket: string } | null;

async function build(store: LocalStore) {
  await store.createAccount({
    name: 'Everyday',
    type: 'SAVINGS',
    currentAmount: '1850.00',
  });
  await store.createAccount({
    name: 'Savings',
    type: 'SAVINGS',
    currentAmount: '9600.00',
  });
  await store.createAccount({
    name: 'Investments',
    type: 'INVESTMENT',
    currentAmount: '7400.00',
  });
  const accounts = Object.fromEntries(
    (await store.dashboard()).accounts.map((item) => [item.name, item.id]),
  );
  const bucket = async (account: string, name: string, amount: string) =>
    (
      await store.createBucket({
        accountId: accounts[account],
        name,
        currentAmount: amount,
      })
    ).id;
  const buckets = {
    groceries: await bucket('Everyday', 'Groceries', '180.00'),
    rent: await bucket('Everyday', 'Rent', '0.00'),
    emergency: await bucket('Savings', 'Emergency fund', '5200.00'),
    japan: await bucket('Savings', 'Holiday in Japan', '1300.00'),
    laptop: await bucket('Savings', 'New laptop', '600.00'),
    retirement: await bucket('Investments', 'Retirement', '6000.00'),
  };

  await store.createGoal({
    bucketId: buckets.emergency,
    goalAmount: '10000.00',
    goalObjective: null,
  });
  await store.createGoal({
    bucketId: buckets.japan,
    goalAmount: '4500.00',
    goalObjective: '2027-09-01',
  });
  await store.createGoal({
    bucketId: buckets.laptop,
    goalAmount: '1500.00',
    goalObjective: '2027-03-01',
  });

  const side = (value: Side) => ({
    account: value && 'account' in value ? accounts[value.account] : null,
    bucket: value && 'bucket' in value ? value.bucket : null,
  });
  const move = async (
    occurredAt: string,
    amount: string,
    from: Side,
    to: Side,
    description: string,
    category = 'OTHER',
  ) => {
    const source = side(from);
    const target = side(to);
    await store.createTransaction({
      fromAccountId: source.account,
      fromBucketId: source.bucket,
      toAccountId: target.account,
      toBucketId: target.bucket,
      transactionAmount: amount,
      category,
      occurredAt,
      description,
    });
  };

  const everyday = { account: 'Everyday' };
  const groceries = { bucket: buckets.groceries };
  const months = ['2026-09', '2026-10', '2026-11', '2026-12'];
  for (const [index, month] of months.entries()) {
    const last = index === months.length - 1;
    if (!last) {
      await move(`${month}-25`, '2350.00', null, everyday, 'Salary');
      await move(
        `${month}-25`,
        '950.00',
        everyday,
        { bucket: buckets.rent },
        'Rent for next month',
        'HOUSE',
      );
      await move(
        `${month}-25`,
        '420.00',
        everyday,
        groceries,
        'Groceries budget',
      );
      await move(
        `${month}-26`,
        '400.00',
        everyday,
        { account: 'Savings' },
        'Monthly saving',
      );
      await move(
        `${month}-26`,
        '250.00',
        { account: 'Savings' },
        { bucket: buckets.japan },
        'Towards Japan',
      );
      await move(
        `${month}-26`,
        '150.00',
        { account: 'Savings' },
        { bucket: buckets.emergency },
        'Emergency top-up',
        'EMERGENCY',
      );
      await move(
        `${month}-27`,
        '300.00',
        everyday,
        { bucket: buckets.retirement },
        'Index fund',
        'INVESTMENT',
      );
    }
    if (index > 0)
      await move(
        `${month}-01`,
        '950.00',
        { bucket: buckets.rent },
        null,
        'Rent',
        'HOUSE',
      );
    const days = last
      ? ['02', '06', '09', '13']
      : ['03', '08', '12', '17', '22'];
    for (const [shop, day] of days.entries()) {
      const amount = ['64.20', '38.75', '82.10', '45.60', '57.30'][shop];
      await move(
        `${month}-${day}`,
        amount,
        groceries,
        null,
        shop % 2 ? 'Market' : 'Supermarket',
      );
    }
    await move(`${month}-05`, '12.99', everyday, null, 'Music streaming');
    await move(`${month}-11`, '34.00', everyday, null, 'Dinner out');
    await move(`${month}-14`, '9.50', everyday, null, 'Cinema');
    if (!last)
      await move(
        `${month}-19`,
        '48.00',
        everyday,
        null,
        'Electricity',
        'HOUSE',
      );
  }
  await move(
    '2026-11-29',
    '100.00',
    { bucket: buckets.emergency },
    { bucket: buckets.laptop },
    'Moved to the laptop',
  );
  await move('2026-12-10', '120.00', everyday, null, 'Car service', 'CAR');

  for (const [valuedAt, value] of [
    ['2026-09-30', '7690.00'],
    ['2026-10-31', '8105.00'],
    ['2026-11-30', '8760.00'],
  ])
    await store.createValuation(accounts.Investments, { value, valuedAt });

  await store.createRecurring({
    name: 'Salary',
    fromAccountId: null,
    fromBucketId: null,
    toAccountId: accounts.Everyday,
    toBucketId: null,
    transactionAmount: '2350.00',
    category: 'OTHER',
    frequency: 'MONTHLY',
    day: 25,
    startsOn: '2026-12-25',
    endsOn: null,
    mode: 'AUTO',
  });
  await store.createRecurring({
    name: 'Rent',
    fromAccountId: null,
    fromBucketId: buckets.rent,
    toAccountId: null,
    toBucketId: null,
    transactionAmount: '950.00',
    category: 'HOUSE',
    frequency: 'MONTHLY',
    day: 1,
    startsOn: '2027-01-01',
    endsOn: null,
    mode: 'AUTO',
  });
  await store.createRecurring({
    name: 'Gym',
    fromAccountId: accounts.Everyday,
    fromBucketId: null,
    toAccountId: null,
    toBucketId: null,
    transactionAmount: '35.00',
    category: 'OTHER',
    frequency: 'MONTHLY',
    day: 12,
    startsOn: '2026-12-12',
    endsOn: null,
    mode: 'CONFIRM',
  });
}

it('buildsTheDemoData', async () => {
  const db = openNodeDb();
  const store = await openLocalStore(db, () => TODAY);
  await build(store);
  const dashboard = await store.dashboard();
  expect(dashboard.accounts).toHaveLength(3);
  expect((await store.dueOccurrences()).map((item) => item.name)).toEqual([
    'Gym',
  ]);
  const out = process.env.DEMO_BACKUP;
  if (out)
    writeFileSync(
      out,
      JSON.stringify(
        await exportBackup(db, memoryPhotoFiles(), `${TODAY}T12:00:00Z`),
      ),
    );
}, 60_000);
