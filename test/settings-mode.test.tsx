import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { SettingsSheet } from '@/components/flows';
import type { Mode } from '@/lib/mode';
import type { Wealth } from '@/lib/use-wealth';

// The backups section of local mode, without a database
// (test/backup-settings.test.tsx covers it).
vi.mock('@/lib/local/backup', async (actual) => ({
  ...(await actual<typeof import('@/lib/local/backup')>()),
  deviceBackups: async () => ({ state: async () => null }),
  keepStorage: async () => true,
}));

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const chooseMode = vi.fn(async () => {});
const onMove = vi.fn();

function render(mode: Mode) {
  const w = {
    mode,
    me: { userId: 'u1', name: 'Ana Lima', email: 'ana@example.com' },
    data: { userId: 'u1' },
    chooseMode,
    sync: { state: 'online', waiting: 0, refused: 0 },
  } as unknown as Wealth;
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <SettingsSheet
        w={w}
        open={() => {}}
        close={() => {}}
        theme="system"
        setTheme={() => {}}
        onIntro={() => {}}
        onMove={onMove}
      />,
    ),
  );
}
const button = (text: string) =>
  [...host.querySelectorAll('button')].find((item) =>
    item.textContent?.includes(text),
  );

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  localStorage.clear();
  chooseMode.mockClear();
  onMove.mockClear();
});

it('showsLocalModeWithNobodyToSignOut', () => {
  render({ kind: 'local' });
  expect(host.textContent).toContain('On this device');
  expect(host.textContent).not.toContain('Ana Lima');
  expect(button('Sign out')).toBeUndefined();
  // No server address to type.
  expect(host.querySelector('input.input')).toBeNull();

  act(() => button('Use my server instead')!.click());
  expect(chooseMode).toHaveBeenCalledWith({ kind: 'server', url: '' });
});

it('showsTheServerInUseAndSwitchesBackToTheDevice', () => {
  localStorage.setItem('wealth:server', 'https://w.example');
  render({ kind: 'server', url: 'https://w.example' });
  expect(host.textContent).toContain('On my server');
  expect(host.textContent).toContain('w.example');
  expect(button('Sign out')).toBeDefined();
  expect(host.querySelector('input')!.value).toBe('https://w.example');

  act(() => button('Use this device instead')!.click());
  expect(chooseMode).toHaveBeenCalledWith({ kind: 'local' });
});

it('offersToMoveTheDevicesDataToAServerInLocalModeOnly', () => {
  render({ kind: 'local' });
  act(() => button('Move my data to my server')!.click());
  expect(onMove).toHaveBeenCalled();
  act(() => root.unmount());
  host.remove();

  render({ kind: 'server', url: 'https://w.example' });
  expect(button('Move my data to my server')).toBeUndefined();
});
