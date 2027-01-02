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
 * it recorded. It keeps the photos' bytes and checks them as the server does.
 */

export type Sent = { method: string; path: string; body?: object };

const MAX_PHOTO = 1_048_576;

export async function fakeServer(today: () => string) {
  const db = openNodeDb();
  const store: LocalStore = await openLocalStore(db, today);
  // A copy's user makes the store keep versions, as the server does.
  await db.run(
    "INSERT INTO meta (key, value) VALUES ('copy_user_id', 'server-user')",
  );
  const sent: Sent[] = [];
  // The photos' bytes, by id.
  const photos = new Map<string, string>();
  const state = { answering: true, failAfter: Infinity };

  // POST /goals/{goalId}/photos. The bytes sent again with their id answer as
  // the first time; the rows and their limit are the store's.
  async function addPhoto(goalId: string, input: { id: string; data: string }) {
    const { id, data } = input;
    const bytes = Buffer.from(data ?? '', 'base64');
    if (bytes.length > MAX_PHOTO || bytes.toString('hex', 0, 3) !== 'ffd8ff')
      throw new ApiError(400, { detail: 'Photo must be a JPEG of up to 1 MB' });
    if (photos.has(id) && photos.get(id) !== data)
      throw new ApiError(409, { detail: 'Photo id is already used' });
    await store.createGoalPhoto(goalId, { id });
    photos.set(id, data);
  }

  async function route(method: string, path: string, body: never) {
    const url = new URL(path, 'http://fake');
    const parts = url.pathname.split('/').filter(Boolean);
    const [head, id, tail, part] = (
      parts[0] === 'v1' ? parts.slice(1) : parts
    ).map(decodeURIComponent);
    const at = `${method} ${head}${id === undefined ? '' : '/:id'}${tail ? `/${tail}` : ''}${part ? '/:part' : ''}`;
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
      case 'PATCH accounts/:id/valuations/:part':
        return store.updateValuation(id, part, body);
      case 'POST assets':
        return store.createAsset(body);
      case 'PATCH assets/:id':
        return store.updateAsset(id, body);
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
      case 'POST goals/:id/completion':
        return store.completeGoal(id, body);
      case 'DELETE goals/:id/completion':
        return store.reopenGoal(id, {
          on: url.searchParams.get('on') ?? undefined,
        });
      case 'POST goals/:id/photos':
        return addPhoto(id, body);
      case 'DELETE goals/:id/photos/:part':
        return store.deleteGoalPhoto(id, part);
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

  return { db, store, send, sent, writes, photos, state };
}
