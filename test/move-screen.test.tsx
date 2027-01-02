import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Move } from '@/components/move';
import { back } from '@/lib/back';
import { t } from '@/lib/i18n';
import { MoveRefused, type Prepared, type Progress } from '@/lib/move';

// The screen over a fake move: lib/move.ts and its stores are tested in
// test/move, against a server in-process and a live one.

const session = vi.fn();
const startLogin = vi.fn(async () => {});
vi.mock('@/lib/auth', async (actual) => ({
  ...(await actual<typeof import('@/lib/auth')>()),
  readSession: () => session(),
  startLogin: () => startLogin(),
  rememberUser: async () => {},
}));
const setServerUrl = vi.fn(async (_url: string) => false);
vi.mock('@/lib/server', async (actual) => ({
  ...(await actual<typeof import('@/lib/server')>()),
  setServerUrl: (url: string) => setServerUrl(url),
}));
vi.mock('@/lib/store', () => ({
  openServer: async () => ({ register: async () => ({ id: 'user' }) }),
  openLocalDb: async () => ({}),
  openLocalFiles: async () => 'device files',
  openServerFiles: async () => 'server files',
}));
vi.mock('@/lib/platform', () => ({
  isNative: () => false,
  pushAvailable: () => false,
}));
const prepareMove = vi.fn();
const runMove = vi.fn();
const finishMove = vi.fn(async () => {});
vi.mock('@/lib/move', async (actual) => ({
  ...(await actual<typeof import('@/lib/move')>()),
  prepareMove: (...args: unknown[]) => prepareMove(...args),
  runMove: (...args: unknown[]) => runMove(...args),
  finishMove: () => finishMove(),
}));

const prepared: Prepared = {
  preview: {
    accounts: 2,
    assets: 2,
    buckets: 3,
    goals: 3,
    completed: 2,
    photos: 5,
    photosMissing: 0,
    recurrings: 2,
    movements: 27,
    valuations: 1,
    from: '2026-09-06',
    to: '2026-12-09',
  },
  steps: Array.from({ length: 40 }, () => ({
    call: 'createAccount',
    args: [],
  })),
  done: 0,
};

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const onClose = vi.fn();
const onUseServer = vi.fn();
const button = (text: string) =>
  [...host.querySelectorAll('button')].find((item) =>
    item.textContent?.includes(text),
  );
const settle = () => act(async () => {});

beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  session.mockResolvedValue({ server: 'https://w.example' });
  prepareMove.mockResolvedValue(prepared);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

async function render() {
  act(() => root.render(<Move onClose={onClose} onUseServer={onUseServer} />));
  await settle();
}

it('signsInFirstToTheServerTyped', async () => {
  session.mockResolvedValue(null);
  await render();
  expect(prepareMove).not.toHaveBeenCalled();
  const input = host.querySelector('input')!;
  act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!.call(input, 'https://w.example');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => button('Sign in')!.click());
  expect(setServerUrl).toHaveBeenCalledWith('https://w.example');
  expect(startLogin).toHaveBeenCalled();
});

it('previewsThenMovesWithProgressThenOffersTheServer', async () => {
  await render();
  expect(host.textContent).toContain('This will be sent to your server');
  expect(host.textContent).toContain('Transactions27');
  expect(host.textContent).toContain('Accounts2');
  expect(host.textContent).toContain(`${t().move.completed}2`);
  expect(host.textContent).toContain(`${t().move.photos}5`);
  expect(host.textContent).not.toContain(t().move.photosMissing(1));

  let report: (progress: Progress) => void = () => {};
  let finish: (left: string[]) => void = () => {};
  runMove.mockImplementation(
    (
      _db,
      _store,
      _prepared,
      _files,
      onProgress: (progress: Progress) => void,
    ) => {
      report = onProgress;
      return new Promise((resolve) => (finish = resolve));
    },
  );
  await act(async () => button('Move my data')!.click());
  act(() => report({ phase: 'sending', done: 12, total: 40 }));
  expect(host.textContent).toContain('Sending 12 of 40 changes');
  expect(host.querySelector('progress')!.value).toBe(12);

  await act(async () => finish([]));
  expect(host.textContent).toContain('Your data is on your server.');
  act(() => button('Use my server now')!.click());
  expect(onUseServer).toHaveBeenCalled();
  // From this device's photo files into the server copy's.
  const files = { device: 'device files', server: 'server files' };
  expect(prepareMove.mock.calls[0][4]).toEqual(files);
  expect(runMove.mock.calls[0][3]).toEqual(files);
});

it('saysWhichPhotosAreNotSent', async () => {
  prepareMove.mockResolvedValue({
    ...prepared,
    preview: { ...prepared.preview, photosMissing: 2 },
  });
  await render();
  expect(host.textContent).toContain(t().move.photosMissing(2));
  expect(button('Move my data')).toBeDefined();
});

it('refusesAnAccountThatHoldsData', async () => {
  prepareMove.mockRejectedValue(new MoveRefused('notEmpty'));
  await render();
  expect(host.querySelector('[role="alert"]')!.textContent).toContain(
    'already holds data',
  );
  expect(button('Move my data')).toBeUndefined();
  act(() => button('Not now')!.click());
  expect(onClose).toHaveBeenCalled();
});

it('showsWhatStillDiffersAfterSending', async () => {
  runMove.mockResolvedValue(['movements: missing {"key":"x"}']);
  await render();
  await act(async () => button('Move my data')!.click());
  expect(host.textContent).toContain('does not show the same data');
  expect(host.textContent).toContain('movements: missing');
  // Comparing again would find the same: the person takes the server as
  // it is, or stays on this device.
  expect(button('Try again')).toBeUndefined();
  await act(async () => button('Use my server anyway')!.click());
  expect(finishMove).toHaveBeenCalled();
  expect(onUseServer).toHaveBeenCalled();
});

// Android's back button, which the page would otherwise take to leave the app.
it('takesBackAsNotNowButNotWhileItSends', async () => {
  const leave = vi.fn();
  await render();
  runMove.mockReturnValue(new Promise(() => {}));
  await act(async () => button('Move my data')!.click());
  act(() => back(leave));
  expect(onClose).not.toHaveBeenCalled();
  expect(leave).not.toHaveBeenCalled();
});

it('closesOnBackFromThePreview', async () => {
  const leave = vi.fn();
  await render();
  act(() => back(leave));
  expect(onClose).toHaveBeenCalledOnce();
  expect(leave).not.toHaveBeenCalled();
});
