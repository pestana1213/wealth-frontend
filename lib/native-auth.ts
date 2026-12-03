'use client';
import { registerPlugin } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';

/* Login for the Android build, which has no server to hold a session.

   The way in is the browser (startLogin): an OIDC authorization code with
   PKCE. It follows RFC 8252: the login page opens in the system browser as a
   sheet over the app (a partial Custom Tab, android/.../AuthSheetPlugin.java)
   and returns through the app's scheme.

   The identity provider's application is a public "Native" one, so the APK
   carries no secret. Tokens live in the app's private storage; backups are
   off in the manifest so they never leave the phone. */

const ISSUER = (import.meta.env.VITE_OIDC_ISSUER || '').replace(/\/$/, '');
const CLIENT_ID = import.meta.env.VITE_OIDC_CLIENT_ID || '';
// The app id doubles as the URL scheme: only this app can claim it.
const SCHEME = 'com.joaonogueira.wealth';
export const CALLBACK = `${SCHEME}:/callback`;
const LOGGED_OUT = `${SCHEME}:/logout`;
// offline_access is what buys the refresh token.
const SCOPE = 'openid profile email offline_access';
// Renew this far ahead of expiry so a request never leaves with a dying token.
const MARGIN = 60_000;

const STORED_SESSION = 'wealth:session';
const STORED_PENDING = 'wealth:login-pending';

export type NativeSession = {
  // wealth-service's id for this user, learnt when registering after login.
  userId?: string;
  // A browser login leaves an identity provider cookie behind that logout must clear.
  via?: 'browser';
  accessToken: string;
  refreshToken?: string;
  idToken?: string;
  expiresAt: number;
  name?: string;
  email?: string;
};
type Pending = { state: string; verifier: string; via: 'browser' };
type Endpoints = {
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint: string;
  end_session_endpoint?: string;
  revocation_endpoint?: string;
};
type Tokens = {
  access_token: string;
  refresh_token?: string;
  id_token?: string;
  expires_in?: number;
};

// The browser sheet follows the app's theme, not only the system's.
const AuthSheet = registerPlugin<{
  open(options: { url: string; dark: boolean }): Promise<void>;
}>('AuthSheet');
const openSheet = (url: string) =>
  AuthSheet.open({
    url,
    dark: document.documentElement.classList.contains('dark'),
  });

export const nativeLoginConfigured = () => Boolean(ISSUER && CLIENT_ID);

/* ------------------------------------------------------------------ storage */
async function readJson<T>(key: string): Promise<T | null> {
  const { value } = await Preferences.get({ key });
  if (!value) return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}
const writeJson = (key: string, value: unknown) =>
  value == null
    ? Preferences.remove({ key })
    : Preferences.set({ key, value: JSON.stringify(value) });

export const readSession = () => readJson<NativeSession>(STORED_SESSION);
const saveSession = (session: NativeSession | null) =>
  writeJson(STORED_SESSION, session);
export async function rememberUser(userId: string) {
  const session = await readSession();
  if (session) await saveSession({ ...session, userId });
}

/* ------------------------------------------------------------------ helpers */
let discovery: Promise<Endpoints> | undefined;
// Forgets the cached lookup, e.g. after the server (and its issuer) changed.
export const resetDiscovery = () => {
  discovery = undefined;
};
function endpoints(): Promise<Endpoints> {
  if (!discovery)
    discovery = fetch(`${ISSUER}/.well-known/openid-configuration`)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json() as Promise<Endpoints>;
      })
      .catch(() => {
        // A failed lookup must not stick for the rest of the app's life.
        discovery = undefined;
        throw new Error(
          'Não foi possível contactar o fornecedor de identidade. Confirma a ligação à rede.',
        );
      });
  return discovery;
}

function base64Url(bytes: Uint8Array) {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const random = () => base64Url(crypto.getRandomValues(new Uint8Array(32)));
async function challengeOf(verifier: string) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(verifier),
  );
  return base64Url(new Uint8Array(digest));
}

async function tokenRequest(body: Record<string, string>): Promise<Tokens> {
  const { token_endpoint } = await endpoints();
  const response = await fetch(token_endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: new URLSearchParams({ client_id: CLIENT_ID, ...body }).toString(),
  });
  const result = (await response.json().catch(() => ({}))) as Tokens & {
    error?: string;
    error_description?: string;
  };
  if (!response.ok || !result.access_token)
    throw new TokenError(
      result.error_description || result.error || `HTTP ${response.status}`,
      response.status >= 400 && response.status < 500,
    );
  return result;
}
// `rejected` means the identity provider refused the grant, so retrying with
// the same refresh token can never work; anything else may be a passing fault.
class TokenError extends Error {
  constructor(
    message: string,
    readonly rejected: boolean,
  ) {
    super(message);
  }
}

const fromTokens = (tokens: Tokens, previous?: NativeSession): NativeSession => ({
  ...previous,
  accessToken: tokens.access_token,
  // The identity provider may rotate refresh tokens: the old one stops working once used.
  refreshToken: tokens.refresh_token ?? previous?.refreshToken,
  idToken: tokens.id_token ?? previous?.idToken,
  expiresAt: Date.now() + (tokens.expires_in ?? 3600) * 1000,
});

/* ------------------------------------------------------------------ login */
// A fresh PKCE pair and state for one login attempt.
async function prepare(via: 'browser') {
  if (!nativeLoginConfigured())
    throw new Error(
      'Esta build não tem o login configurado (VITE_OIDC_CLIENT_ID).',
    );
  const pending: Pending = { state: random(), verifier: random(), via };
  // Stored, not kept in memory: Android may kill the app while the browser is
  // in front, and the callback must still be checked against this attempt.
  await writeJson(STORED_PENDING, pending);
  return {
    state: pending.state,
    challenge: await challengeOf(pending.verifier),
  };
}

export async function startLogin() {
  const { authorization_endpoint } = await endpoints();
  const { state, challenge } = await prepare('browser');
  const url = new URL(authorization_endpoint);
  url.search = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: CALLBACK,
    response_type: 'code',
    scope: SCOPE,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString();
  await openSheet(url.toString());
}

export const isCallback = (url: string) => url.startsWith(CALLBACK);
export const isLoggedOut = (url: string) => url.startsWith(LOGGED_OUT);

// The same redirect can arrive twice, as the launch URL and as an event, when
// Android restarted the app while the browser was in front.
const handled = new Set<string>();

// Turns the redirect back into a session. Resolves null when the URL belongs
// to no login this app started, e.g. an old link opened twice.
export async function finishLogin(url: string): Promise<NativeSession | null> {
  if (handled.has(url)) return null;
  handled.add(url);
  const pending = await readJson<Pending>(STORED_PENDING);
  const params = new URL(url.replace(`${SCHEME}:`, 'https://callback')).searchParams;
  if (!pending || params.get('state') !== pending.state) return null;
  await writeJson(STORED_PENDING, null);
  const error = params.get('error');
  if (error)
    throw new Error(
      error === 'access_denied'
        ? 'O início de sessão foi cancelado.'
        : params.get('error_description') || error,
    );
  const code = params.get('code');
  if (!code) throw new Error('O fornecedor de identidade não devolveu um código de acesso.');
  const session: NativeSession = {
    ...fromTokens(
      await tokenRequest({
        grant_type: 'authorization_code',
        code,
        redirect_uri: CALLBACK,
        code_verifier: pending.verifier,
      }),
    ),
    via: pending.via,
  };
  // The profile comes from the identity provider, over the same TLS channel as the tokens.
  try {
    const { userinfo_endpoint } = await endpoints();
    const response = await fetch(userinfo_endpoint, {
      headers: { Authorization: `Bearer ${session.accessToken}` },
    });
    if (response.ok) {
      const info = (await response.json()) as {
        name?: string;
        preferred_username?: string;
        email?: string;
      };
      session.name = info.name ?? info.preferred_username;
      session.email = info.email;
    }
  } catch {
    /* The name is cosmetic; the session is valid without it. */
  }
  await saveSession(session);
  return session;
}

/* ------------------------------------------------------------------ tokens */
export class SignedOut extends Error {
  constructor() {
    super('Sessão terminada. Entra outra vez para continuares.');
  }
}

// One refresh at a time: with rotation, two parallel refreshes spend the same
// token twice and the second one signs the user out.
let renewing: Promise<NativeSession> | undefined;

export async function accessToken(): Promise<string> {
  const session = await readSession();
  if (!session) throw new SignedOut();
  if (session.expiresAt - Date.now() > MARGIN) return session.accessToken;
  if (!session.refreshToken) {
    await saveSession(null);
    throw new SignedOut();
  }
  renewing ??= tokenRequest({
    grant_type: 'refresh_token',
    refresh_token: session.refreshToken,
  })
    .then(async (tokens) => {
      const renewed = fromTokens(tokens, session);
      await saveSession(renewed);
      return renewed;
    })
    .catch(async (error: unknown) => {
      if (error instanceof TokenError && error.rejected) {
        await saveSession(null);
        throw new SignedOut();
      }
      throw new Error(
        'Não foi possível renovar a sessão. Confirma a ligação à rede.',
      );
    })
    .finally(() => {
      renewing = undefined;
    });
  return (await renewing).accessToken;
}

export const forgetSession = () => saveSession(null);
export const forgetPending = () => writeJson(STORED_PENDING, null);

/* ------------------------------------------------------------------ logout */
// Revokes the refresh token. After a browser login it also ends the identity
// provider's session; otherwise the next browser login would walk straight
// back in without a prompt. 
export async function logout() {
  const session = await readSession();
  await saveSession(null);
  if (!session) return;
  try {
    const { revocation_endpoint, end_session_endpoint } = await endpoints();
    if (revocation_endpoint && session.refreshToken)
      await fetch(revocation_endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: CLIENT_ID,
          token: session.refreshToken,
          token_type_hint: 'refresh_token',
        }).toString(),
      }).catch(() => undefined);
    if (end_session_endpoint && session.via === 'browser') {
      const url = new URL(end_session_endpoint);
      url.search = new URLSearchParams({
        client_id: CLIENT_ID,
        post_logout_redirect_uri: LOGGED_OUT,
        ...(session.idToken ? { id_token_hint: session.idToken } : {}),
      }).toString();
      await openSheet(url.toString());
    }
  } catch {
    /* Offline: the local session is gone, which is what matters here. */
  }
}
