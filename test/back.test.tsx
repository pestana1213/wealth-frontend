import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { back, useBack } from '@/lib/back';

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const fallback = vi.fn();

function Screen({ onBack }: { onBack: () => void }) {
  useBack(onBack);
  return null;
}

beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  vi.clearAllMocks();
});

it('runsThePagesOwnBackWhenNoScreenTakesIt', () => {
  back(fallback);
  expect(fallback).toHaveBeenCalledOnce();
});

it('letsAMountedScreenTakeBackUntilItUnmounts', () => {
  const screen = vi.fn();
  act(() => root.render(<Screen onBack={screen} />));
  back(fallback);
  expect(screen).toHaveBeenCalledOnce();
  expect(fallback).not.toHaveBeenCalled();

  act(() => root.render(null));
  back(fallback);
  expect(fallback).toHaveBeenCalledOnce();
});

it('givesBackToTheScreenMountedLast', () => {
  const first = vi.fn();
  const second = vi.fn();
  act(() =>
    root.render(
      <>
        <Screen onBack={first} />
        <Screen onBack={second} />
      </>,
    ),
  );
  back(fallback);
  expect(second).toHaveBeenCalledOnce();
  expect(first).not.toHaveBeenCalled();
});

it('callsTheHandlerFromTheLatestRender', () => {
  const old = vi.fn();
  const latest = vi.fn();
  act(() => root.render(<Screen onBack={old} />));
  act(() => root.render(<Screen onBack={latest} />));
  back(fallback);
  expect(latest).toHaveBeenCalledOnce();
  expect(old).not.toHaveBeenCalled();
});
