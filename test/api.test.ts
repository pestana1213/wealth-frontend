import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, request } from '@/lib/api';

const server = vi.hoisted(() => ({ url: 'https://w.example' }));
const token = vi.hoisted(() => ({ get: vi.fn(async (_server?: string) => 't') }));
vi.mock('@/lib/server', () => ({ serverUrl: () => server.url }));
vi.mock('@/lib/auth', () => ({
  accessToken: (server?: string) => token.get(server),
  forgetSession: async () => undefined,
  SignedOut: class SignedOut extends Error {},
}));

const fetchMock = vi.fn();
beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  server.url = 'https://w.example';
  token.get = vi.fn(async (_server?: string) => 't');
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
  it('sendsTheTokenToTheServerItWasReadFor', async () => {
    fetchMock.mockResolvedValue(reply(200, {}));
    token.get = vi.fn(async (_server?: string) => {
      server.url = 'https://other.example';
      return 't';
    });
    await request('/dashboard');
    expect(token.get).toHaveBeenCalledWith('https://w.example');
    expect(fetchMock.mock.calls[0][0]).toBe('https://w.example/dashboard');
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
