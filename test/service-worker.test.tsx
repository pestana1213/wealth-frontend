import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ServiceWorker } from '@/components/service-worker';
import { isNative } from '@/lib/platform';

vi.mock('@/lib/platform', () => ({ isNative: vi.fn(() => false) }));

const register = vi.fn(async () => ({}));

beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(navigator, 'serviceWorker', {
    value: { register },
    configurable: true,
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.mocked(isNative).mockReturnValue(false);
  register.mockClear();
});

async function mount() {
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(<ServiceWorker />));
  root.unmount();
}

describe('ServiceWorker', () => {
  it('registers /sw.js in a production web build', async () => {
    vi.stubEnv('PROD', true);
    await mount();
    expect(register).toHaveBeenCalledWith('/sw.js');
  });

  it('does not register on Android', async () => {
    vi.stubEnv('PROD', true);
    vi.mocked(isNative).mockReturnValue(true);
    await mount();
    expect(register).not.toHaveBeenCalled();
  });

  it('does not register in development', async () => {
    vi.stubEnv('PROD', false);
    await mount();
    expect(register).not.toHaveBeenCalled();
  });
});
