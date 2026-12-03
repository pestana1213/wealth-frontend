import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, request } from '@/lib/api';

vi.mock('@/lib/server', () => ({ serverUrl: () => 'https://w.example' }));
vi.mock('@/lib/native-auth', () => ({
  accessToken: async () => 't',
  forgetSession: async () => undefined,
  SignedOut: class SignedOut extends Error {},
}));

const fetchMock = vi.fn();
beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

const reply = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });

describe('request', () => {
  it('sendsTheBearerTokenToTheServerUrl', async () => {
    fetchMock.mockResolvedValue(reply(200, { ok: true }));
    await request('/dashboard');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://w.example/dashboard');
    expect(init.headers.Authorization).toBe('Bearer t');
  });
  it('explainsAnUnreachableServer', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(request('/dashboard')).rejects.toThrow(/https:\/\/w\.example.*CORS_ALLOWED_ORIGINS/);
  });
  it('turns409RetryIntoRetryable', async () => {
    fetchMock.mockResolvedValue(reply(409, { detail: 'busy; retry' }));
    const error = await request('/x', {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).retryable).toBe(true);
  });
});
