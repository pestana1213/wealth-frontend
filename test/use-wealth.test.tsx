import { act, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SIGNED_OUT_EVENT, TokenRefused } from '@/lib/api';
import * as auth from '@/lib/auth';
import { isNative } from '@/lib/platform';
import { emptyDashboard } from '@/lib/types';
import { t } from '@/lib/i18n';
import { useWealth } from '@/lib/use-wealth';

const store = vi.hoisted(() => ({
  register: vi.fn(async () => ({ id: 'u1' })),
  dashboard: vi.fn(async () => ({}) as never),
}));
vi.mock('@/lib/store', () => ({ currentStore: () => store }));
vi.mock('@/lib/platform', () => ({
  isNative: vi.fn(() => false),
  pushAvailable: () => false,
}));
const launchUrl = vi.hoisted(() =>
  vi.fn(async (): Promise<{ url: string } | undefined> => undefined),
);
vi.mock('@capacitor/app', () => ({
  App: {
    getLaunchUrl: launchUrl,
    addListener: async () => ({ remove: async () => undefined }),
  },
}));
vi.mock('@/lib/auth', async (original) => {
  const actual = await original<typeof import('@/lib/auth')>();
  return {
    ...actual,
    readSession: vi.fn(async () => null),
    finishLogin: vi.fn(async () => null),
    rememberUser: vi.fn(async () => undefined),
  };
});

const session = (more: Partial<auth.Session> = {}): auth.Session => ({
  server: 'http://localhost:8080',
  issuer: 'http://localhost:8180/realms/wealth',
  accessToken: 'a',
  expiresAt: Date.now() + 600_000,
  ...more,
});

let w: ReturnType<typeof useWealth>;
function Probe() {
  const value = useWealth();
  useEffect(() => {
    w = value;
  });
  return null;
}
async function mount() {
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(<Probe />));
  await vi.waitFor(() => expect(w.restoring).toBe(false));
  return root;
}

beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  store.dashboard.mockResolvedValue(emptyDashboard as never);
});
afterEach(() => {
  vi.clearAllMocks();
  vi.mocked(isNative).mockReturnValue(false);
  vi.mocked(auth.readSession).mockResolvedValue(null);
  vi.mocked(auth.finishLogin).mockResolvedValue(null);
  launchUrl.mockResolvedValue(undefined);
});

describe('useWealth', () => {
  it('explainsATokenTheServerRefusesRightAfterLogin', async () => {
    vi.mocked(auth.readSession).mockResolvedValue(session());
    // What request() does on a 401: drop the session, say so, then throw.
    store.register.mockImplementationOnce(async () => {
      window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
      throw new TokenRefused();
    });
    const root = await mount();
    await vi.waitFor(() =>
      expect(w.error).toBe(t().errors.tokenRefusedAtLogin),
    );
    expect(w.error).toMatch(/OIDC_AUDIENCE/);
    expect(w.me).toBeNull();
    act(() => root.unmount());
  });

  it('restoresTheStoredSessionWhenTheLaunchUrlIsAStaleCallback', async () => {
    vi.mocked(isNative).mockReturnValue(true);
    launchUrl.mockResolvedValue({
      url: 'com.joaonogueira.wealth:/callback?code=old&state=old',
    });
    vi.mocked(auth.readSession).mockResolvedValue(session({ userId: 'u1' }));
    const root = await mount();
    expect(auth.finishLogin).toHaveBeenCalledWith(
      'com.joaonogueira.wealth:/callback?code=old&state=old',
    );
    expect(w.me).toMatchObject({ userId: 'u1' });
    expect(w.error).toBe('');
    expect(store.dashboard).toHaveBeenCalled();
    act(() => root.unmount());
  });
});
