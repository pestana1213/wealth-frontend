import { request } from '@/lib/api';
import { createHttpStore } from '@/lib/store/http';
import type { WealthStore } from '@/lib/store/types';

export type { WealthStore } from '@/lib/store/types';

let http: WealthStore | undefined;

// The store the app reads and writes through.
export const currentStore = (): WealthStore =>
  (http ??= createHttpStore(request));
