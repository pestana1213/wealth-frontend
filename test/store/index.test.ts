// @vitest-environment node
import '../local/node-page';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Db } from '@/lib/local/db';
import type { Mode } from '@/lib/mode';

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
    openDeviceDb: async (name = 'wealth') => {
      if (!opened.has(name)) opened.set(name, openNodeDb());
      return opened.get(name)!;
    },
  };
});

let store: typeof import('@/lib/store');
beforeEach(async () => {
  vi.resetModules();
  opened.clear();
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
