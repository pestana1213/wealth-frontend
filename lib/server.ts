import { forgetPending, forgetSession, resetDiscovery } from '@/lib/native-auth';

const STORED = 'wealth:server';
const LEGACY = 'wealth:apiUrl';
const CLIENT_CONFIG = 'wealth:client-config';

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
  if (url.protocol === 'http:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1')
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
// and the client the server published all belong to the old one.
export async function setServerUrl(url: string): Promise<void> {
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
}
