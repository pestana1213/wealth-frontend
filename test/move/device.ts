import type { Db } from '@/lib/local/db';
import type { PhotoFiles } from '@/lib/local/photo-files';
import type { LocalStore } from '@/lib/local/store';
import { uuidv7 } from '@/lib/local/schema';

/*
 * Months of history on a device in local mode, made through LocalStore as
 * the screens make it: two accounts, buckets (one archived, one moved to the
 * other account), goals (one deleted), a CONFIRM recurring with confirms, a
 * skip, a reversal and a rename, an AUTO recurring caught up, a deleted
 * recurring that recorded a movement, a bucket corrected down, a movement
 * dated before the one that funded it, a valuation without assets and one of
 * two assets, both corrected since. Goals marked as spent come from
 * spendGoals. `today` is the device's date.
 */

const DAY = 86_400_000;

export const daysFrom = (today: string) => (offset: number) =>
  new Date(Date.parse(`${today}T00:00:00Z`) + offset * DAY)
    .toISOString()
    .slice(0, 10);

type Sides = {
  fromAccountId: string | null;
  fromBucketId: string | null;
  toAccountId: string | null;
  toBucketId: string | null;
};
const none: Sides = {
  fromAccountId: null,
  fromBucketId: null,
  toAccountId: null,
  toBucketId: null,
};

// A photo's bytes as the app keeps them: base64 that starts as a JPEG does.
export const jpeg = (text: string) => btoa(`\xff\xd8\xff\xe0${text}`);

/*
 * Goals marked as spent, each in a bucket of its own in `from`:
 * - camera: with an expense, then the bucket was renamed, emptied, moved to
 *   `to` and archived; two photos.
 * - concert: spending recorded before, so without an expense; archived.
 * - bike: its expense was reversed from History, and it stays achieved.
 * - phone: reopened, which reversed its expense, and spent again.
 * - lamp: deleted after it was spent, with its photo; the expense stays.
 * - sofa: reopened and still open, with a photo.
 */
export async function spendGoals(
  store: LocalStore,
  files: PhotoFiles,
  today: string,
  from: string,
  to: string,
) {
  const day = daysFrom(today);
  const fund = (bucket: string, amount: string) =>
    store.createTransaction({
      ...none,
      toBucketId: bucket,
      transactionAmount: amount,
      category: 'OTHER',
      occurredAt: day(-39),
    });
  const goalIn = async (name: string, amount: string) => {
    const bucket = (
      await store.createBucket({ accountId: from, name, currentAmount: '0' })
    ).id;
    await fund(bucket, amount);
    const goal = uuidv7();
    await store.createGoal({
      id: goal,
      bucketId: bucket,
      goalAmount: amount,
      goalObjective: null,
    });
    return { bucket, goal };
  };
  const spend = async (goal: string, amount: string, description?: string) => {
    const id = uuidv7();
    await store.completeGoal(goal, {
      completedOn: day(-35),
      expense: { id, amount, category: 'HOUSE', description },
    });
    return id;
  };
  const photo = async (goal: string) => {
    const id = uuidv7();
    await files.put(id, jpeg(id));
    await store.createGoalPhoto(goal, { id });
    return id;
  };

  const camera = await goalIn('Camera', '800');
  const cameraSpent = await spend(camera.goal, '750');
  const cameraPhotos = [await photo(camera.goal), await photo(camera.goal)];
  await store.createTransaction({
    ...none,
    fromBucketId: camera.bucket,
    transactionAmount: '50',
    category: 'OTHER',
    occurredAt: day(-34),
  });
  await store.updateBucket(camera.bucket, { name: 'New camera' });
  await store.updateBucket(camera.bucket, { accountId: to });
  await store.archiveBucket(camera.bucket);

  const concert = await goalIn('Concert', '60');
  await store.createTransaction({
    ...none,
    fromBucketId: concert.bucket,
    transactionAmount: '60',
    category: 'OTHER',
    occurredAt: day(-33),
    description: 'Tickets',
  });
  await store.completeGoal(concert.goal, { completedOn: day(-33) });
  await store.archiveBucket(concert.bucket);

  const bike = await goalIn('Bike', '300');
  const bikeSpent = await spend(bike.goal, '280.50', 'Second-hand bike');
  await store.reverseTransaction(bikeSpent, { occurredAt: day(-30) });

  const phone = await goalIn('Phone', '400');
  const phoneReturned = await spend(phone.goal, '400');
  await store.reopenGoal(phone.goal, { on: day(-32) });
  const phoneSpent = await spend(phone.goal, '390');

  const lamp = await goalIn('Lamp', '40');
  const lampSpent = await spend(lamp.goal, '40');
  const lampPhoto = await photo(lamp.goal);
  await store.deleteGoal(lamp.goal);

  const sofa = await goalIn('Sofa', '500');
  await spend(sofa.goal, '450');
  const sofaPhoto = await photo(sofa.goal);
  await store.reopenGoal(sofa.goal, { on: day(-31) });

  return {
    camera: { ...camera, spent: cameraSpent, photos: cameraPhotos },
    concert,
    bike: { ...bike, spent: bikeSpent },
    phone: { ...phone, spent: phoneSpent, returned: phoneReturned },
    lamp: { ...lamp, spent: lampSpent, photo: lampPhoto },
    sofa: { ...sofa, photo: sofaPhoto },
  };
}

export async function buildHistory(
  store: LocalStore,
  db: Db,
  files: PhotoFiles,
  today: string,
) {
  const day = daysFrom(today);
  const weekday = (date: string) =>
    ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
  const move = (
    sides: Partial<Sides>,
    amount: string,
    occurredAt: string,
    description?: string,
  ) =>
    store.createTransaction({
      id: uuidv7(),
      ...none,
      ...sides,
      transactionAmount: amount,
      category: 'OTHER',
      occurredAt,
      description,
    });

  const main = uuidv7();
  const broker = uuidv7();
  await store.createAccount({
    id: main,
    name: 'Main',
    type: 'SAVINGS',
    currentAmount: '1000',
  });
  await store.createAccount({
    id: broker,
    name: 'Broker',
    type: 'INVESTMENT',
    currentAmount: '500',
  });
  const car = (
    await store.createBucket({
      accountId: main,
      name: 'Car',
      currentAmount: '100',
    })
  ).id;
  const trip = (
    await store.createBucket({
      accountId: main,
      name: 'Trip',
      currentAmount: '0',
    })
  ).id;
  const moving = (
    await store.createBucket({
      accountId: main,
      name: 'Moving',
      currentAmount: '0',
    })
  ).id;
  const goal = uuidv7();
  await store.createGoal({
    id: goal,
    bucketId: car,
    goalAmount: '2000',
    goalObjective: day(200),
  });
  const dropped = uuidv7();
  await store.createGoal({
    id: dropped,
    bucketId: trip,
    goalAmount: '300',
    goalObjective: null,
  });

  for (const offset of [-90, -60, -30])
    await move({ toAccountId: main }, '1500', day(offset), 'Salary');
  for (let offset = -88; offset < 0; offset += 11)
    await move({ fromAccountId: main }, '40.25', day(offset), 'Groceries');
  await move({ fromAccountId: main, toBucketId: car }, '200', day(-85));
  // Funded today, spent last week: the date order is not the order it was
  // possible in.
  await move({ toBucketId: car }, '50', day(-2));
  await move({ fromBucketId: car }, '340', day(-50), 'Tyres');
  // The car fund corrected by hand, down to what was really there.
  await store.updateBucket(car, { currentAmount: '5' });

  const rentStart = day(-95);
  const rent = uuidv7();
  await store.createRecurring({
    id: rent,
    name: 'Rent',
    ...none,
    fromAccountId: main,
    transactionAmount: '30',
    category: 'HOUSE',
    frequency: 'MONTHLY',
    day: Number(rentStart.slice(8)),
    startsOn: rentStart,
    endsOn: null,
    mode: 'CONFIRM',
  });
  await store.confirmOccurrence(rent);
  await store.skipOccurrence(rent);
  await store.confirmOccurrence(rent, { transactionAmount: '35' });
  await store.updateRecurring(rent, { name: 'Rent flat' });

  const savingsStart = day(-70);
  const savings = uuidv7();
  await store.createRecurring({
    id: savings,
    name: 'Savings',
    ...none,
    fromAccountId: main,
    toBucketId: car,
    transactionAmount: '25',
    category: 'OTHER',
    frequency: 'MONTHLY',
    day: Number(savingsStart.slice(8)),
    startsOn: savingsStart,
    endsOn: null,
    mode: 'AUTO',
  });
  await store.catchUpAuto();

  const [groceries] = await db.query<{ id: string }>(
    "SELECT id FROM transactions WHERE description = 'Groceries' ORDER BY occurred_at LIMIT 1",
  );
  await store.reverseTransaction(groceries.id, { occurredAt: day(-40) });
  const [lastRent] = await db.query<{ id: string }>(
    'SELECT id FROM transactions WHERE recurring_id = ? ORDER BY occurrence_on DESC LIMIT 1',
    [rent],
  );
  await store.reverseTransaction(lastRent.id, { occurredAt: day(-1) });

  const first = uuidv7();
  await store.createValuation(broker, {
    id: first,
    value: '510',
    valuedAt: day(-20),
  });
  await store.updateValuation(broker, first, { value: '520' });
  const world = uuidv7();
  const cash = uuidv7();
  await store.createAsset({ id: world, name: 'World', assetClass: 'STOCK' });
  await store.createAsset({ id: cash, name: 'Cash', assetClass: 'CASH' });
  await store.updateAsset(world, { name: 'World index', assetClass: 'FUND' });
  const second = uuidv7();
  await store.createValuation(broker, {
    id: second,
    value: '560.40',
    valuedAt: day(-3),
    lines: [{ assetId: world, value: '560.40' }],
  });
  await store.updateValuation(broker, second, {
    lines: [
      { assetId: cash, value: '60.15' },
      { assetId: world, value: '450.20' },
    ],
  });

  await move({ toBucketId: trip }, '50', day(-45));
  await move({ fromBucketId: trip }, '50', day(-44), 'Hotel');
  await store.deleteGoal(dropped);
  await store.archiveBucket(trip);

  await move({ toBucketId: moving }, '30', day(-80));
  await move({ fromBucketId: moving }, '30', day(-79));
  await store.updateBucket(moving, { accountId: broker });
  await move({ toBucketId: moving }, '20', day(-10));

  const gymStart = day(-20);
  const gym = uuidv7();
  await store.createRecurring({
    id: gym,
    name: 'Gym',
    ...none,
    fromAccountId: main,
    transactionAmount: '10',
    category: 'OTHER',
    frequency: 'WEEKLY',
    day: weekday(gymStart),
    startsOn: gymStart,
    endsOn: null,
    mode: 'CONFIRM',
  });
  await store.confirmOccurrence(gym);
  await store.deleteRecurring(gym);

  const spent = await spendGoals(store, files, today, main, broker);

  await store.updateAccount(main, { name: 'Main account' });
  await store.updateBucket(car, { name: 'Car fund' });
  await store.updateGoal(goal, { goalAmount: '2500' });
  return { main, broker, car, trip, moving, rent, savings, gym, spent };
}

// A year of history, as in test/local/snapshot-perf.test.ts.
export async function yearOfHistory(
  store: LocalStore,
  today: string,
  movements: number,
) {
  const day = daysFrom(today);
  for (let i = 0; i < 5; i++)
    await store.createAccount({
      name: `Account ${i}`,
      type: 'SAVINGS',
      currentAmount: '10000.00',
    });
  const accounts = (await store.dashboard()).accounts.map((item) => item.id);
  const buckets: string[] = [];
  for (let i = 0; i < 20; i++)
    buckets.push(
      (
        await store.createBucket({
          accountId: accounts[i % 5],
          name: `Bucket ${i}`,
          currentAmount: '0.00',
        })
      ).id,
    );
  for (let i = 0; i < movements; i++) {
    const bucket = Math.floor(i / 4) % 20;
    const sides = [
      { toBucketId: buckets[bucket], transactionAmount: '50.00' },
      { fromBucketId: buckets[bucket], transactionAmount: '10.00' },
      {
        fromAccountId: accounts[i % 5],
        toAccountId: accounts[(i + 1) % 5],
        transactionAmount: '5.00',
      },
      { fromAccountId: accounts[i % 5], transactionAmount: '2.50' },
    ][i % 4];
    await store.createTransaction({
      ...none,
      ...sides,
      category: 'OTHER',
      occurredAt: day(-(i % 365)),
      description: `Movement ${i}`,
    });
  }
}
