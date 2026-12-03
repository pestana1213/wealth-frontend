import { webcrypto } from 'node:crypto';
import { afterEach } from 'vitest';

if (!globalThis.crypto?.subtle)
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto });

// Every test starts in the default language. The node-environment tests
// (build scripts) have no page to translate.
if (typeof document !== 'undefined') {
  const { setLanguage } = await import('@/lib/i18n');
  afterEach(() => setLanguage('en'));
}
