import { ApiError, Unreachable, type request } from '@/lib/api';
import { openNodeDb } from '@/lib/local/node-db';
import { openLocalStore, type LocalStore } from '@/lib/local/store';
import { t } from '@/lib/i18n';
import { snapshotOf } from '../local/snapshot-of';

/*
 * wealth-service in-process for the move's tests: each request goes to a
 * LocalStore over its own database, whose rules the parity scenarios hold to
 * the server's. Like the server, it keeps versions, gives confirms and
 * reversals ids of its own, and forgets a deleted recurring in the movements
 * it recorded.
 */

export type Sent = { method: string; path: string; body?: object };

export async function fakeServer(today: () => string) {
  const db = openNodeDb();
  const store: LocalStore = await openLocalStore(db, today);
  // A copy's user makes the store keep versions, as the server does.
  await db.run(
    "INSERT INTO meta (key, value) VALUES ('copy_user_id', 'server-user')",
  );
  const sent: Sent[] = [];
  const state = { answering: true, failAfter: Infinity };

  async function route(method: string, path: string, body: never) {
    const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
    const [head, id, tail] =
      parts[0] === 'v1' ? [parts[1], parts[2], parts[3]] : parts;
    const at = `${method} ${head}${id === undefined ? '' : '/:id'}${tail ? `/${tail}` : ''}`;
    switch (at) {
      case 'GET snapshot': {
        const snapshot = await snapshotOf(db);
        const kept = new Set(snapshot.recurring.map((item) => item.id));
        for (const item of snapshot.transactions)
          if (item.recurringId && !kept.has(item.recurringId))
            item.recurringId = null;
        return snapshot;
      }
      case 'POST users/me':
        return { id: 'server-user' };
      case 'POST accounts':
        return store.createAccount(body);
      case 'PATCH accounts/:id':
        return store.updateAccount(id, body);
      case 'POST accounts/:id/valuations':
        return store.createValuation(id, body);
      case 'POST buckets':
        return store.createBucket(body);
      case 'PATCH buckets/:id':
        return store.updateBucket(id, body);
      case 'DELETE buckets/:id':
        return store.archiveBucket(id);
      case 'POST goals':
        return store.createGoal(body);
      case 'PATCH goals/:id':
        return store.updateGoal(id, body);
      case 'DELETE goals/:id':
        return store.deleteGoal(id);
      case 'POST transactions':
        return store.createTransaction(body);
      case 'POST transactions/:id/reversal':
        try {
          return await store.reverseTransaction(id, body);
        } catch (error) {
          // The server's own words, which the outbox knows.
          if (
            error instanceof ApiError &&
            error.problem.detail === t().errors.refused.alreadyReversed
          )
            throw new ApiError(409, {
              detail: 'Transaction was already reversed',
            });
          throw error;
        }
      case 'POST recurring':
        return store.createRecurring(body);
      case 'PATCH recurring/:id':
        return store.updateRecurring(id, body);
      case 'DELETE recurring/:id':
        return store.deleteRecurring(id);
      case 'POST recurring/:id/confirm':
        return store.confirmOccurrence(id, body);
      case 'POST recurring/:id/skip':
        return store.skipOccurrence(id, body);
    }
    throw new Error(`The fake server has no ${at}`);
  }

  const send = (async (path: string, body?: object, method?: string) => {
    const verb = method ?? (body ? 'POST' : 'GET');
    if (!state.answering || writes().length >= state.failAfter)
      throw new Unreachable('The fake server does not answer');
    sent.push({ method: verb, path, body });
    return route(verb, path, body as never);
  }) as typeof request;

  // The writes it took, leaving out reads and registering.
  const writes = () =>
    sent.filter((item) => item.method !== 'GET' && item.path !== '/users/me');

  return { db, store, send, sent, writes, state };
}
