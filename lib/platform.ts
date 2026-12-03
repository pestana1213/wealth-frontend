import { Capacitor } from '@capacitor/core';

export const isNative = () => Capacitor.isNativePlatform();

// Push needs google-services.json in android/app; without it the native
// register call crashes, so it stays off until the build opts in.
export const pushAvailable = () =>
  isNative() && import.meta.env.VITE_PUSH_ENABLED === '1';
