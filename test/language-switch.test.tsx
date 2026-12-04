import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Page from '@/app/page';
import { emptyDashboard } from '@/lib/types';

vi.mock('@/lib/store', () => ({
  currentStore: () => ({ dashboard: async () => emptyDashboard }),
}));
vi.mock('@/lib/platform', () => ({
  isNative: () => false,
  pushAvailable: () => false,
}));
vi.mock('@/lib/auth', async (original) => ({
  ...(await original<typeof import('@/lib/auth')>()),
  readSession: async () => null,
}));

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const button = (text: string) =>
  [...host.querySelectorAll('button')].find(
    (item) => item.textContent?.trim() === text,
  );

beforeEach(async () => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom has no matchMedia; the theme asks it.
  window.matchMedia ??= (() => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  // Seen already, on a server, so the sign-in screen is what shows.
  localStorage.setItem('wealth:intro:v1', '1');
  localStorage.setItem(
    'wealth:mode',
    JSON.stringify({ kind: 'server', url: '' }),
  );
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<Page />));
  await vi.waitFor(() => expect(button('Sign in')).toBeDefined());
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('the language switch on the welcome screen', () => {
  it('rendersTheWholeScreenInPortugueseAtOnce', async () => {
    const typed = 'https://w.example';
    const address = host.querySelector('input')!;
    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!.call(address, typed);
      address.dispatchEvent(new Event('input', { bubbles: true }));
    });

    act(() => button('Português')!.click());

    expect(button('Entrar')).toBeDefined();
    expect(host.textContent).toContain('Entra na tua conta.');
    expect(button('Sign in')).toBeUndefined();
    expect(document.documentElement.lang).toBe('pt-PT');
    // No reload: what was typed is still there.
    expect(host.querySelector('input')!.value).toBe(typed);
  });

  it('switchesBackToEnglish', () => {
    act(() => button('Português')!.click());
    act(() => button('English')!.click());
    expect(button('Sign in')).toBeDefined();
    expect(localStorage.getItem('wealth:language')).toBe('en');
  });
});
