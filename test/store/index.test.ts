// @vitest-environment node
import '../local/node-page';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Mode } from '@/lib/mode';

// The mode lives in localStorage, which the node environment lacks.
const mode = vi.hoisted(() => ({ current: null as Mode | null }));
vi.mock('@/lib/mode', () => ({ storedMode: () => mode.current }));
vi.mock('@/lib/local/capacitor-db', async () => {
  const { openNodeDb } = await import('@/lib/local/node-db');
  return { openDeviceDb: async () => openNodeDb() };
});

let store: typeof import('@/lib/store');
beforeEach(async () => {
  vi.resetModules();
  store = await import('@/lib/store');
});

it('talksToTheServerInServerMode', () => {
  mode.current = { kind: 'server', url: 'https://w.example' };
  expect(store.currentStore()).not.toHaveProperty('catchUpAuto');
});

it('talksToTheServerBeforeAModeIsChosen', () => {
  mode.current = null;
  expect(store.currentStore()).not.toHaveProperty('catchUpAuto');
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
