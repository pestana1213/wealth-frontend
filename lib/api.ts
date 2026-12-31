import { accessToken, forgetSession, SignedOut } from '@/lib/auth';
import { t } from '@/lib/i18n';
import { cannotReachServer } from '@/lib/reach';
import { serverUrl } from '@/lib/server';

// An RFC 9457 problem, as wealth-service sends every error.
export type Problem = {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  instance?: string;
  errors?: Record<string, string>;
};

// A refused request. `status` decides the behaviour; the message is the
// server's detail, for the person to read.
export class ApiError extends Error {
  readonly status: number;
  readonly problem: Problem;
  constructor(status: number, problem: Problem) {
    const { errors } = t();
    const names: Record<string, string | undefined> = errors.fields;
    const said: Record<number, string | undefined> = errors.status;
    const fields = Object.entries(problem.errors ?? {}).map(
      ([field, message]) => `${names[field] ?? field}: ${message}`,
    );
    const detail =
      problem.detail?.trim() || said[status] || errors.requestFailed(status);
    super(fields.length ? `${detail} (${fields.join('; ')})` : detail);
    this.name = 'ApiError';
    this.status = status;
    this.problem = problem;
  }
  // The server says when trying again can work ("… retry").
  get retryable() {
    return this.status === 409 && /retry/i.test(this.problem.detail ?? '');
  }
}

export const isApiError = (
  error: unknown,
  status?: number,
): error is ApiError =>
  error instanceof ApiError &&
  (status === undefined || error.status === status);

export async function problemOf(response: Response): Promise<Problem> {
  try {
    const text = await response.text();
    const body = text ? (JSON.parse(text) as unknown) : {};
    return body && typeof body === 'object' ? (body as Problem) : {};
  } catch {
    // An error page that is not JSON says nothing the person can use.
    return {};
  }
}

// Fired when wealth-service refuses the token: the app shows the login again
// instead of an error on every screen.
export const SIGNED_OUT_EVENT = 'wealth:signed-out';

// wealth-service itself answered 401: the identity provider gave a token, and
// the server would not take it. Right after a login that is no expired
// session but a mismatch between the two, which use-wealth.ts explains.
export class TokenRefused extends SignedOut {}

// No answer from wealth-service: the network failed, it took too long, a
// proxy in front says the service is down, or a token could not be renewed.
// Server mode then shows its copy of the data, read only.
export class Unreachable extends Error {}

// Long enough for a snapshot over a slow phone network; a server that is
// asleep never answers at all.
const TIMEOUT_MS = 20_000;
// More for a large body, such as a photo's: at 8 KB/s, about the slowest
// phone network. Otherwise it would time out on every try, and hold up the
// changes queued behind it for good.
const UPLOAD_BYTES_PER_MS = 8;
const FREE_BYTES = 16_384;
const timeoutFor = (bytes: number) =>
  TIMEOUT_MS + Math.ceil(Math.max(0, bytes - FREE_BYTES) / UPLOAD_BYTES_PER_MS);
// What a reverse proxy answers while the service behind it is down.
const PROXY_DOWN = new Set([502, 503, 504]);

export async function request<T>(
  path: string,
  body?: object,
  method = body ? 'POST' : 'GET',
  extra: Record<string, string> = {},
): Promise<T> {
  const headers: Record<string, string> = body
    ? { 'Content-Type': 'application/json', ...extra }
    : { ...extra };
  // The token asked for is this server's, and goes nowhere else even if the
  // address changes meanwhile (here or in another tab).
  const server = serverUrl();
  const unreachable = () => new Unreachable(cannotReachServer(server));
  try {
    headers.Authorization = `Bearer ${await accessToken(server)}`;
  } catch (error) {
    if (!(error instanceof SignedOut))
      throw new Unreachable((error as Error).message);
    window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
    throw error;
  }
  const sent = body && JSON.stringify(body);
  const signal = AbortSignal.timeout(timeoutFor(sent?.length ?? 0));
  let response: Response;
  try {
    response = await fetch(
      `${server}${path}`,
      sent
        ? { method, headers, body: sent, signal }
        : { method, headers, signal },
    );
  } catch {
    throw unreachable();
  }
  // No session, or one that expired beyond rescue: the stored tokens are
  // dropped and the app shows its login.
  if (response.status === 401) {
    await forgetSession();
    window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
    throw new TokenRefused();
  }
  if (PROXY_DOWN.has(response.status)) throw unreachable();
  if (!response.ok)
    throw new ApiError(response.status, await problemOf(response));
  // 204 No Content has no body to parse: archiving and deleting return nothing.
  if (response.status === 204) return undefined as T;
  // The body can still be cut off or time out on the way.
  return (await response.json().catch((error: unknown) => {
    throw error instanceof SyntaxError ? error : unreachable();
  })) as T;
}

// Sends a change again when the server says the conflict was momentary (an
// account or bucket busy with another movement). A 409 changed nothing, so
// trying again cannot apply it twice.
export async function withRetry<T>(
  task: () => Promise<T>,
  attempts = 3,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await task();
    } catch (error) {
      if (attempt >= attempts || !isApiError(error) || !error.retryable)
        throw error;
      await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
    }
  }
}
