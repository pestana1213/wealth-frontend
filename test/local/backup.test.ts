// @vitest-environment node
import './node-page';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  backupsOn,
  cancelled,
  exportBackup,
  importBackup,
  pieces,
  readBackup,
  reminderDue,
  TABLES,
  type Backup,
} from '@/lib/local/backup';
import type { Db } from '@/lib/local/db';
import { openNodeDb } from '@/lib/local/node-db';
import { memoryPhotoFiles, type PhotoFiles } from '@/lib/local/photo-files';
import { openLocalStore, type LocalStore } from '@/lib/local/store';
import version1 from './fixtures/backup-v1.json';
import version2 from './fixtures/backup-v2.json';

vi.mock('@/lib/platform', () => ({ isNative: () => false }));

const TODAY = '2026-12-03';
const none = {
  fromAccountId: null,
  fromBucketId: null,
  toAccountId: null,
  toBucketId: null,
};

async function open() {
  const db = openNodeDb();
  const store = await openLocalStore(db, () => TODAY);
  return { db, store, files: memoryPhotoFiles() };
}

const PHOTO = '0190a1b2-0000-7000-8000-000000000001';
const DELETED_PHOTO = '0190a1b2-0000-7000-8000-000000000002';
const LOST_PHOTO = '0190a1b2-0000-7000-8000-000000000003';
const WORLD = '0190a1b2-0000-7000-8000-000000000004';
const CASH = '0190a1b2-0000-7000-8000-000000000005';
const JPEG = '/9j/4AAQSkZJRg==';

// One of everything the tables can hold, archived and deleted rows included.
async function fill({
  store,
  files,
}: {
  store: LocalStore;
  files: PhotoFiles;
}) {
  await store.createAccount({
    name: 'Bank',
    type: 'SAVINGS',
    currentAmount: '1000.00',
  });
  await store.createAccount({
    name: 'Broker',
    type: 'INVESTMENT',
    currentAmount: '500.00',
  });
  const [bank, broker] = (await store.dashboard()).accounts;
  const house = await store.createBucket({
    accountId: bank.id,
    name: 'House',
    currentAmount: '200.00',
  });
  const old = await store.createBucket({
    accountId: bank.id,
    name: 'Old',
    currentAmount: '0.00',
  });
  await store.archiveBucket(old.id);
  await store.createGoal({
    bucketId: house.id,
    goalAmount: '5000.00',
    goalObjective: '2027-06-01',
  });
  await store.createGoal({
    bucketId: house.id,
    goalAmount: '100.00',
    goalObjective: null,
  });
  const goals = (await store.dashboard()).accounts[0].buckets[0].goals;
  await store.deleteGoal(goals[1].id);
  await store.completeGoal(goals[0].id, {
    completedOn: '2026-11-10',
    expense: { amount: '20.00', category: 'HOUSE' },
  });
  for (const id of [PHOTO, DELETED_PHOTO, LOST_PHOTO]) {
    if (id !== LOST_PHOTO) await files.put(id, JPEG);
    await store.createGoalPhoto(goals[0].id, { id });
  }
  await store.deleteGoalPhoto(goals[0].id, DELETED_PHOTO);
  await store.createTransaction({
    ...none,
    toAccountId: bank.id,
    transactionAmount: '300.00',
    category: 'OTHER',
    occurredAt: '2026-01-15',
    description: 'Salary',
  });
  await store.createTransaction({
    ...none,
    fromAccountId: bank.id,
    toBucketId: house.id,
    transactionAmount: '50.00',
    category: 'HOUSE',
    occurredAt: '2026-11-20',
  });
  const page = await store.transactions(0);
  await store.reverseTransaction(page.content[0].transactionId);
  await store.createValuation(broker.id, {
    value: '650.00',
    valuedAt: '2026-11-30',
  });
  await store.createAsset({ id: WORLD, name: 'World', assetClass: 'STOCK' });
  await store.createAsset({ id: CASH, name: 'Cash', assetClass: 'CASH' });
  await store.createValuation(broker.id, {
    value: '700.00',
    valuedAt: '2026-12-01',
    lines: [
      { assetId: CASH, value: '50.10' },
      { assetId: WORLD, value: '600.00' },
    ],
  });
  await store.createRecurring({
    ...none,
    name: 'Rent',
    fromAccountId: bank.id,
    transactionAmount: '400.00',
    category: 'HOUSE',
    frequency: 'MONTHLY',
    day: 1,
    startsOn: '2026-10-01',
    endsOn: null,
    mode: 'CONFIRM',
  });
  const [rent] = await store.recurring();
  await store.skipOccurrence(rent.id);
  await store.createRecurring({
    ...none,
    name: 'Gone',
    toAccountId: bank.id,
    transactionAmount: '1.00',
    category: 'OTHER',
    frequency: 'WEEKLY',
    day: 1,
    startsOn: '2026-12-01',
    endsOn: null,
    mode: 'AUTO',
  });
  const gone = (await store.recurring()).find((item) => item.name === 'Gone')!;
  await store.deleteRecurring(gone.id);
}

const deviceIdOf = async (db: Db) =>
  (
    await db.query<{ value: string }>(
      "SELECT value FROM meta WHERE key = 'device_id'",
    )
  )[0].value;

// Reads a file into db and imports it, as the Settings screen does.
async function restore(
  { db, files }: { db: Db; files: PhotoFiles },
  text: string,
) {
  const opened = await readBackup(db, text);
  if (!opened.ok) throw new Error(opened.reason);
  await importBackup(db, files, opened.backup);
  return opened;
}

describe('writing a large file on Android', () => {
  it('splits the text without losing or breaking a character', () => {
    const text = 'ab😀cd😀';
    expect(pieces(text, 3)).toEqual(['ab😀', 'cd😀']);
    for (const size of [1, 2, 3, 5, 100])
      expect(pieces(text, size).join('')).toBe(text);
    expect(pieces('', 3)).toEqual([]);
  });
});

describe('export and import', () => {
  let source: Awaited<ReturnType<typeof open>>;
  let file: Backup;

  beforeEach(async () => {
    source = await open();
    await fill(source);
    file = await exportBackup(
      source.db,
      source.files,
      '2026-12-03T10:00:00.000Z',
    );
  });

  // The outbox is server mode's queue; local mode never fills it.
  it('covers every table with data, and only those', async () => {
    const tables = await source.db.query<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT IN ('meta', 'schema_version', 'outbox') ORDER BY name",
    );
    expect(tables.map((row) => row.name)).toEqual([...TABLES].sort());
  });

  it('writes archived and soft-deleted rows too', () => {
    expect(file).toMatchObject({
      format: 'wealth-backup',
      version: 3,
      exportedAt: '2026-12-03T10:00:00.000Z',
    });
    expect(file.data.buckets.some((row) => row.archived === 1)).toBe(true);
    expect(file.data.goals.some((row) => row.deleted_at !== null)).toBe(true);
    expect(file.data.recurring.some((row) => row.deleted_at !== null)).toBe(
      true,
    );
    expect(file.data.goal_photos).toHaveLength(3);
    expect(file.data.recurring_skips).toHaveLength(1);
    expect(file.data.account_valuations).toHaveLength(2);
    expect(file.data.assets).toHaveLength(2);
    expect(file.data.balance_adjustments.length).toBeGreaterThan(0);
  });

  it('round-trips every table byte for byte into another device', async () => {
    const target = await open();
    await target.store.createAccount({
      name: 'To be replaced',
      type: 'SAVINGS',
      currentAmount: '1.00',
    });
    const ownId = await deviceIdOf(target.db);

    await restore(target, JSON.stringify(file));

    const again = await exportBackup(target.db, target.files, file.exportedAt);
    expect(JSON.stringify(again.data)).toBe(JSON.stringify(file.data));
    expect(await deviceIdOf(target.db)).toBe(ownId);
    expect(again.deviceId).toBe(ownId);
    const { userId: _a, ...before } = await source.store.dashboard();
    const { userId: _b, ...after } = await target.store.dashboard();
    expect(after).toEqual(before);
    expect(await target.store.transactions(0)).toEqual(
      await source.store.transactions(0),
    );
    expect(await target.store.assets()).toEqual(await source.store.assets());
    const broker = after.accounts.find((item) => item.name === 'Broker')!.id;
    const valued = await target.store.valuations(broker);
    expect(valued).toEqual(await source.store.valuations(broker));
    expect(valued[0].lines).toEqual([
      { assetId: WORLD, value: 600 },
      { assetId: CASH, value: 50.1 },
    ]);
  });

  it('says what a backup holds before importing it', async () => {
    const target = await open();
    const opened = await readBackup(target.db, JSON.stringify(file));
    expect(opened.ok && opened.contents).toEqual({
      accounts: 2,
      movements: 4,
      from: '2026-01-15',
      to: TODAY,
      exportedAt: '2026-12-03T10:00:00.000Z',
    });
    expect(await target.db.query('SELECT * FROM transactions')).toEqual([]);
  });

  // Columns added by a later migration, such as version (2), are nullable;
  // a backup from before that update has none of them.
  it('imports a backup from before a later nullable column', async () => {
    const older = structuredClone(file);
    for (const row of older.data.accounts) delete row.version;
    for (const row of older.data.buckets) delete row.version;
    const target = await open();
    await restore(target, JSON.stringify(older));
    expect((await target.store.dashboard()).totalAmount).toBe(
      (await source.store.dashboard()).totalAmount,
    );
    expect(
      await target.db.query('SELECT DISTINCT version FROM accounts'),
    ).toEqual([{ version: null }]);
  });

  it('carries the photos not deleted, leaving out one whose bytes are gone', async () => {
    expect(file.photos).toEqual({ [PHOTO]: JPEG });
    const target = await open();
    await restore(target, JSON.stringify(file));
    expect(await target.files.get(PHOTO)).toBe(JPEG);
    const completed = await target.store.completedGoals();
    expect(completed).toEqual(await source.store.completedGoals());
    expect(completed[0].photos).toEqual([PHOTO, LOST_PHOTO]);
  });

  // The fixture is a file the app wrote before goals had photos.
  it('imports a version 1 file, which has no photos', async () => {
    expect(version1.version).toBe(1);
    expect(version1.data).not.toHaveProperty('goal_photos');
    const target = await open();
    const opened = await restore(target, JSON.stringify(version1));
    expect(opened.contents).toMatchObject({ accounts: 2, movements: 3 });
    const again = await exportBackup(target.db, target.files, 'x');
    expect(again).toMatchObject({ version: 3, photos: {} });
    expect(again.data).toMatchObject(version1.data);
    expect(again.data.goal_photos).toEqual([]);
    expect(again.data.assets).toEqual([]);
  });

  // The fixture is a file the app wrote before valuations had assets.
  it('imports a version 2 file, whose valuations have no assets', async () => {
    expect(version2.version).toBe(2);
    expect(version2.data).not.toHaveProperty('assets');
    expect(version2.data.account_valuations).toHaveLength(2);
    const target = await open();
    await restore(target, JSON.stringify(version2));
    const again = await exportBackup(target.db, target.files, 'x');
    expect(again.version).toBe(3);
    expect(again.data).toMatchObject(version2.data);
    expect(again.data.assets).toEqual([]);
    expect(again.photos).toEqual(version2.photos);
    const broker = (await target.store.dashboard()).accounts.find(
      (item) => item.type === 'INVESTMENT',
    )!;
    expect(await target.store.valuations(broker.id)).toMatchObject([
      { value: 655.25, valuedAt: '2026-11-30', lines: [] },
      { value: 510, valuedAt: '2026-10-31', lines: [] },
    ]);
  });

  it('imports no row when a photo cannot be saved', async () => {
    const target = await open();
    const opened = await readBackup(target.db, JSON.stringify(file));
    if (!opened.ok) throw new Error(opened.reason);
    const full = {
      ...target.files,
      put: async () => {
        throw new Error('disk full');
      },
    };
    await expect(importBackup(target.db, full, opened.backup)).rejects.toThrow(
      'disk full',
    );
    expect((await target.store.dashboard()).accounts).toEqual([]);
  });

  it('counts the import as the last export', async () => {
    const target = await open();
    await restore(target, JSON.stringify(file));
    expect(
      (await backupsOn(target.db, target.files).state()).lastExportAt,
    ).toBe(file.exportedAt);
  });
});

const lines = (...items: [string, number][]) =>
  JSON.stringify(items.map(([assetId, value]) => ({ assetId, value })));

describe('a wrong file', () => {
  let db: Db;
  let files: PhotoFiles;
  let file: Backup;
  let before: string;

  beforeEach(async () => {
    const source = await open();
    await fill(source);
    file = await exportBackup(
      source.db,
      source.files,
      '2026-12-03T10:00:00.000Z',
    );
    const target = await open();
    await target.store.createAccount({
      name: 'Mine',
      type: 'SAVINGS',
      currentAmount: '7.00',
    });
    ({ db, files } = target);
    before = JSON.stringify((await exportBackup(db, files, 'x')).data);
  });

  const unchanged = async () =>
    expect(JSON.stringify((await exportBackup(db, files, 'x')).data)).toBe(
      before,
    );

  const changed = (change: (copy: Backup) => unknown) => {
    const copy = structuredClone(file);
    change(copy);
    return JSON.stringify(copy);
  };

  it.each([
    ['not JSON', '{"format": "wealth-backup",', 'unreadable'],
    ['another JSON file', '{"name": "package"}', 'notBackup'],
    ['a list', '[]', 'notBackup'],
    ['a newer version', () => changed((copy) => (copy.version = 4)), 'version'],
    [
      'a table missing',
      () =>
        changed((copy) => delete (copy.data as Partial<Backup['data']>).goals),
      'damaged',
    ],
    [
      'an extra table',
      () =>
        changed((copy) => ((copy.data as Record<string, unknown>).users = [])),
      'damaged',
    ],
    [
      'a version 3 file without assets',
      () =>
        changed((copy) => delete (copy.data as Partial<Backup['data']>).assets),
      'damaged',
    ],
    ...(
      [
        ['that are not JSON', '{'],
        ['that are not a list', '{}'],
        ['of an asset it does not have', lines([PHOTO, 1])],
        ['that repeat an asset', lines([WORLD, 1], [WORLD, 2])],
        ['worth nothing', lines([WORLD, 0])],
        ['over the value', lines([WORLD, 700_01])],
      ] as const
    ).map(
      ([what, text]) =>
        [
          `lines ${what}`,
          () =>
            changed((copy) => {
              const row = copy.data.account_valuations.find(
                (item) => item.value === 700_00,
              )!;
              row.lines = text;
            }),
          'damaged',
        ] as [string, () => string, string],
    ),
    [
      'a column missing',
      () => changed((copy) => delete copy.data.accounts[0].name),
      'damaged',
    ],
    [
      'an extra column',
      () => changed((copy) => (copy.data.accounts[0].user_id = 'u')),
      'damaged',
    ],
    [
      'money as text',
      () =>
        changed((copy) => (copy.data.transactions[0].transaction_amount = '5')),
      'damaged',
    ],
    [
      'money with cents after the point',
      () =>
        changed((copy) => (copy.data.transactions[0].transaction_amount = 5.5)),
      'damaged',
    ],
    [
      'a required value missing',
      () => changed((copy) => (copy.data.accounts[0].created_at = null)),
      'damaged',
    ],
    [
      'a version 1 file with a table missing',
      () => {
        const { goals: _, ...data } = version1.data;
        return JSON.stringify({ ...version1, data });
      },
      'damaged',
    ],
    [
      'no photos',
      () => changed((copy) => delete (copy as Partial<Backup>).photos),
      'damaged',
    ],
    [
      'photos in a list',
      () => changed((copy) => (copy.photos = [JPEG] as never)),
      'damaged',
    ],
    [
      'a photo that is not text',
      () => changed((copy) => (copy.photos[PHOTO] = 5 as never)),
      'damaged',
    ],
    [
      'a photo that is not base64',
      () => changed((copy) => (copy.photos[PHOTO] = '/9j/4AA!')),
      'damaged',
    ],
    [
      'a photo that is not a JPEG',
      () => changed((copy) => (copy.photos[PHOTO] = 'iVBORw0KGgo=')),
      'damaged',
    ],
    [
      'a photo of a deleted row',
      () => changed((copy) => (copy.photos[DELETED_PHOTO] = JPEG)),
      'damaged',
    ],
    [
      'a photo named as a path',
      () =>
        changed((copy) => {
          copy.data.goal_photos[0].id = '../photo';
          copy.photos = { '../photo': JPEG };
        }),
      'damaged',
    ],
    [
      'no export date',
      () => changed((copy) => (copy.exportedAt = 'yesterday')),
      'damaged',
    ],
  ])('refuses %s before anything changes', async (_, text, reason) => {
    const opened = await readBackup(
      db,
      typeof text === 'function' ? text() : text,
    );
    expect(opened).toEqual({ ok: false, reason });
    expect(await files.get(PHOTO)).toBeNull();
    await unchanged();
  });

  it('leaves the old data when the import fails halfway', async () => {
    // Every row has its shape, but a bucket points at an account the file
    // does not have, so the database refuses it after the accounts went in.
    const opened = await readBackup(
      db,
      changed((copy) => (copy.data.buckets[0].account_id = 'nowhere')),
    );
    if (!opened.ok) throw new Error(opened.reason);
    await expect(importBackup(db, files, opened.backup)).rejects.toThrow();
    await unchanged();
  });
});

describe('exporting from the screens', () => {
  it('hands over the file, then records the export', async () => {
    const { db, store, files } = await open();
    await fill({ store, files });
    const save = vi.fn(async () => undefined);
    const backups = backupsOn(
      db,
      files,
      save,
      () => new Date('2026-12-03T10:00:00.000Z'),
    );

    await backups.export();

    const [[name, text]] = save.mock.calls as unknown as [string, string][];
    expect(name).toMatch(/^wealth-backup-\d{4}-\d{2}-\d{2}\.json$/);
    expect(JSON.parse(text)).toEqual(
      await exportBackup(db, files, '2026-12-03T10:00:00.000Z'),
    );
    expect((await backups.state()).lastExportAt).toBe(
      '2026-12-03T10:00:00.000Z',
    );
  });

  it('records nothing when the person closes the share sheet', async () => {
    const { db, store, files } = await open();
    await fill({ store, files });
    const backups = backupsOn(db, files, async () => {
      throw new Error('Share canceled');
    });

    const error = await backups.export().catch((e: unknown) => e);

    expect(cancelled(error)).toBe(true);
    expect((await backups.state()).lastExportAt).toBeNull();
  });
});

describe('the reminder', () => {
  const at = (day: string) => new Date(`${day}T12:00:00.000Z`);
  const state = (
    dataSince: string | null,
    lastExportAt: string | null = null,
    dismissedAt: string | null = null,
  ) => ({ dataSince, lastExportAt, dismissedAt });

  it.each([
    ['no data yet', state(null), false],
    ['data for 29 days, never exported', state('2026-11-04T12:00:00Z'), false],
    ['data for 30 days, never exported', state('2026-11-03T12:00:00Z'), true],
    [
      'exported 10 days ago',
      state('2025-01-01T00:00:00Z', '2026-11-23T12:00:00Z'),
      false,
    ],
    [
      'exported 31 days ago',
      state('2025-01-01T00:00:00Z', '2026-11-02T12:00:00Z'),
      true,
    ],
    [
      'exported 40 days ago, put away 5 days ago',
      state(
        '2025-01-01T00:00:00Z',
        '2026-10-24T12:00:00Z',
        '2026-11-28T12:00:00Z',
      ),
      false,
    ],
  ])('with %s: %s', (_, value, due) => {
    expect(reminderDue(value, at(TODAY))).toBe(due);
  });

  it('starts once the first account exists and stops when put away', async () => {
    const { db, store, files } = await open();
    const later = new Date(Date.now() + 31 * 86_400_000);
    const backups = backupsOn(
      db,
      files,
      async () => undefined,
      () => later,
    );
    expect(reminderDue(await backups.state(), later)).toBe(false);

    await store.createAccount({
      name: 'Bank',
      type: 'SAVINGS',
      currentAmount: '0',
    });
    expect(reminderDue(await backups.state(), later)).toBe(true);

    await backups.dismissReminder();
    expect(reminderDue(await backups.state(), later)).toBe(false);
  });
});
