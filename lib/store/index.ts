import { request } from '@/lib/api';
import { today } from '@/lib/format';
import type { LocalStore } from '@/lib/local/store';
import { storedMode } from '@/lib/mode';
import { createHttpStore } from '@/lib/store/http';
import type { WealthStore } from '@/lib/store/types';

export type { WealthStore } from '@/lib/store/types';

let http: WealthStore | undefined;
let opening: Promise<LocalStore> | undefined;
let local: LocalStore | undefined;

// The store on this device's database. Loaded on demand, so the server mode
// never downloads SQLite. In the browser only the tab that holds the writer
// lock (lib/local/writer-lock.ts) may open it. Later calls get the same
// store; a failed open is tried again.
export function openLocal(): Promise<LocalStore> {
  opening ??= (async () => {
    const [{ openDeviceDb }, { openLocalStore }] = await Promise.all([
      import('@/lib/local/capacitor-db'),
      import('@/lib/local/store'),
    ]);
    local = await openLocalStore(await openDeviceDb(), today);
    return local;
  })().catch((error: unknown) => {
    opening = undefined;
    throw error;
  });
  return opening;
}

// The store the app reads and writes through, by the mode in use: this
// device's once openLocal has resolved, wealth-service's otherwise.
export function currentStore(): WealthStore {
  if (storedMode()?.kind === 'local') {
    if (!local) throw new Error('The data on this device is not open yet.');
    return local;
  }
  return (http ??= createHttpStore(request));
}
