import { request } from '@/lib/api';
import { today } from '@/lib/format';
import type { Db } from '@/lib/local/db';
import {
  openPhotoFiles,
  type PhotoFiles,
  type SweptPhotoFiles,
} from '@/lib/local/photo-files';
import type { LocalStore } from '@/lib/local/store';
import { storedMode } from '@/lib/mode';
import { serverUrl } from '@/lib/server';
import type { ServerStore } from '@/lib/store/server';
import type { DeviceStore } from '@/lib/store/types';

export type { DeviceReads, WealthStore, YearFlow } from '@/lib/store/types';
export type { ServerStore } from '@/lib/store/server';

let opening: Promise<LocalStore> | undefined;
let device: Db | undefined;
let local: LocalStore | undefined;
// Server mode's stores, by server address: each keeps its copy in a
// database of its own, so two servers' data never mix.
const servers = new Map<string, Promise<ServerStore>>();
const openedServers = new Map<string, ServerStore>();
const serverFiles = new Map<string, PhotoFiles>();
let localFiles: Promise<PhotoFiles> | undefined;

// Deletes the photo files nothing in `db` names: neither a photo's row nor a
// change in the outbox, waiting or refused. One that cannot be deleted now is
// found again on the next open, so this never keeps a database shut.
async function sweep(db: Db, files: SweptPhotoFiles) {
  try {
    const rows = await db.query<{ id: string }>(
      `SELECT id FROM goal_photos WHERE deleted_at IS NULL UNION
       SELECT json_extract(args, '$[1].id') FROM outbox
       WHERE call = 'createGoalPhoto'`,
    );
    await files.sweep(rows.map((row) => row.id));
  } catch {
    /* The next open tries again. */
  }
}

// The store on this device's database. Loaded on demand. In the browser only
// the tab that holds the writer lock (lib/local/writer-lock.ts) may open it.
// Later calls get the same store; a failed open is tried again.
export function openLocal(): Promise<LocalStore> {
  opening ??= (async () => {
    const [{ openDeviceDb }, { openLocalStore }] = await Promise.all([
      import('@/lib/local/capacitor-db'),
      import('@/lib/local/store'),
    ]);
    device = await openDeviceDb();
    local = await openLocalStore(device, today);
    return local;
  })().catch((error: unknown) => {
    opening = undefined;
    throw error;
  });
  return opening;
}

// The device's own database, for what reads it whole: moving its data to a
// server (lib/move.ts).
export async function openLocalDb(): Promise<Db> {
  await openLocal();
  return device!;
}

// The bytes of this device's own photos.
export function openLocalFiles(): Promise<PhotoFiles> {
  localFiles ??= (async () => {
    const [db, { DEVICE_DB }] = await Promise.all([
      openLocalDb(),
      import('@/lib/local/capacitor-db'),
    ]);
    const files = await openPhotoFiles(DEVICE_DB);
    await sweep(db, files);
    return files;
  })().catch((error: unknown) => {
    localFiles = undefined;
    throw error;
  });
  return localFiles;
}

// The database server mode keeps a server's copy in: a name of its own per
// address, made of letters and digits so it is a valid file name.
export async function serverDbName(url: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(url),
  );
  const hex = Array.from(new Uint8Array(digest).slice(0, 16), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  return `wealth-server-${hex}`;
}

// The store for the server at the address in use. Any tab may open it: the
// copy holds nothing the server does not, so the last tab to save it loses
// nothing. Later calls get the same store; a failed open is tried again.
export function openServer(url = serverUrl()): Promise<ServerStore> {
  let store = servers.get(url);
  if (!store) {
    store = (async () => {
      const [{ openDeviceDb }, { openServerStore }] = await Promise.all([
        import('@/lib/local/capacitor-db'),
        import('@/lib/store/server'),
      ]);
      const name = await serverDbName(url);
      const db = await openDeviceDb(name);
      const files = await openPhotoFiles(name);
      await sweep(db, files);
      const opened = await openServerStore(db, request, today, files);
      openedServers.set(url, opened);
      serverFiles.set(url, files);
      return opened;
    })().catch((error: unknown) => {
      servers.delete(url);
      throw error;
    });
    servers.set(url, store);
  }
  return store;
}

// The bytes of the photos that server's copy names: those added here, and
// those fetched from it to be shown.
export async function openServerFiles(url = serverUrl()): Promise<PhotoFiles> {
  await openServer(url);
  return serverFiles.get(url)!;
}

// Resolves once every change already sent to this device's database is
// saved: its statements run one after another, so a read queued behind them
// finishes last.
export async function localSaved(): Promise<void> {
  await opening?.catch(() => undefined);
  await device?.query('SELECT 1');
}

// The store the app reads and writes through, by the mode in use, once
// openLocal or openServer has resolved for it.
export function currentStore(): DeviceStore {
  const store =
    storedMode()?.kind === 'local' ? local : openedServers.get(serverUrl());
  if (!store) throw new Error('The data on this device is not open yet.');
  return store;
}
