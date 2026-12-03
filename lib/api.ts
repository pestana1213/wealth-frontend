import { accessToken, forgetSession, SignedOut } from '@/lib/auth';
import { cannotReachServer } from '@/lib/reach';
import { serverUrl } from '@/lib/server';

// Said when the server gives no detail of its own.
const messages: Record<number, string> = {
  400: 'Verifica os dados e tenta outra vez.',
  401: 'Sessão terminada. Entra outra vez para continuares.',
  404: 'Registo não encontrado.',
  409: 'Conflito com o estado atual. Atualiza e tenta outra vez.',
  502: 'Não foi possível contactar o wealth-service. Verifica se está a correr.',
};

// Field names of validation errors, as the person knows them.
const FIELDS: Record<string, string> = {
  transactionAmount: 'Montante',
  occurredAt: 'Data',
  category: 'Categoria',
  description: 'Nota',
  name: 'Nome',
  currentAmount: 'Valor',
  goalAmount: 'Objetivo',
  goalObjective: 'Data do objetivo',
  accountId: 'Conta',
  value: 'Valor',
  valuedAt: 'Data',
  type: 'Tipo',
  frequency: 'Frequência',
  day: 'Dia',
  startsOn: 'Início',
  endsOn: 'Fim',
  mode: 'Modo',
};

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
    const fields = Object.entries(problem.errors ?? {}).map(
      ([field, message]) => `${FIELDS[field] ?? field}: ${message}`,
    );
    const detail =
      problem.detail?.trim() ||
      messages[status] ||
      `O pedido falhou (${status}).`;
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

async function problemOf(response: Response): Promise<Problem> {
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

export async function request<T>(
  path: string,
  body?: object,
  method = body ? 'POST' : 'GET',
): Promise<T> {
  const headers: Record<string, string> = body
    ? { 'Content-Type': 'application/json' }
    : {};
  // The token asked for is this server's, and goes nowhere else even if the
  // address changes meanwhile (here or in another tab).
  const server = serverUrl();
  try {
    headers.Authorization = `Bearer ${await accessToken(server)}`;
  } catch (error) {
    if (error instanceof SignedOut)
      window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
    throw error;
  }
  let response: Response;
  try {
    response = await fetch(
      `${server}${path}`,
      body
        ? { method, headers, body: JSON.stringify(body) }
        : { method, headers },
    );
  } catch {
    throw new Error(cannotReachServer(server));
  }
  // No session, or one that expired beyond rescue: the stored tokens are
  // dropped and the app shows its login.
  if (response.status === 401) {
    await forgetSession();
    window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
    throw new TokenRefused();
  }
  if (!response.ok)
    throw new ApiError(response.status, await problemOf(response));
  // 204 No Content has no body to parse: archiving and deleting return nothing.
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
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
