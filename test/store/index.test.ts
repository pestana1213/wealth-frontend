// @vitest-environment node
import '../local/node-page';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Db } from '@/lib/local/db';
import type { SweptPhotoFiles } from '@/lib/local/photo-files';
import type { Mode } from '@/lib/mode';
import { queue, refuse } from '@/lib/store/outbox';

// The mode and the server's address live in localStorage, which the node
// environment lacks.
const mode = vi.hoisted(() => ({ current: null as Mode | null }));
vi.mock('@/lib/mode', () => ({ storedMode: () => mode.current }));
vi.mock('@/lib/server', () => ({
  serverUrl: () => (mode.current?.kind === 'server' ? mode.current.url : ''),
}));
// One in-memory database per name, as the device keeps one file per name.
const opened = vi.hoisted(() => new Map<string, Db>());
vi.mock('@/lib/local/capacitor-db', async () => {
  const { openNodeDb } = await import('@/lib/local/node-db');
  return {
    DEVICE_DB: 'wealth',
    openDeviceDb: async (name = 'wealth') => {
      if (!opened.has(name)) opened.set(name, openNodeDb());
      return opened.get(name)!;
    },
  };
});
// Photo files in memory, one place per name; `sweep` spares nothing here.
const files = vi.hoisted(() => new Map<string, SweptPhotoFiles>());
vi.mock('@/lib/local/photo-files', async (original) => {
  const actual = await original<typeof import('@/lib/local/photo-files')>();
  return {
    ...actual,
    openPhotoFiles: async (name: string) => {
      if (!files.has(name)) {
        const memory = actual.memoryPhotoFiles();
        files.set(name, { ...memory, sweep: (ids) => memory.keep(ids) });
      }
      return files.get(name)!;
    },
  };
});

let store: typeof import('@/lib/store');
beforeEach(async () => {
  vi.resetModules();
  opened.clear();
  files.clear();
  store = await import('@/lib/store');
});

it('readsTheServersCopyInServerModeOnceOpen', async () => {
  mode.current = { kind: 'server', url: 'https://w.example' };
  expect(() => store.currentStore()).toThrow(/not open/);
  const server = await store.openServer();
  expect(store.currentStore()).toBe(server);
  expect(await store.openServer()).toBe(server);
  expect(store.currentStore()).not.toHaveProperty('catchUpAuto');
});

it('keepsEachPlacesDataInADatabaseOfItsOwn', async () => {
  mode.current = { kind: 'server', url: 'https://a.example' };
  await store.openServer();
  mode.current = { kind: 'server', url: 'https://b.example' };
  await store.openServer();
  mode.current = { kind: 'local' };
  await store.openLocal();
  const names = [...opened.keys()];
  expect(names).toHaveLength(3);
  expect(names).toContain('wealth');
  expect(names).toContain(await store.serverDbName('https://a.example'));
  expect(names).toContain(await store.serverDbName('https://b.example'));
  for (const name of names) expect(name).toMatch(/^[a-z0-9-]+$/);
});

it('usesThisDevicesDataInLocalModeOnceOpen', async () => {
  mode.current = { kind: 'local' };
  expect(() => store.currentStore()).toThrow(/not open/);
  const local = await store.openLocal();
  expect(store.currentStore()).toBe(local);
  expect(await store.openLocal()).toBe(local);
  await local.createAccount({
    name: 'Main',
    type: 'SAVINGS',
    currentAmount: '12.00',
  });
  expect((await store.currentStore().dashboard()).totalAmount).toBe(12);
});

it('keepsEachPlacesPhotosApart', async () => {
  mode.current = { kind: 'server', url: 'https://a.example' };
  const a = await store.openServerFiles();
  const b = await store.openServerFiles('https://b.example');
  const device = await store.openLocalFiles();
  await a.put('p', 'A');
  expect(await b.get('p')).toBeNull();
  expect(await device.get('p')).toBeNull();
  expect(await store.openServerFiles()).toBe(a);
  expect(await store.openLocalFiles()).toBe(device);
});

const ACCOUNT = '00000000-0000-4000-8000-000000000001';
const BUCKET = '00000000-0000-4000-8000-000000000002';
const GOAL = '00000000-0000-4000-8000-000000000003';
const KEPT = '00000000-0000-4000-8000-000000000004';
const DELETED = '00000000-0000-4000-8000-000000000005';

it('deletesTheFilesNothingNamesOnOpen', async () => {
  const local = await store.openLocal();
  await local.createAccount({
    id: ACCOUNT,
    name: 'Main',
    type: 'SAVINGS',
    currentAmount: '1',
  });
  await local.createBucket({
    id: BUCKET,
    accountId: ACCOUNT,
    name: 'Trip',
    currentAmount: '0',
  });
  await local.createGoal({
    id: GOAL,
    bucketId: BUCKET,
    goalAmount: '9',
    goalObjective: null,
  });
  await local.createGoalPhoto(GOAL, { id: KEPT });
  await local.createGoalPhoto(GOAL, { id: DELETED });
  await local.deleteGoalPhoto(GOAL, DELETED);
  const db = opened.get('wealth')!;
  await queue(db, 'createGoalPhoto', [GOAL, { id: 'waiting' }]);
  const refused = await queue(db, 'createGoalPhoto', [GOAL, { id: 'refused' }]);
  await refuse(db, refused, 400, 'No');

  const { openPhotoFiles } = await import('@/lib/local/photo-files');
  const saved = await openPhotoFiles('wealth');
  const ids = [KEPT, DELETED, 'waiting', 'refused', 'orphan'];
  for (const id of ids) await saved.put(id, id);
  const device = await store.openLocalFiles();
  expect(await Promise.all(ids.map((id) => device.get(id)))).toEqual([
    KEPT,
    null,
    'waiting',
    'refused',
    null,
  ]);
});

it('opensTheServersCopyThoughItsFilesCannotBeSwept', async () => {
  mode.current = { kind: 'server', url: 'https://a.example' };
  const name = await store.serverDbName('https://a.example');
  const { openPhotoFiles } = await import('@/lib/local/photo-files');
  (await openPhotoFiles(name)).sweep = async () => {
    throw new Error('no storage');
  };
  await expect(store.openServer()).resolves.toBeDefined();
});
