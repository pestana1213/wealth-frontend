import { today } from '@/lib/format';
import type { Db, SqlValue } from '@/lib/local/db';
import type { PhotoFiles } from '@/lib/local/photo-files';
import { uuid } from '@/lib/local/rules/input';
import { FORMAT_VERSION } from '@/lib/local/schema';
import { isNative } from '@/lib/platform';

/*
 * A backup is one JSON file the person keeps wherever they like:
 *
 *   { format: 'wealth-backup', version, exportedAt, deviceId,
 *     data: { <table>: [<row>, ...], ... },
 *     photos: { <photo id>: <base64 JPEG>, ... } }
 *
 * `data` holds every row of every table, archived and soft-deleted ones
 * included, column for column as SQLite has it. meta stays out: its device id
 * is `deviceId` and its format version is `version`. `photos` holds the bytes
 * of the photos not deleted, except any missing on this device. Files of the
 * versions before still import: version 2 is from before assets and has no
 * assets table, and version 1 from before goals had photos, so it has neither
 * `photos` nor the goal_photos table either.
 *
 * Importing replaces everything on this device with the file's rows, in one
 * transaction. The device keeps its own device id: two devices restored from
 * one file are still two devices, which is what a later sync needs to tell
 * their changes apart. The rows keep their ids, so the history stays the same
 * history.
 */

const FORMAT = 'wealth-backup';

// Every table with the person's data, in an order rows can be inserted in:
// each table references only tables before it, in a foreign key or, for the
// assets a valuation's lines name, in text.
export const TABLES = [
  'accounts',
  'buckets',
  'goals',
  'goal_photos',
  'recurring',
  'recurring_skips',
  'transactions',
  'assets',
  'account_valuations',
  'balance_adjustments',
] as const;
export type Table = (typeof TABLES)[number];

// The versions this app reads, each with the tables its files do not have:
// those read as empty.
const MISSING: ReadonlyMap<unknown, readonly Table[]> = new Map([
  [1, ['goal_photos', 'assets']],
  [2, ['assets']],
  [FORMAT_VERSION, []],
]);

export type Row = Record<string, SqlValue>;

export type Backup = {
  format: typeof FORMAT;
  version: number;
  exportedAt: string;
  deviceId: string;
  data: Record<Table, Row[]>;
  photos: Record<string, string>;
};

// A backup read from a file that matches this database's tables row for row.
// Only such a backup can be imported.
declare const checked: unique symbol;
export type CheckedBackup = Backup & { readonly [checked]: true };

// What a backup holds, to show before it replaces anything.
export type Contents = {
  accounts: number;
  movements: number;
  // The first and last movement's dates (yyyy-mm-dd), null without any.
  from: string | null;
  to: string | null;
  exportedAt: string;
};

// Why a file was refused. Nothing on the device has changed.
export type Refusal = 'unreadable' | 'notBackup' | 'version' | 'damaged';

export type Opened =
  | { ok: true; backup: CheckedBackup; contents: Contents }
  | { ok: false; reason: Refusal };

// When the person last exported, and whether there is anything to export.
export type BackupState = {
  lastExportAt: string | null;
  // When the reminder was last put away.
  dismissedAt: string | null;
  // When the first account was made: there is data from then on.
  dataSince: string | null;
};

const LAST_EXPORT = 'last_export_at';
const DISMISSED = 'backup_reminder_dismissed_at';
const REMINDER_MS = 30 * 86_400_000;

export const backupFileName = (day: string) => `wealth-backup-${day}.json`;

// The photos a backup has rows for, deleted ones left out.
const photoIds = (data: Backup['data']): string[] =>
  data.goal_photos
    .filter((row) => row.deleted_at === null)
    .map((row) => String(row.id));

export async function exportBackup(
  db: Db,
  files: PhotoFiles,
  exportedAt: string,
): Promise<Backup> {
  const rows = await db.transaction(async (tx) => {
    const [{ value: deviceId }] = await tx.query<{ value: string }>(
      "SELECT value FROM meta WHERE key = 'device_id'",
    );
    const data = {} as Record<Table, Row[]>;
    for (const table of TABLES)
      data[table] = await tx.query<Row>(`SELECT * FROM ${table} ORDER BY id`);
    return {
      format: FORMAT as typeof FORMAT,
      version: FORMAT_VERSION,
      exportedAt,
      deviceId,
      data,
    };
  });
  const photos: Record<string, string> = {};
  for (const id of photoIds(rows.data)) {
    const bytes = await files.get(id);
    if (bytes !== null) photos[id] = bytes;
  }
  return { ...rows, photos };
}

type Column = { name: string; type: string; required: boolean };

async function columnsOf(db: Db): Promise<Record<Table, Column[]>> {
  const columns = {} as Record<Table, Column[]>;
  for (const table of TABLES) {
    const info = await db.query<{
      name: string;
      type: string;
      notnull: number;
      pk: number;
    }>(`PRAGMA table_info(${table})`);
    columns[table] = info.map((column) => ({
      name: column.name,
      type: column.type.toUpperCase(),
      required: column.notnull === 1 || column.pk > 0,
    }));
  }
  return columns;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function fits(value: unknown, column: Column) {
  if (value === null) return !column.required;
  if (column.type === 'INTEGER') return Number.isSafeInteger(value);
  return typeof value === 'string';
}

// A backup made before a migration added a nullable column has no value for
// it; the column reads as null. Every other column must be there, and nothing
// else may be.
function rowsFit(rows: unknown, columns: Column[]): rows is Row[] {
  if (!Array.isArray(rows)) return false;
  const names = new Set(columns.map((column) => column.name));
  return rows.every(
    (row) =>
      isObject(row) &&
      Object.keys(row).every((key) => names.has(key)) &&
      columns.every((column) =>
        Object.hasOwn(row, column.name)
          ? fits(row[column.name], column)
          : !column.required,
      ),
  );
}

const filled = (rows: Row[], columns: Column[]): Row[] =>
  rows.map((row) =>
    Object.fromEntries(
      columns.map((column) => [column.name, row[column.name] ?? null]),
    ),
  );

// Lines name assets by id inside text, which no foreign key checks: each is
// one of the file's assets, named once, and together they fit in the value.
function linesFit(data: Backup['data']): boolean {
  const assets = new Set(data.assets.map((row) => row.id));
  return data.account_valuations.every(({ lines, value }) => {
    if (lines === null) return true;
    let given: unknown;
    try {
      given = JSON.parse(String(lines));
    } catch {
      return false;
    }
    if (!Array.isArray(given) || !given.every(isObject)) return false;
    const named = given.map((line) => line.assetId);
    const values = given.map((line) => line.value);
    return (
      named.every((id) => typeof id === 'string' && assets.has(id)) &&
      new Set(named).size === named.length &&
      values.every((part) => Number.isSafeInteger(part) && Number(part) > 0) &&
      values.reduce<number>((total, part) => total + Number(part), 0) <=
        Number(value)
    );
  });
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
// The three bytes every JPEG starts with, FF D8 FF.
const JPEG = '/9j/';

// JPEGs only, and only for photos the file has rows for. An id names a file
// on this device, so it must be an id and nothing else.
function photosFit(
  value: unknown,
  data: Backup['data'],
): value is Backup['photos'] {
  if (!isObject(value)) return false;
  const ids = new Set(photoIds(data));
  return Object.entries(value).every(
    ([id, bytes]) =>
      ids.has(id) &&
      typeof uuid(id) === 'string' &&
      typeof bytes === 'string' &&
      bytes.startsWith(JPEG) &&
      bytes.length % 4 === 0 &&
      BASE64.test(bytes),
  );
}

function contentsOf(backup: Backup): Contents {
  const live = (rows: Row[]) => rows.filter((row) => row.deleted_at === null);
  const days = live(backup.data.transactions)
    .map((row) => String(row.occurred_at))
    .sort();
  return {
    accounts: live(backup.data.accounts).length,
    movements: days.length,
    from: days[0] ?? null,
    to: days.at(-1) ?? null,
    exportedAt: backup.exportedAt,
  };
}

// Reads a file the person picked, checking all of it against this database's
// tables. Changes nothing.
export async function readBackup(db: Db, text: string): Promise<Opened> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
  if (!isObject(value) || value.format !== FORMAT)
    return { ok: false, reason: 'notBackup' };
  const missing = MISSING.get(value.version);
  if (!missing) return { ok: false, reason: 'version' };
  const { exportedAt, deviceId, data } = value;
  if (
    typeof exportedAt !== 'string' ||
    Number.isNaN(Date.parse(exportedAt)) ||
    typeof deviceId !== 'string' ||
    !isObject(data) ||
    Object.keys(data).length !== TABLES.length - missing.length
  )
    return { ok: false, reason: 'damaged' };
  const columns = await columnsOf(db);
  const rows = {} as Backup['data'];
  for (const table of TABLES) {
    const given = missing.includes(table) ? [] : data[table];
    if (!rowsFit(given, columns[table]))
      return { ok: false, reason: 'damaged' };
    rows[table] = filled(given, columns[table]);
  }
  if (!linesFit(rows)) return { ok: false, reason: 'damaged' };
  const photos = value.version === 1 ? {} : value.photos;
  if (!photosFit(photos, rows)) return { ok: false, reason: 'damaged' };
  const backup = {
    format: FORMAT,
    version: FORMAT_VERSION,
    exportedAt,
    deviceId,
    data: rows,
    photos,
  } as CheckedBackup;
  return { ok: true, backup, contents: contentsOf(backup) };
}

// SQLite's smallest limit on the values one statement may take.
const MAX_VALUES = 999;

// Many rows per statement: on Android and in the browser each statement is
// one call across the plugin's bridge, so 5 000 single-row inserts would take
// minutes on a slow phone.
export async function insert(tx: Db, table: Table, rows: Row[]) {
  if (!rows.length) return;
  const columns = Object.keys(rows[0]);
  const placeholders = `(${columns.map(() => '?').join(', ')})`;
  const perStatement = Math.floor(MAX_VALUES / columns.length);
  for (let start = 0; start < rows.length; start += perStatement) {
    const chunk = rows.slice(start, start + perStatement);
    await tx.run(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES ${chunk.map(() => placeholders).join(', ')}`,
      chunk.flatMap((row) => columns.map((column) => row[column])),
    );
  }
}

// Replaces every row on this device with the backup's, in one transaction: if
// any row is refused, nothing changes. The device keeps its own id; the
// backup counts as this data's last export. The photos' bytes are saved
// first, so no row is there without the bytes the file has; those a failed
// import leaves behind are swept on a later open.
export async function importBackup(
  db: Db,
  files: PhotoFiles,
  backup: CheckedBackup,
) {
  for (const [id, bytes] of Object.entries(backup.photos))
    await files.put(id, bytes);
  await db.transaction(async (tx) => {
    for (const table of [...TABLES].reverse())
      await tx.run(`DELETE FROM ${table}`);
    for (const table of TABLES) {
      const rows = backup.data[table];
      // A reversal references the movement it reverses, which a reversal
      // never is, so the movements it points at go in first.
      await insert(
        tx,
        table,
        table === 'transactions'
          ? [
              ...rows.filter((row) => row.reversal_of === null),
              ...rows.filter((row) => row.reversal_of !== null),
            ]
          : rows,
      );
    }
    await setMeta(tx, LAST_EXPORT, backup.exportedAt);
  });
}

async function setMeta(db: Db, key: string, value: string) {
  await db.run('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', [
    key,
    value,
  ]);
}

export async function backupState(db: Db): Promise<BackupState> {
  const [state] = await db.query<BackupState>(
    `SELECT
      (SELECT value FROM meta WHERE key = '${LAST_EXPORT}') AS lastExportAt,
      (SELECT value FROM meta WHERE key = '${DISMISSED}') AS dismissedAt,
      (SELECT MIN(created_at) FROM accounts) AS dataSince`,
  );
  return state;
}

// Due once there is data and 30 days have passed since the last export (or
// since the data began, before any) and since the reminder was last put away.
export function reminderDue(state: BackupState, now: Date): boolean {
  if (!state.dataSince) return false;
  const since = Math.max(
    Date.parse(state.lastExportAt ?? state.dataSince),
    state.dismissedAt ? Date.parse(state.dismissedAt) : 0,
  );
  return now.getTime() - since >= REMINDER_MS;
}

// Characters per call when a file is written on Android.
const PIECE = 1_000_000;

// The text in pieces that join back into it, none ending inside a character
// that takes two UTF-16 units, which would be written as two broken ones.
export function pieces(text: string, size = PIECE): string[] {
  const found: string[] = [];
  for (let start = 0; start < text.length;) {
    let end = Math.min(text.length, start + size);
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end += 1;
    found.push(text.slice(start, end));
    start = end;
  }
  return found;
}

// Hands the file to the person: the share sheet on Android, a download in
// the browser. Rejects when the person closes the share sheet.
async function saveFile(name: string, text: string) {
  if (isNative()) {
    const [{ Directory, Encoding, Filesystem }, { Share }] = await Promise.all([
      import('@capacitor/filesystem'),
      import('@capacitor/share'),
    ]);
    const file = {
      path: name,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    };
    // In pieces: a hundred photos in one call run Android out of memory.
    const { uri } = await Filesystem.writeFile({ ...file, data: '' });
    for (const data of pieces(text))
      await Filesystem.appendFile({ ...file, data });
    await Share.share({ title: name, files: [uri] });
    return;
  }
  const url = URL.createObjectURL(
    new Blob([text], { type: 'application/json' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // The download has its own copy once it starts.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// Android's share sheet, closed without picking anything.
export const cancelled = (error: unknown) =>
  error instanceof Error && /cancel/i.test(error.message);

// What the screens do with backups, on this device's database.
export type Backups = {
  state(): Promise<BackupState>;
  // Writes the file and hands it over, then records the export. Rejects,
  // recording nothing, when the person cancels (see `cancelled`).
  export(): Promise<void>;
  open(text: string): Promise<Opened>;
  restore(backup: CheckedBackup): Promise<void>;
  dismissReminder(): Promise<void>;
};

export function backupsOn(
  db: Db,
  files: PhotoFiles,
  save: (name: string, text: string) => Promise<void> = saveFile,
  now: () => Date = () => new Date(),
): Backups {
  return {
    state: () => backupState(db),
    export: async () => {
      const exportedAt = now().toISOString();
      const backup = await exportBackup(db, files, exportedAt);
      await save(backupFileName(today()), JSON.stringify(backup));
      await setMeta(db, LAST_EXPORT, exportedAt);
    },
    open: (text) => readBackup(db, text),
    restore: (backup) => importBackup(db, files, backup),
    dismissReminder: () => setMeta(db, DISMISSED, now().toISOString()),
  };
}

// The backups of the database on this device. Only for the page that has it
// open (lib/store's openLocal).
export async function deviceBackups(): Promise<Backups> {
  const [{ openDeviceDb }, { openLocalFiles }] = await Promise.all([
    import('@/lib/local/capacitor-db'),
    import('@/lib/store'),
  ]);
  return backupsOn(await openDeviceDb(), await openLocalFiles());
}

let persisting: Promise<boolean> | undefined;

// Asks the browser to keep this site's storage when space runs low, once per
// page. Resolves whether it will. An Android app's files are its own.
export function keepStorage(): Promise<boolean> {
  if (isNative()) return Promise.resolve(true);
  persisting ??= (
    navigator.storage?.persist?.() ?? Promise.resolve(false)
  ).catch(() => false);
  return persisting;
}
