import { forgetPending, forgetSession, resetDiscovery } from '@/lib/auth';

const STORED = 'wealth:server';
const LEGACY = 'wealth:apiUrl';
const CLIENT_CONFIG = 'wealth:client-config';

const local = (url: URL) => url.hostname === 'localhost' || url.hostname === '127.0.0.1';

// Requests carry a bearer token: https, except for a server on this machine.
export function normalizeServerUrl(input: string): string {
  const text = input.trim().replace(/\/+$/, '');
  const url = (() => {
    try {
      return new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    } catch {
      return null;
    }
  })();
  if (!text || !url || !url.hostname || !/^https?:$/.test(url.protocol))
    throw new Error('Endereço do servidor inválido.');
  if (url.protocol === 'http:' && !local(url))
    throw new Error('O endereço tem de usar https (http só é aceite para localhost).');
  return `${url.protocol}//${url.host}${url.pathname === '/' ? '' : url.pathname.replace(/\/+$/, '')}`;
}

const defaultUrl = () => import.meta.env.VITE_DEFAULT_SERVER_URL || '';

export function serverUrl(): string {
  try {
    const old = localStorage.getItem(LEGACY);
    if (old) {
      if (!localStorage.getItem(STORED)) localStorage.setItem(STORED, old);
      localStorage.removeItem(LEGACY);
    }
    return localStorage.getItem(STORED) || defaultUrl();
  } catch {
    return defaultUrl();
  }
}

// Another server means another user base: the session, the login in progress
// and the client the server published all belong to the old one. Resolves
// whether the address changed.
export async function setServerUrl(url: string): Promise<boolean> {
  const next = normalizeServerUrl(url);
  const changed = next !== serverUrl();
  if (changed) {
    // Clear first: if that fails the address stays, and the old server's token
    // can never be sent to the new one.
    await forgetSession();
    await forgetPending();
    localStorage.removeItem(CLIENT_CONFIG);
    resetDiscovery();
  }
  localStorage.setItem(STORED, next);
  return changed;
}

// The server's public OIDC client, which the app logs in with.
export type ClientConfig = { issuer: string; clientId: string };
type Cached = ClientConfig & { server: string };

const NO_LOGIN =
  'Este servidor não tem o login da app configurado: falta definir OIDC_PUBLIC_CLIENT_ID no wealth-service.';

// Read from the server once, then kept until the address changes. The copy
// names its server, so it is never used for another one.
export async function loadClientConfig(): Promise<ClientConfig> {
  const server = serverUrl();
  if (!server) throw new Error('Indica primeiro o endereço do servidor.');
  const cached = (() => {
    try {
      return JSON.parse(localStorage.getItem(CLIENT_CONFIG) || 'null') as Cached | null;
    } catch {
      return null;
    }
  })();
  if (cached?.server === server && cached.issuer && cached.clientId)
    return { issuer: cached.issuer, clientId: cached.clientId };

  let response: Response;
  try {
    response = await fetch(`${server}/client-config`, { headers: { Accept: 'application/json' } });
  } catch {
    throw new Error(
      `Não foi possível contactar ${server}. Confirma o endereço e que o servidor aceita esta origem (CORS_ALLOWED_ORIGINS).`,
    );
  }
  // Older servers guard every path, so they ask for a token here instead of a 404.
  if (response.status === 401 || response.status === 404) throw new Error(NO_LOGIN);
  if (!response.ok)
    throw new Error(`O servidor respondeu ${response.status} ao pedir a configuração de login.`);
  const body = (await response.json().catch(() => null)) as Partial<ClientConfig> | null;
  if (typeof body?.issuer !== 'string' || typeof body.clientId !== 'string' || !body.clientId)
    throw new Error('O servidor devolveu uma configuração de login inválida.');
  const config = { issuer: checkIssuer(body.issuer), clientId: body.clientId };
  // An answer that arrives after the address changed belongs to no one.
  if (serverUrl() === server)
    localStorage.setItem(CLIENT_CONFIG, JSON.stringify({ server, ...config } satisfies Cached));
  return config;
}

// The tokens travel to the issuer: the same rule as for the server.
function checkIssuer(issuer: string) {
  const url = (() => {
    try {
      return new URL(issuer);
    } catch {
      return null;
    }
  })();
  if (!url || !/^https?:$/.test(url.protocol))
    throw new Error('O servidor indicou um fornecedor de identidade inválido.');
  if (url.protocol === 'http:' && !local(url))
    throw new Error(
      'O fornecedor de identidade indicado pelo servidor tem de usar https (http só é aceite para localhost).',
    );
  return issuer.replace(/\/+$/, '');
}
