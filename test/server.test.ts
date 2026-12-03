import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadClientConfig, normalizeServerUrl, serverUrl, setServerUrl } from '@/lib/server';
import * as auth from '@/lib/auth';
import { readSession } from '@/lib/auth';
import { Preferences } from '@capacitor/preferences';

vi.mock('@/lib/auth', async (original) => {
  const actual = await original<typeof import('@/lib/auth')>();
  return { ...actual, forgetSession: vi.fn(actual.forgetSession) };
});

beforeEach(async () => {
  localStorage.clear();
  await Preferences.clear();
});

describe('normalizeServerUrl', () => {
  it('trims and strips the trailing slash', () => {
    expect(normalizeServerUrl(' https://w.example/ ')).toBe('https://w.example');
  });
  it('adds https when there is no scheme', () => {
    expect(normalizeServerUrl('w.example')).toBe('https://w.example');
  });
  it('allows http for localhost and 127.0.0.1', () => {
    expect(normalizeServerUrl('http://localhost:8080/')).toBe('http://localhost:8080');
    expect(normalizeServerUrl('http://127.0.0.1:8080')).toBe('http://127.0.0.1:8080');
  });
  it('refuses http elsewhere', () => {
    expect(() => normalizeServerUrl('http://w.example')).toThrow(/https/);
  });
  it('refuses what is not a URL', () => {
    expect(() => normalizeServerUrl('::')).toThrow();
  });
});

describe('setServerUrl', () => {
  it('stores the normalized address', async () => {
    await setServerUrl('w.example/');
    expect(serverUrl()).toBe('https://w.example');
  });
  it('changingTheServerForgetsTheSession', async () => {
    await setServerUrl('https://one.example');
    await Preferences.set({
      key: 'wealth:session',
      value: JSON.stringify({
        server: 'https://one.example',
        accessToken: 'a',
        expiresAt: Date.now() + 1e6,
      }),
    });
    await setServerUrl('https://one.example');
    expect(await readSession()).not.toBeNull();
    await setServerUrl('https://other.example');
    expect(await readSession()).toBeNull();
  });
  it('migrates the old stored address once', () => {
    localStorage.setItem('wealth:apiUrl', 'https://old.example');
    expect(serverUrl()).toBe('https://old.example');
    expect(localStorage.getItem('wealth:apiUrl')).toBeNull();
    expect(serverUrl()).toBe('https://old.example');
  });
  it('clears the session before the address changes', async () => {
    await setServerUrl('https://one.example');
    let seen = '';
    vi.mocked(auth.forgetSession).mockImplementationOnce(async () => {
      seen = serverUrl();
    });
    await setServerUrl('https://two.example');
    expect(seen).toBe('https://one.example');
    expect(serverUrl()).toBe('https://two.example');
  });
  it('keeps the old address when the session cannot be cleared', async () => {
    await setServerUrl('https://one.example');
    vi.mocked(auth.forgetSession).mockRejectedValueOnce(new Error('boom'));
    await expect(setServerUrl('https://two.example')).rejects.toThrow('boom');
    expect(serverUrl()).toBe('https://one.example');
  });
});

describe('loadClientConfig', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    localStorage.setItem('wealth:server', 'https://w.example');
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it('explainsAServerWithoutTheAppLogin', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ status: 404, title: 'Not Found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/problem+json' },
      }),
    );
    await expect(loadClientConfig()).rejects.toThrow(/OIDC_PUBLIC_CLIENT_ID/);
    expect(fetchMock).toHaveBeenCalledWith('https://w.example/client-config', expect.anything());
  });
  it('explainsAnOlderServerThatAsksForAToken', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }));
    await expect(loadClientConfig()).rejects.toThrow(/OIDC_PUBLIC_CLIENT_ID/);
  });
  it('fetchesTheClientOnce', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ issuer: 'https://id.example/realms/wealth', clientId: 'wealth-web' }),
        { status: 200 },
      ),
    );
    const expected = { issuer: 'https://id.example/realms/wealth', clientId: 'wealth-web' };
    expect(await loadClientConfig()).toEqual(expected);
    expect(await loadClientConfig()).toEqual(expected);
    expect(fetchMock).toHaveBeenCalledOnce();
  });
  it('fetchesAgainForAnotherServer', async () => {
    fetchMock.mockImplementation(
      async () =>
        new Response(JSON.stringify({ issuer: 'https://id.example', clientId: 'wealth-web' }), {
          status: 200,
        }),
    );
    await loadClientConfig();
    await setServerUrl('https://other.example');
    await loadClientConfig();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe('https://other.example/client-config');
  });
  it('refusesAnIssuerOverPlainHttp', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ issuer: 'http://id.example', clientId: 'wealth-web' }), {
        status: 200,
      }),
    );
    await expect(loadClientConfig()).rejects.toThrow(/https/);
  });
});

describe('setServerUrl result', () => {
  it('saysWhetherTheServerChanged', async () => {
    expect(await setServerUrl('https://one.example')).toBe(true);
    expect(await setServerUrl(' one.example/ ')).toBe(false);
    expect(await setServerUrl('https://two.example')).toBe(true);
  });
});
