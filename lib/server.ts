import { forgetPending, forgetSession, resetDiscovery } from '@/lib/auth';
import { cannotReachServer } from '@/lib/reach';

const STORED = 'wealth:server';
const LEGACY = 'wealth:apiUrl';

// Earlier builds kept the server's login client here, for good: a server
// that later changed its client or identity provider stayed stuck on the old
// one. The client is now read on every start, so any copy left is dropped.
try {
  localStorage.removeItem('wealth:client-config');
} catch {
  /* No storage: nothing was kept either. */
}

const local = (url: URL) =>
  url.hostname === 'localhost' || url.hostname === '127.0.0.1';
const parse = (text: string) => {
  try {
    return new URL(text);
  } catch {
    return null;
  }
};

// Requests carry a bearer token: https, except for a server on this machine.
// Without a scheme, https is assumed, and http for this machine.
export function normalizeServerUrl(input: string): string {
  const text = input.trim().replace(/\/+$/, '');
  const url = /^[a-z][a-z\d+.-]*:\/\//i.test(text)
    ? parse(text)
    : (() => {
        const probe = parse(`https://${text}`);
        return probe && local(probe) ? parse(`http://${text}`) : probe;
      })();
  if (!text || !url || !url.hostname || !/^https?:$/.test(url.protocol))
    throw new Error('Endereço do servidor inválido.');
  if (url.protocol === 'http:' && !local(url))
    throw new Error(
      'O endereço tem de usar https (http só é aceite para localhost).',
    );
  return `${url.protocol}//${url.host}${url.pathname === '/' ? '' : url.pathname.replace(/\/+$/, '')}`;
}

// An address that did not come through the form (the build's default, or one
// an older version stored) obeys the same rules; one that fails is ignored.
const checked = (value: string | null | undefined) => {
  if (!value) return '';
  try {
    return normalizeServerUrl(value);
  } catch {
    return '';
  }
};

const defaultUrl = () => checked(import.meta.env.VITE_DEFAULT_SERVER_URL);

export function serverUrl(): string {
  try {
    const old = localStorage.getItem(LEGACY);
    if (old) {
      const migrated = checked(old);
      if (migrated && !localStorage.getItem(STORED))
        localStorage.setItem(STORED, migrated);
      localStorage.removeItem(LEGACY);
    }
    return localStorage.getItem(STORED) || defaultUrl();
  } catch {
    return defaultUrl();
  }
}

// The server's public OIDC client, which the app logs in with.
export type ClientConfig = { issuer: string; clientId: string };

// Kept in memory only, for this tab and this server: a reload asks the server
// again, so a fixed client id or a new identity provider is picked up.
let clientConfig: { server: string; config: ClientConfig } | undefined;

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
    clientConfig = undefined;
    resetDiscovery();
  }
  localStorage.setItem(STORED, next);
  return changed;
}

const NO_LOGIN =
  'Este servidor não tem o login da app configurado: falta definir OIDC_PUBLIC_CLIENT_ID no wealth-service.';

export async function loadClientConfig(
  server = serverUrl(),
): Promise<ClientConfig> {
  if (!server) throw new Error('Indica primeiro o endereço do servidor.');
  if (clientConfig?.server === server) return clientConfig.config;

  let response: Response;
  try {
    response = await fetch(`${server}/client-config`, {
      headers: { Accept: 'application/json' },
    });
  } catch {
    throw new Error(cannotReachServer(server));
  }
  // Older servers guard every path, so they ask for a token here instead of a 404.
  if (response.status === 401 || response.status === 404)
    throw new Error(NO_LOGIN);
  if (!response.ok)
    throw new Error(
      `O servidor respondeu ${response.status} ao pedir a configuração de login.`,
    );
  const body = (await response
    .json()
    .catch(() => null)) as Partial<ClientConfig> | null;
  if (
    typeof body?.issuer !== 'string' ||
    typeof body.clientId !== 'string' ||
    !body.clientId
  )
    throw new Error('O servidor devolveu uma configuração de login inválida.');
  const config = { issuer: checkIssuer(body.issuer), clientId: body.clientId };
  // An answer that arrives after the address changed belongs to no one.
  if (serverUrl() === server) clientConfig = { server, config };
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
