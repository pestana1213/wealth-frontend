import type { Db } from '@/lib/local/db';
import type { WealthStore } from '@/lib/store/types';

// Stand-in for lib/local/explicit.ts until the local slice merges: same
// signature, args unchanged.
export type WriteCall = Exclude<
  keyof WealthStore,
  | 'register'
  | 'dashboard'
  | 'transactions'
  | 'valuations'
  | 'recurring'
  | 'dueOccurrences'
>;

export async function makeExplicit(
  _tx: Db,
  _call: WriteCall,
  args: unknown[],
  _today: string,
): Promise<unknown[]> {
  return args;
}
