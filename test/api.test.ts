import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  request,
  SIGNED_OUT_EVENT,
  TokenRefused,
  Unreachable,
} from '@/lib/api';
import { forgetSession, SignedOut } from '@/lib/auth';

const server = vi.hoisted(() => ({ url: 'https://w.example' }));
const token = vi.hoisted(() => ({
  get: vi.fn(async (_server?: string) => 't'),
}));
vi.mock('@/lib/server', () => ({ serverUrl: () => server.url }));
vi.mock('@/lib/auth', () => ({
  accessToken: (server?: string) => token.get(server),
  forgetSession: vi.fn(async () => undefined),
  SignedOut: class SignedOut extends Error {},
}));

const fetchMock = vi.fn();
beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  server.url = 'https://w.example';
  token.get = vi.fn(async (_server?: string) => 't');
  fetchMock.mockReset();
  vi.mocked(forgetSession).mockClear();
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
    const error = await request('/dashboard').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Unreachable);
    expect((error as Error).message).toMatch(
      /https:\/\/w\.example.*CORS_ALLOWED_ORIGINS.*CSP_CONNECT_SRC includes https:\/\/w\.example/,
    );
  });
  it('givesUpOnAServerThatDoesNotAnswer', async () => {
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) =>
          init.signal!.addEventListener('abort', () =>
            reject(init.signal!.reason),
          ),
        ),
    );
    const timer = new AbortController();
    const timeout = vi
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(timer.signal);
    const error = request('/dashboard').catch((e: unknown) => e);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    timer.abort(new DOMException('Timed out', 'TimeoutError'));
    expect(await error).toBeInstanceOf(Unreachable);
    expect(timeout).toHaveBeenCalledWith(20_000);
    timeout.mockRestore();
  });
  it('givesAPhotoTheTimeASlowUplinkNeeds', async () => {
    fetchMock.mockResolvedValue(reply(201, {}));
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    await request('/goals/g/photos', { data: 'a'.repeat(667_000) });
    expect(timeout.mock.lastCall![0]).toBeGreaterThan(80_000);
    timeout.mockRestore();
  });
  it.each([502, 503, 504])(
    'takesAProxysAnswer%sForAServerThatIsDown',
    async (status) => {
      fetchMock.mockResolvedValue(reply(status, '<html>Bad gateway</html>'));
      await expect(request('/dashboard')).rejects.toBeInstanceOf(Unreachable);
    },
  );
  it('keepsOtherServerErrorsAsTheyAre', async () => {
    fetchMock.mockResolvedValue(reply(500, { detail: 'boom' }));
    const error = await request('/dashboard').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(500);
  });
  it('takesASessionThatCannotBeRenewedForAnUnreachableServer', async () => {
    token.get = vi.fn(async () => {
      throw new Error('Could not renew your session.');
    });
    await expect(request('/dashboard')).rejects.toBeInstanceOf(Unreachable);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('sendsTheHeadersItIsGiven', async () => {
    fetchMock.mockResolvedValue(reply(200, {}));
    await request('/x', undefined, 'GET', { 'X-Device-Id': 'd1' });
    expect(fetchMock.mock.calls[0][1].headers['X-Device-Id']).toBe('d1');
  });
  it('signsOutWhenTheServerRefusesTheToken', async () => {
    fetchMock.mockResolvedValue(reply(401));
    const signedOut = vi.fn();
    window.addEventListener(SIGNED_OUT_EVENT, signedOut);
    const error = await request('/dashboard').catch((e: unknown) => e);
    window.removeEventListener(SIGNED_OUT_EVENT, signedOut);
    expect(error).toBeInstanceOf(TokenRefused);
    expect(error).toBeInstanceOf(SignedOut);
    expect(forgetSession).toHaveBeenCalledOnce();
    expect(signedOut).toHaveBeenCalledOnce();
  });
  it('turns409RetryIntoRetryable', async () => {
    fetchMock.mockResolvedValue(reply(409, { detail: 'busy; retry' }));
    const error = await request('/x', {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).retryable).toBe(true);
  });
});
