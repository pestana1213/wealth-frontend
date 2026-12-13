// @vitest-environment node
import './node-page';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  backupsOn,
  cancelled,
  exportBackup,
  importBackup,
  readBackup,
  reminderDue,
  TABLES,
  type Backup,
} from '@/lib/local/backup';
import type { Db } from '@/lib/local/db';
import { openNodeDb } from '@/lib/local/node-db';
import { openLocalStore, type LocalStore } from '@/lib/local/store';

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
  return { db, store };
}

// One of everything the tables can hold, archived and deleted rows included.
async function fill(store: LocalStore) {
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
async function restore(db: Db, text: string) {
  const opened = await readBackup(db, text);
  if (!opened.ok) throw new Error(opened.reason);
  await importBackup(db, opened.backup);
  return opened;
}

describe('export and import', () => {
  let source: Awaited<ReturnType<typeof open>>;
  let file: Backup;

  beforeEach(async () => {
    source = await open();
    await fill(source.store);
    file = await exportBackup(source.db, '2026-12-03T10:00:00.000Z');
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
      version: 1,
      exportedAt: '2026-12-03T10:00:00.000Z',
    });
    expect(file.data.buckets.some((row) => row.archived === 1)).toBe(true);
    expect(file.data.goals.some((row) => row.deleted_at !== null)).toBe(true);
    expect(file.data.recurring.some((row) => row.deleted_at !== null)).toBe(
      true,
    );
    expect(file.data.recurring_skips).toHaveLength(1);
    expect(file.data.account_valuations).toHaveLength(1);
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

    await restore(target.db, JSON.stringify(file));

    const again = await exportBackup(target.db, file.exportedAt);
    expect(JSON.stringify(again.data)).toBe(JSON.stringify(file.data));
    expect(await deviceIdOf(target.db)).toBe(ownId);
    expect(again.deviceId).toBe(ownId);
    const { userId: _a, ...before } = await source.store.dashboard();
    const { userId: _b, ...after } = await target.store.dashboard();
    expect(after).toEqual(before);
    expect(await target.store.transactions(0)).toEqual(
      await source.store.transactions(0),
    );
  });

  it('says what a backup holds before importing it', async () => {
    const target = await open();
    const opened = await readBackup(target.db, JSON.stringify(file));
    expect(opened.ok && opened.contents).toEqual({
      accounts: 2,
      movements: 3,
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
    await restore(target.db, JSON.stringify(older));
    expect((await target.store.dashboard()).totalAmount).toBe(
      (await source.store.dashboard()).totalAmount,
    );
    expect(
      await target.db.query('SELECT DISTINCT version FROM accounts'),
    ).toEqual([{ version: null }]);
  });

  it('counts the import as the last export', async () => {
    const target = await open();
    await restore(target.db, JSON.stringify(file));
    expect((await backupsOn(target.db).state()).lastExportAt).toBe(
      file.exportedAt,
    );
  });
});

describe('a wrong file', () => {
  let db: Db;
  let file: Backup;
  let before: string;

  beforeEach(async () => {
    const source = await open();
    await fill(source.store);
    file = await exportBackup(source.db, '2026-12-03T10:00:00.000Z');
    const target = await open();
    await target.store.createAccount({
      name: 'Mine',
      type: 'SAVINGS',
      currentAmount: '7.00',
    });
    db = target.db;
    before = JSON.stringify((await exportBackup(db, 'x')).data);
  });

  const unchanged = async () =>
    expect(JSON.stringify((await exportBackup(db, 'x')).data)).toBe(before);

  const changed = (change: (copy: Backup) => unknown) => {
    const copy = structuredClone(file);
    change(copy);
    return JSON.stringify(copy);
  };

  it.each([
    ['not JSON', '{"format": "wealth-backup",', 'unreadable'],
    ['another JSON file', '{"name": "package"}', 'notBackup'],
    ['a list', '[]', 'notBackup'],
    ['a newer version', () => changed((copy) => (copy.version = 2)), 'version'],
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
    await expect(importBackup(db, opened.backup)).rejects.toThrow();
    await unchanged();
  });
});

describe('exporting from the screens', () => {
  it('hands over the file, then records the export', async () => {
    const { db, store } = await open();
    await fill(store);
    const save = vi.fn(async () => undefined);
    const backups = backupsOn(
      db,
      save,
      () => new Date('2026-12-03T10:00:00.000Z'),
    );

    await backups.export();

    const [[name, text]] = save.mock.calls as unknown as [string, string][];
    expect(name).toMatch(/^wealth-backup-\d{4}-\d{2}-\d{2}\.json$/);
    expect(JSON.parse(text)).toEqual(
      await exportBackup(db, '2026-12-03T10:00:00.000Z'),
    );
    expect((await backups.state()).lastExportAt).toBe(
      '2026-12-03T10:00:00.000Z',
    );
  });

  it('records nothing when the person closes the share sheet', async () => {
    const { db, store } = await open();
    await fill(store);
    const backups = backupsOn(db, async () => {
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
    const { db, store } = await open();
    const later = new Date(Date.now() + 31 * 86_400_000);
    const backups = backupsOn(
      db,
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
