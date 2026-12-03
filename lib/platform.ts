import { Capacitor } from '@capacitor/core';

const STORED_API = 'wealth:apiUrl';
// Set at build time (VITE_DEFAULT_SERVER_URL). It must be HTTPS: requests
// carry a bearer token and the manifest refuses cleartext traffic.
const DEFAULT_API = import.meta.env.VITE_DEFAULT_SERVER_URL || '';

export const isNative = () => Capacitor.isNativePlatform();

// Push needs google-services.json in android/app; without it the native
// register call crashes, so it stays off until the build opts in.
export const pushAvailable = () =>
  isNative() && import.meta.env.VITE_PUSH_ENABLED === '1';

export function apiUrl() {
  try {
    return localStorage.getItem(STORED_API) || DEFAULT_API;
  } catch {
    return DEFAULT_API;
  }
}

export function setApiUrl(url: string) {
  const clean = url.trim().replace(/\/+$/, '');
  try {
    if (clean && clean !== DEFAULT_API) localStorage.setItem(STORED_API, clean);
    else localStorage.removeItem(STORED_API);
  } catch {
    /* Falls back to the build default. */
  }
}
