import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Preferences } from '@capacitor/preferences';
import {
  accessToken,
  finishLogin,
  forgetSession,
  logout,
  readSession,
  resetDiscovery,
  SignedOut,
  startLogin,
} from '@/lib/auth';
import { navigate } from '@/lib/navigate';
import { setServerUrl } from '@/lib/server';

vi.mock('@/lib/navigate', () => ({ navigate: vi.fn(), replace: vi.fn() }));

const SERVER = 'http://localhost:8080';
const ISSUER = 'http://localhost:8180/realms/wealth';
const OTHER_SERVER = 'http://localhost:9090';
const OTHER_ISSUER = 'http://localhost:8280/realms/other';

const endpointsOf = (issuer: string) => ({
  issuer,
  authorization_endpoint: `${issuer}/protocol/openid-connect/auth`,
  token_endpoint: `${issuer}/protocol/openid-connect/token`,
  userinfo_endpoint: `${issuer}/protocol/openid-connect/userinfo`,
  end_session_endpoint: `${issuer}/protocol/openid-connect/logout`,
  revocation_endpoint: `${issuer}/protocol/openid-connect/revoke`,
});
const TOKEN = endpointsOf(ISSUER).token_endpoint;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

// Answers /client-config, discovery and userinfo; the token endpoint answers
// with `token`, which a test may replace.
let token: (init: RequestInit) => Promise<Response>;
// The app only fetches string URLs, with string bodies.
const fetchMock = vi.fn(async (url: string, init: RequestInit = {}) => {
  if (url === `${SERVER}/client-config`)
    return json({ issuer: ISSUER, clientId: 'wealth-web' });
  if (url === `${OTHER_SERVER}/client-config`)
    return json({ issuer: OTHER_ISSUER, clientId: 'wealth-web' });
  for (const issuer of [ISSUER, OTHER_ISSUER]) {
    const endpoints = endpointsOf(issuer);
    if (url === `${issuer}/.well-known/openid-configuration`)
      return json(endpoints);
    if (url === endpoints.token_endpoint) return token(init);
    if (url === endpoints.userinfo_endpoint)
      return json({ name: 'Ana', email: 'ana@example.com' });
    if (url === endpoints.revocation_endpoint)
      return new Response(null, { status: 200 });
  }
  return new Response(null, { status: 404 });
});
const calls = (url: string) =>
  fetchMock.mock.calls.filter(([input]) => input === url);
const bodyOf = (call: Parameters<typeof fetchMock>) =>
  new URLSearchParams(call[1]?.body as string);

// Sessions belong to SERVER unless the test says otherwise.
const saveSession = (session: object) =>
  Preferences.set({
    key: 'wealth:session',
    value: JSON.stringify({ server: SERVER, issuer: ISSUER, ...session }),
  });
const storedSession = async () =>
  (await Preferences.get({ key: 'wealth:session' })).value;
// What another tab does when it changes the server: shared storage only, so
// this tab's memory (epoch, caches) knows nothing of it.
async function otherTabSwitchesTo(server: string) {
  await Preferences.remove({ key: 'wealth:session' });
  localStorage.setItem('wealth:server', server);
}

// The URL the identity provider would send the browser back to.
async function callbackFor(state?: string) {
  await startLogin();
  const authorize = new URL(vi.mocked(navigate).mock.calls.at(-1)![0]);
  return `http://localhost:3000/callback?code=abc&state=${state ?? authorize.searchParams.get('state')}`;
}

beforeEach(async () => {
  localStorage.clear();
  await Preferences.clear();
  resetDiscovery();
  localStorage.setItem('wealth:server', SERVER);
  token = async () =>
    json({ access_token: 'new', refresh_token: 'r2', expires_in: 300 });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  fetchMock.mockClear();
  vi.mocked(navigate).mockReset();
  vi.unstubAllGlobals();
});

describe('login', () => {
  it('startLoginSendsPkceToTheIssuer', async () => {
    await startLogin();
    expect(navigate).toHaveBeenCalledOnce();
    const url = new URL(vi.mocked(navigate).mock.calls[0][0]);
    expect(`${url.origin}${url.pathname}`).toBe(
      endpointsOf(ISSUER).authorization_endpoint,
    );
    expect(url.searchParams.get('client_id')).toBe('wealth-web');
    expect(url.searchParams.get('redirect_uri')).toBe(
      'http://localhost:3000/callback',
    );
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toMatch(/^[\w-]{43}$/);
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('scope')).toBe('openid profile email');
    expect(url.searchParams.get('state')).toBeTruthy();
  });

  it('theChallengeIsTheHashOfTheVerifierSentForTheCode', async () => {
    const url = await callbackFor();
    const challenge = new URL(
      vi.mocked(navigate).mock.calls[0][0],
    ).searchParams.get('code_challenge');
    await finishLogin(url);
    const verifier = bodyOf(calls(TOKEN)[0]).get('code_verifier')!;
    expect(verifier).toMatch(/^[\w-]{43,128}$/);
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(verifier),
    );
    expect(challenge).toBe(Buffer.from(digest).toString('base64url'));
  });

  it('explainsAnUnreachableIdentityProvider', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/.well-known/openid-configuration'))
          throw new TypeError('Failed to fetch');
        return fetchMock(url, init);
      }),
    );
    await expect(startLogin()).rejects.toThrow(
      /CSP_CONNECT_SRC inclui http:\/\/localhost:8180/,
    );
  });

  it('finishLoginIgnoresAForeignState', async () => {
    const url = await callbackFor('other');
    expect(await finishLogin(url)).toBeNull();
    expect(calls(TOKEN)).toHaveLength(0);
    expect(await readSession()).toBeNull();
  });

  it('finishLoginIgnoresTheSameUrlTwice', async () => {
    const url = await callbackFor();
    const session = await finishLogin(url);
    expect(session).toMatchObject({
      accessToken: 'new',
      refreshToken: 'r2',
      name: 'Ana',
      server: SERVER,
      issuer: ISSUER,
    });
    expect(await finishLogin(url)).toBeNull();
    expect(calls(TOKEN)).toHaveLength(1);
    const body = bodyOf(calls(TOKEN)[0]);
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('client_id')).toBe('wealth-web');
    expect(body.get('redirect_uri')).toBe('http://localhost:3000/callback');
    expect(body.get('code_verifier')).toBeTruthy();
  });

  it('finishLoginKeepsNoSessionWhenTheServerChangedMeanwhile', async () => {
    const url = await callbackFor();
    let answer!: (response: Response) => void;
    token = () => new Promise((resolve) => (answer = resolve));
    const finishing = finishLogin(url);
    await vi.waitFor(() => expect(calls(TOKEN)).toHaveLength(1));
    await setServerUrl(OTHER_SERVER);
    answer(json({ access_token: 'old', refresh_token: 'r', expires_in: 300 }));
    expect(await finishing).toBeNull();
    expect(await readSession()).toBeNull();
  });

  it('finishLoginIgnoresALoginStartedForAnotherServer', async () => {
    const url = await callbackFor();
    await otherTabSwitchesTo(OTHER_SERVER);
    expect(await finishLogin(url)).toBeNull();
    expect(
      fetchMock.mock.calls.filter(([input]) => input.endsWith('/token')),
    ).toHaveLength(0);
    expect(await storedSession()).toBeNull();
  });

  it('startLoginGivesUpWhenTheServerChangesMeanwhile', async () => {
    const starting = startLogin();
    localStorage.setItem('wealth:server', OTHER_SERVER);
    await expect(starting).rejects.toThrow(/servidor/);
    expect(navigate).not.toHaveBeenCalled();
    expect(
      (await Preferences.get({ key: 'wealth:login-pending' })).value,
    ).toBeNull();
  });

  it('resetDiscoveryFetchesTheNewIssuer', async () => {
    await startLogin();
    await setServerUrl(OTHER_SERVER);
    await startLogin();
    expect(
      calls(`${OTHER_ISSUER}/.well-known/openid-configuration`),
    ).toHaveLength(1);
    const url = new URL(vi.mocked(navigate).mock.calls[1][0]);
    expect(`${url.origin}${url.pathname}`).toBe(
      endpointsOf(OTHER_ISSUER).authorization_endpoint,
    );
  });
});

describe('accessToken', () => {
  const expired = {
    accessToken: 'old',
    refreshToken: 'r1',
    idToken: 'id',
    expiresAt: Date.now() - 1000,
  };

  it('returnsAFreshTokenWithoutTheNetwork', async () => {
    await saveSession({ accessToken: 'a', expiresAt: Date.now() + 600_000 });
    expect(await accessToken()).toBe('a');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('accessTokenRefreshesOnceForConcurrentCalls', async () => {
    await saveSession(expired);
    expect(await Promise.all([accessToken(), accessToken()])).toEqual([
      'new',
      'new',
    ]);
    expect(calls(TOKEN)).toHaveLength(1);
    const body = bodyOf(calls(TOKEN)[0]);
    expect(body.get('grant_type')).toBe('refresh_token');
    expect(body.get('refresh_token')).toBe('r1');
    expect(await readSession()).toMatchObject({
      accessToken: 'new',
      refreshToken: 'r2',
      idToken: 'id',
    });
  });

  it('accessTokenSignsOutWhenTheRefreshIsRejected', async () => {
    await saveSession(expired);
    token = async () => json({ error: 'invalid_grant' }, 400);
    await expect(accessToken()).rejects.toBeInstanceOf(SignedOut);
    expect(await readSession()).toBeNull();
  });

  it('keepsTheSessionWhenTheRefreshFailsOnTheNetwork', async () => {
    await saveSession(expired);
    token = async () => {
      throw new TypeError('Failed to fetch');
    };
    await expect(accessToken()).rejects.toThrow(/renovar/);
    expect(await readSession()).not.toBeNull();
  });

  it('forgetSessionDropsTheRefreshInFlight', async () => {
    await saveSession(expired);
    let answer!: (response: Response) => void;
    token = () => new Promise((resolve) => (answer = resolve));
    const before = accessToken();
    await vi.waitFor(() => expect(calls(TOKEN)).toHaveLength(1));
    const first = answer;

    await forgetSession();
    // A new session must not join the old refresh.
    await saveSession({ ...expired, refreshToken: 'other' });
    const after = accessToken();
    await vi.waitFor(() => expect(calls(TOKEN)).toHaveLength(2));
    expect(bodyOf(calls(TOKEN)[1]).get('refresh_token')).toBe('other');

    first(
      json({
        access_token: 'stale',
        refresh_token: 'r-stale',
        expires_in: 300,
      }),
    );
    await expect(before).rejects.toBeInstanceOf(SignedOut);
    answer(
      json({ access_token: 'fresh', refresh_token: 'r3', expires_in: 300 }),
    );
    expect(await after).toBe('fresh');
    expect(await readSession()).toMatchObject({
      accessToken: 'fresh',
      refreshToken: 'r3',
    });
  });

  it('changingTheServerDropsTheRefreshInFlight', async () => {
    await saveSession(expired);
    let answer!: (response: Response) => void;
    token = () => new Promise((resolve) => (answer = resolve));
    const before = accessToken();
    await vi.waitFor(() => expect(calls(TOKEN)).toHaveLength(1));
    await setServerUrl(OTHER_SERVER);
    answer(
      json({
        access_token: 'stale',
        refresh_token: 'r-stale',
        expires_in: 300,
      }),
    );
    await expect(before).rejects.toBeInstanceOf(SignedOut);
    expect(await readSession()).toBeNull();
  });
});

describe('another tab changes the server', () => {
  const expired = {
    accessToken: 'old',
    refreshToken: 'r1',
    expiresAt: Date.now() - 1000,
  };

  it('aSessionForAnotherServerIsNoSession', async () => {
    await saveSession({ accessToken: 'a', expiresAt: Date.now() + 600_000 });
    localStorage.setItem('wealth:server', OTHER_SERVER);
    expect(await readSession()).toBeNull();
    await expect(accessToken()).rejects.toBeInstanceOf(SignedOut);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('aTokenIsOnlyGivenForTheServerAsked', async () => {
    await saveSession({ accessToken: 'a', expiresAt: Date.now() + 600_000 });
    await expect(accessToken(OTHER_SERVER)).rejects.toBeInstanceOf(SignedOut);
    expect(await accessToken(SERVER)).toBe('a');
  });

  it('aRefreshInFlightIsNotStoredForTheNewServer', async () => {
    await saveSession(expired);
    let answer!: (response: Response) => void;
    token = () => new Promise((resolve) => (answer = resolve));
    const before = accessToken();
    await vi.waitFor(() => expect(calls(TOKEN)).toHaveLength(1));
    await otherTabSwitchesTo(OTHER_SERVER);
    answer(
      json({
        access_token: 'stale',
        refresh_token: 'r-stale',
        expires_in: 300,
      }),
    );
    await expect(before).rejects.toBeInstanceOf(SignedOut);
    expect(await storedSession()).toBeNull();
    await expect(accessToken()).rejects.toBeInstanceOf(SignedOut);
  });

  it('theRefreshGoesToTheNewServersIssuer', async () => {
    await startLogin();
    await otherTabSwitchesTo(OTHER_SERVER);
    await saveSession({
      ...expired,
      server: OTHER_SERVER,
      issuer: OTHER_ISSUER,
      refreshToken: 'rB',
    });
    expect(await accessToken()).toBe('new');
    expect(calls(TOKEN)).toHaveLength(0);
    const other = calls(endpointsOf(OTHER_ISSUER).token_endpoint);
    expect(other).toHaveLength(1);
    expect(bodyOf(other[0]).get('refresh_token')).toBe('rB');
  });
});

describe('logout', () => {
  it('logoutEndsTheProviderSession', async () => {
    await saveSession({
      accessToken: 'a',
      refreshToken: 'r1',
      idToken: 'id-token',
      expiresAt: Date.now() + 600_000,
    });
    await logout();
    expect(await readSession()).toBeNull();
    const revoke = calls(endpointsOf(ISSUER).revocation_endpoint);
    expect(revoke).toHaveLength(1);
    const body = bodyOf(revoke[0]);
    expect(body.get('token')).toBe('r1');
    expect(body.get('client_id')).toBe('wealth-web');
    expect(navigate).toHaveBeenCalledOnce();
    const url = new URL(vi.mocked(navigate).mock.calls[0][0]);
    expect(`${url.origin}${url.pathname}`).toBe(
      endpointsOf(ISSUER).end_session_endpoint,
    );
    expect(url.searchParams.get('post_logout_redirect_uri')).toBe(
      'http://localhost:3000/',
    );
    expect(url.searchParams.get('id_token_hint')).toBe('id-token');
  });

  it('logoutSendsNothingToAnotherIdentityProvider', async () => {
    // The server moved to another provider since this session was opened.
    await saveSession({
      issuer: 'http://localhost:8380/realms/old',
      accessToken: 'a',
      refreshToken: 'r1',
      idToken: 'id-token',
      expiresAt: Date.now() + 600_000,
    });
    await logout();
    expect(await readSession()).toBeNull();
    expect(calls(endpointsOf(ISSUER).revocation_endpoint)).toHaveLength(0);
    expect(navigate).not.toHaveBeenCalled();
    for (const [url, init] of fetchMock.mock.calls) {
      expect(url).not.toContain('id-token');
      expect((init?.body as string | undefined) ?? '').not.toContain('r1');
    }
  });

  it('logoutWithoutARefreshTokenRevokesNothing', async () => {
    await saveSession({
      accessToken: 'a',
      idToken: 'id-token',
      expiresAt: Date.now() + 600_000,
    });
    await logout();
    expect(calls(endpointsOf(ISSUER).revocation_endpoint)).toHaveLength(0);
    expect(navigate).toHaveBeenCalledOnce();
  });
});
