import { useEffect } from 'react';
import { isNative } from '@/lib/platform';

// Installs the service worker that caches the app shell (see
// sw/sw.template.js). Only in a production web build: Android loads the app
// from the APK, and the dev server's files are not the shell the worker
// lists.
export function ServiceWorker() {
  useEffect(() => {
    if (!import.meta.env.PROD || isNative()) return;
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* Without the worker the app still works, only not offline. */
    });
  }, []);
  return null;
}
