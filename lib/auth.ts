'use client';
import { registerPlugin } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { navigate } from '@/lib/navigate';
import { isNative } from '@/lib/platform';
import { loadClientConfig } from '@/lib/server';

/* Login, the same on the web and on Android: an OIDC authorization code with
   PKCE against the public client the server publishes at /client-config.

   The web leaves for the identity provider's page and comes back to
   /callback (src/main.tsx). Android follows RFC 8252: the login page opens in
   the system browser as a sheet over the app (a partial Custom Tab,
   android/.../AuthSheetPlugin.java) and returns through the app's scheme.

   The client is public, so the app carries no secret. Tokens live in
   Preferences: the app's private storage on Android, where backups are off in
   the manifest so they never leave the phone; localStorage on the web. */

// The app id doubles as the URL scheme: only this app can claim it.
const SCHEME = 'com.joaonogueira.wealth';
const NATIVE_CALLBACK = `${SCHEME}:/callback`;
const NATIVE_LOGGED_OUT = `${SCHEME}:/logout`;
// Renew this far ahead of expiry so a request never leaves with a dying token.
const MARGIN = 60_000;

const STORED_SESSION = 'wealth:session';
const STORED_PENDING = 'wealth:login-pending';
// Where the web callback leaves a failed login for the welcome screen.
export const LOGIN_ERROR = 'wealth:login-error';

export const redirectUri = () =>
  isNative() ? NATIVE_CALLBACK : `${window.location.origin}/callback`;
// offline_access is what buys Android a refresh token that outlives the
// identity provider's browser session; the web lives within that session.
const scope = () => (isNative() ? 'openid profile email offline_access' : 'openid profile email');
const loggedOutUri = () => (isNative() ? NATIVE_LOGGED_OUT : `${window.location.origin}/`);

export type Session = {
  // wealth-service's id for this user, learnt when registering after login.
  userId?: string;
  accessToken: string;
  refreshToken?: string;
  idToken?: string;
  expiresAt: number;
  name?: string;
  email?: string;
};
type Pending = { state: string; verifier: string };
type Endpoints = {
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint: string;
  end_session_endpoint?: string;
  revocation_endpoint?: string;
};
type Provider = { clientId: string; endpoints: Endpoints };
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
async function open(url: string) {
  if (!isNative()) return navigate(url);
  await AuthSheet.open({
    url,
    dark: document.documentElement.classList.contains('dark'),
  });
}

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

// Bumped whenever the session is dropped or replaced (sign-out, another
// server, a new login). Work started under an older epoch (a refresh, a
// login, remembering the user) must not store or hand out its result: it
// belongs to a session that is gone.
let epoch = 0;
// One refresh at a time: with rotation, two parallel refreshes spend the same
// token twice and the second one signs the user out.
let renewing: Promise<Session> | undefined;
function newEpoch() {
  epoch += 1;
  renewing = undefined;
}

export const readSession = () => readJson<Session>(STORED_SESSION);
const saveSession = (session: Session | null) => writeJson(STORED_SESSION, session);
export async function rememberUser(userId: string) {
  // A refresh in flight is about to store rotated tokens: wait for it, or
  // they would be overwritten with the spent ones.
  await renewing?.catch(() => undefined);
  const started = epoch;
  const session = await readSession();
  if (session && started === epoch) await saveSession({ ...session, userId });
}

export async function forgetSession() {
  newEpoch();
  await saveSession(null);
}
export const forgetPending = () => writeJson(STORED_PENDING, null);

/* ------------------------------------------------------------------ helpers */
let discovery: Promise<Provider> | undefined;
// Forgets the cached lookup and anything in flight for the old session, e.g.
// after the server (and its issuer) changed.
export function resetDiscovery() {
  newEpoch();
  discovery = undefined;
}
function provider(): Promise<Provider> {
  if (discovery) return discovery;
  const lookup: Promise<Provider> = (async () => {
    const { issuer, clientId } = await loadClientConfig();
    const unreachable = () =>
      new Error('Não foi possível contactar o fornecedor de identidade. Confirma a ligação à rede.');
    const response = await fetch(`${issuer}/.well-known/openid-configuration`).catch(() => {
      throw unreachable();
    });
    if (!response.ok) throw unreachable();
    return { clientId, endpoints: (await response.json()) as Endpoints };
  })().catch((error: unknown) => {
    // A failed lookup must not stick for the rest of the app's life.
    if (discovery === lookup) discovery = undefined;
    throw error;
  });
  discovery = lookup;
  return lookup;
}

function base64Url(bytes: Uint8Array) {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const random = () => base64Url(crypto.getRandomValues(new Uint8Array(32)));
async function challengeOf(verifier: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

async function tokenRequest(body: Record<string, string>): Promise<Tokens> {
  const { clientId, endpoints } = await provider();
  const response = await fetch(endpoints.token_endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: new URLSearchParams({ client_id: clientId, ...body }).toString(),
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

const fromTokens = (tokens: Tokens, previous?: Session): Session => ({
  ...previous,
  accessToken: tokens.access_token,
  // The identity provider may rotate refresh tokens: the old one stops working once used.
  refreshToken: tokens.refresh_token ?? previous?.refreshToken,
  idToken: tokens.id_token ?? previous?.idToken,
  expiresAt: Date.now() + (tokens.expires_in ?? 3600) * 1000,
});

/* ------------------------------------------------------------------ login */
export async function startLogin() {
  const { clientId, endpoints } = await provider();
  // Stored, not kept in memory: the web leaves the page, and Android may kill
  // the app while the browser is in front; the callback must still be
  // checked against this attempt.
  const pending: Pending = { state: random(), verifier: random() };
  await writeJson(STORED_PENDING, pending);
  const url = new URL(endpoints.authorization_endpoint);
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: scope(),
    state: pending.state,
    code_challenge: await challengeOf(pending.verifier),
    code_challenge_method: 'S256',
  }).toString();
  await open(url.toString());
}

export function isCallback(url: string) {
  const callback = redirectUri();
  return url === callback || url.startsWith(`${callback}?`) || url.startsWith(`${callback}#`);
}
export const isLoggedOut = (url: string) => url.startsWith(NATIVE_LOGGED_OUT);

// The same redirect can arrive twice, as the launch URL and as an event, when
// Android restarted the app while the browser was in front.
const handled = new Set<string>();

// Turns the redirect back into a session. Resolves null when the URL belongs
// to no login this app started (an old link opened twice), or when the
// session was dropped meanwhile (the server changed).
export async function finishLogin(url: string): Promise<Session | null> {
  if (handled.has(url)) return null;
  handled.add(url);
  const started = epoch;
  const pending = await readJson<Pending>(STORED_PENDING);
  const params = new URL(url.replace(`${SCHEME}:`, 'https://callback')).searchParams;
  if (!pending || params.get('state') !== pending.state) return null;
  await forgetPending();
  const error = params.get('error');
  if (error)
    throw new Error(
      error === 'access_denied'
        ? 'O início de sessão foi cancelado.'
        : params.get('error_description') || error,
    );
  const code = params.get('code');
  if (!code) throw new Error('O fornecedor de identidade não devolveu um código de acesso.');
  const session = fromTokens(
    await tokenRequest({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri(),
      code_verifier: pending.verifier,
    }),
  );
  if (started !== epoch) return null;
  // The profile comes from the identity provider, over the same TLS channel as the tokens.
  try {
    const { endpoints } = await provider();
    const response = await fetch(endpoints.userinfo_endpoint, {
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
  // Signed out, or another server, while the login was finishing.
  if (started !== epoch) return null;
  // A new session: whatever was in flight for the previous one is dropped.
  newEpoch();
  await saveSession(session);
  return session;
}

/* ------------------------------------------------------------------ tokens */
export class SignedOut extends Error {
  constructor() {
    super('Sessão terminada. Entra outra vez para continuares.');
  }
}

function renew(session: Session, refreshToken: string): Promise<Session> {
  const started = epoch;
  const attempt: Promise<Session> = tokenRequest({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  })
    .then(async (tokens) => {
      // Signed out, or another server, while the request was out.
      if (started !== epoch) throw new SignedOut();
      const renewed = fromTokens(tokens, session);
      await saveSession(renewed);
      return renewed;
    })
    .catch(async (error: unknown) => {
      if (error instanceof SignedOut) throw error;
      if (error instanceof TokenError && error.rejected) {
        if (started === epoch) await forgetSession();
        throw new SignedOut();
      }
      throw new Error('Não foi possível renovar a sessão. Confirma a ligação à rede.');
    })
    .finally(() => {
      if (renewing === attempt) renewing = undefined;
    });
  return attempt;
}

export async function accessToken(): Promise<string> {
  const started = epoch;
  const session = await readSession();
  if (!session || started !== epoch) throw new SignedOut();
  if (session.expiresAt - Date.now() > MARGIN) return session.accessToken;
  if (!session.refreshToken) {
    await forgetSession();
    throw new SignedOut();
  }
  renewing ??= renew(session, session.refreshToken);
  return (await renewing).accessToken;
}

/* ------------------------------------------------------------------ logout */
// Revokes the refresh token and ends the identity provider's session;
// otherwise the next login would walk straight back in without a prompt. The
// web leaves for the provider's logout page, which sends it back to /.
export async function logout() {
  const session = await readSession();
  await forgetSession();
  try {
    const { clientId, endpoints } = await provider();
    if (endpoints.revocation_endpoint && session?.refreshToken)
      await fetch(endpoints.revocation_endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          token: session.refreshToken,
          token_type_hint: 'refresh_token',
        }).toString(),
      }).catch(() => undefined);
    if (endpoints.end_session_endpoint) {
      const url = new URL(endpoints.end_session_endpoint);
      url.search = new URLSearchParams({
        client_id: clientId,
        post_logout_redirect_uri: loggedOutUri(),
        ...(session?.idToken ? { id_token_hint: session.idToken } : {}),
      }).toString();
      await open(url.toString());
    }
  } catch {
    /* Offline, or no login on this server: the local session is gone, which
       is what matters here. */
  }
}
