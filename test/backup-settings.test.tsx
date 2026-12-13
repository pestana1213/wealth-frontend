import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SettingsSheet } from '@/components/flows';
import type { Backups, BackupState, CheckedBackup } from '@/lib/local/backup';
import type { Wealth } from '@/lib/use-wealth';

// The backups on a fake database (test/local/backup.test.ts covers the real
// one: on Node 22, node:sqlite opens only in the node environment).
const backups = vi.hoisted(() => ({
  state: { lastExportAt: null, dismissedAt: null, dataSince: null } as {
    lastExportAt: string | null;
    dismissedAt: string | null;
    dataSince: string | null;
  },
  kept: true,
  api: {} as Record<string, ReturnType<typeof vi.fn>>,
}));
vi.mock('@/lib/local/backup', async (actual) => ({
  ...(await actual<typeof import('@/lib/local/backup')>()),
  deviceBackups: async () => backups.api,
  keepStorage: async () => backups.kept,
}));

const backup = { format: 'wealth-backup' } as unknown as CheckedBackup;
const contents = {
  accounts: 2,
  movements: 3,
  from: '2026-01-15',
  to: '2026-12-03',
  exportedAt: '2026-12-03T10:00:00.000Z',
};

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let w: Wealth;
const reload = vi.fn(async () => {});

beforeEach(() => {
  backups.state = { lastExportAt: null, dismissedAt: null, dataSince: null };
  backups.kept = true;
  backups.api = {
    state: vi.fn(async (): Promise<BackupState> => backups.state),
    export: vi.fn(async () => {
      backups.state = {
        ...backups.state,
        lastExportAt: '2026-12-03T10:00:00.000Z',
      };
    }),
    open: vi.fn(),
    restore: vi.fn(async () => undefined),
    dismissReminder: vi.fn(),
  } satisfies Record<keyof Backups, unknown>;
});

async function render() {
  w = {
    mode: { kind: 'local' },
    me: { userId: 'device' },
    data: { userId: 'device' },
    chooseMode: vi.fn(),
    reload,
    setNotice: vi.fn(),
    setError: vi.fn(),
    sync: { state: 'online', waiting: 0, refused: 0 },
  } as unknown as Wealth;
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root.render(
      <SettingsSheet
        w={w}
        open={() => {}}
        close={() => {}}
        theme="system"
        setTheme={() => {}}
        onIntro={() => {}}
      />,
    ),
  );
}
const button = (text: string) =>
  [...host.querySelectorAll('button')].find((item) =>
    item.textContent?.includes(text),
  );
async function pick(text: string) {
  const input = host.querySelector<HTMLInputElement>('input[type=file]')!;
  Object.defineProperty(input, 'files', {
    configurable: true,
    value: [new File([text], 'wealth-backup-2026-12-03.json')],
  });
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  reload.mockClear();
});

it('exportsAndShowsTheLastExportDate', async () => {
  await render();
  expect(host.textContent).toContain('No backup yet.');

  await act(async () => button('Export a backup')!.click());

  expect(backups.api.export).toHaveBeenCalledOnce();
  expect(w.setNotice).toHaveBeenCalledWith('Backup exported.');
  await vi.waitFor(() =>
    expect(host.textContent).toContain('Last backup on 3 Dec 2026.'),
  );
});

it('saysNothingWhenTheShareSheetIsClosed', async () => {
  backups.api.export.mockRejectedValueOnce(new Error('Share canceled'));
  await render();
  await act(async () => button('Export a backup')!.click());
  expect(w.setError).not.toHaveBeenCalled();
  expect(w.setNotice).not.toHaveBeenCalled();
});

it('warnsWhenTheBrowserMayDeleteTheData', async () => {
  backups.kept = false;
  await render();
  expect(host.textContent).toContain(
    'This browser may delete the data on this device',
  );
});

it('refusesAWrongFileWithoutChangingAnything', async () => {
  backups.api.open.mockResolvedValue({ ok: false, reason: 'notBackup' });
  await render();

  await pick('{"name": "package"}');

  expect(backups.api.open).toHaveBeenCalledWith('{"name": "package"}');
  expect(host.querySelector('[role=alert]')!.textContent).toBe(
    'This file is not a wealth backup.',
  );
  expect(button('Replace my data')).toBeUndefined();
  expect(backups.api.restore).not.toHaveBeenCalled();
});

it('showsWhatTheFileHoldsThenReplacesTheData', async () => {
  backups.api.open.mockResolvedValue({ ok: true, backup, contents });
  await render();

  await pick('{}');

  expect(host.textContent).toContain('2 accounts and 3 transactions');
  expect(host.textContent).toContain('15 Jan 2026 to 3 Dec 2026');
  expect(backups.api.restore).not.toHaveBeenCalled();

  await act(async () => button('Replace my data')!.click());

  expect(backups.api.restore).toHaveBeenCalledWith(backup);
  expect(reload).toHaveBeenCalledOnce();
  expect(w.setNotice).toHaveBeenCalledWith('Backup imported.');
  expect(button('Replace my data')).toBeUndefined();
});

it('saysTheDataIsUnchangedWhenTheImportFails', async () => {
  backups.api.open.mockResolvedValue({ ok: true, backup, contents });
  backups.api.restore.mockRejectedValue(
    new Error('FOREIGN KEY constraint failed'),
  );
  await render();
  await pick('{}');

  await act(async () => button('Replace my data')!.click());

  expect(host.querySelector('[role=alert]')!.textContent).toBe(
    'The import failed and your data was not changed. FOREIGN KEY constraint failed',
  );
  expect(reload).not.toHaveBeenCalled();
});

it('showsNoBackupsForAServer', async () => {
  await render();
  act(() => root.unmount());
  root = createRoot(host);
  await act(async () =>
    root.render(
      <SettingsSheet
        w={{ ...w, mode: { kind: 'server', url: '' } } as Wealth}
        open={() => {}}
        close={() => {}}
        theme="system"
        setTheme={() => {}}
        onIntro={() => {}}
      />,
    ),
  );
  expect(button('Export a backup')).toBeUndefined();
  expect(button('Import a backup')).toBeUndefined();
});
