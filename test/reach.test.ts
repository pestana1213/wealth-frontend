import { afterEach, describe, expect, it, vi } from 'vitest';
import { isNative } from '@/lib/platform';
import { cannotReachServer } from '@/lib/reach';

vi.mock('@/lib/platform', () => ({ isNative: vi.fn(() => false) }));

afterEach(() => vi.mocked(isNative).mockReturnValue(false));

describe('cannotReachServer', () => {
  it('namesCorsAndTheImagesCspOnTheWeb', () => {
    const message = cannotReachServer('https://w.example');
    expect(message).toContain('CORS_ALLOWED_ORIGINS');
    expect(message).toContain('CSP_CONNECT_SRC includes https://w.example');
  });
  it('namesOnlyCorsOnAndroid', () => {
    vi.mocked(isNative).mockReturnValue(true);
    const message = cannotReachServer('https://w.example');
    expect(message).toContain('CORS_ALLOWED_ORIGINS');
    expect(message).not.toContain('CSP_CONNECT_SRC');
  });
});
