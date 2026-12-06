import type { request } from '@/lib/api';
import type { Db } from '@/lib/local/db';
import {
  clearCopy,
  copyState,
  importSnapshot,
  type CopyState,
  type Snapshot,
} from '@/lib/local/snapshot';
import { openLocalStore } from '@/lib/local/store';
import { createHttpStore } from '@/lib/store/http';
import type { WealthStore } from '@/lib/store/types';

// Server mode: changes go to wealth-service; every read comes from the copy
// of its data in `db`, so the screens show the same thing whether or not the
// server answers.
export type ServerStore = WealthStore & {
  // Replaces the copy with the server's data, pulled for `userId`. Rejects
  // as the request does (Unreachable when there is no answer), leaving the
  // copy as it was.
  pull(userId: string): Promise<void>;
  copy(): Promise<CopyState>;
  // Empties the copy, as when its user signs out.
  clear(): Promise<void>;
};

// `send` is lib/api's `request`. Every request names this database's device
// id in X-Device-Id, so the server can tell which device recorded what.
export async function openServerStore(
  db: Db,
  send: typeof request,
  today: () => string,
): Promise<ServerStore> {
  const copy = await openLocalStore(db, today);
  const { id: device } = await copy.register();
  const sendAs: typeof request = (path, body, method) =>
    send(path, body, method, { 'X-Device-Id': device });
  const server = createHttpStore(sendAs);
  // One pull at a time, each started after the last ended, so an answer
  // from before a change never lands after one from after it.
  let pulling: Promise<unknown> = Promise.resolve();

  return {
    ...server,
    // The copy's dashboard, under the id the server knows its user by.
    dashboard: async () => {
      const [dashboard, state] = await Promise.all([
        copy.dashboard(),
        copyState(db),
      ]);
      return { ...dashboard, userId: state?.userId ?? '' };
    },
    transactions: (page) => copy.transactions(page),
    valuations: (accountId, from) => copy.valuations(accountId, from),
    recurring: () => copy.recurring(),
    dueOccurrences: () => copy.dueOccurrences(),
    pull: (userId) => {
      const pulled = pulling.then(async () =>
        importSnapshot(
          db,
          await sendAs<Snapshot>('/v1/snapshot'),
          userId,
          new Date().toISOString(),
        ),
      );
      pulling = pulled.catch(() => undefined);
      return pulled;
    },
    copy: () => copyState(db),
    clear: () => clearCopy(db),
  };
}
