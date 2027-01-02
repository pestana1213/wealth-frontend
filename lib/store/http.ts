import { ApiError, type request } from '@/lib/api';
import { t } from '@/lib/i18n';
import { memoryPhotoFiles, type PhotoFiles } from '@/lib/local/photo-files';
import type { WealthStore } from '@/lib/store/types';
import {
  normalizeDashboard,
  type Asset,
  type CompletedGoal,
  type Dashboard,
  type DueOccurrence,
  type Recurring,
  type TransactionPage,
  type Valuation,
} from '@/lib/types';

const at = (path: string, id: string) => `${path}/${encodeURIComponent(id)}`;
// A body only when it says something: an empty one means today's defaults.
const said = (body: object = {}) =>
  Object.values(body).some((value) => value !== undefined) ? body : undefined;

// The store over wealth-service's REST API. `send` is lib/api's `request`.
// `photos` holds the bytes of the photos to be sent, which the calls only name.
export function createHttpStore(
  send: typeof request,
  photos: Pick<PhotoFiles, 'get'> = memoryPhotoFiles(),
): WealthStore {
  const get = <T>(path: string) => send<T>(path, undefined, 'GET');
  const post = <T = void>(path: string, body?: object) =>
    send<T>(path, body, 'POST');
  const patch = (path: string, body: object) => send<void>(path, body, 'PATCH');
  const del = (path: string) => send<void>(path, undefined, 'DELETE');
  return {
    register: () => post<{ id: string }>('/users/me'),
    dashboard: async () =>
      normalizeDashboard(await get<Dashboard>('/dashboard')),
    transactions: (page) => get<TransactionPage>(`/transactions?page=${page}`),
    createTransaction: (input) => post('/transactions', input),
    updateTransaction: (id, body) => patch(at('/transactions', id), body),
    reverseTransaction: (id, body) =>
      post(`${at('/transactions', id)}/reversal`, said(body)),
    createAccount: (input) => post('/accounts', input),
    updateAccount: (id, body) => patch(at('/accounts', id), body),
    valuations: (accountId, from) =>
      get<Valuation[]>(
        `${at('/accounts', accountId)}/valuations${from ? `?from=${encodeURIComponent(from)}` : ''}`,
      ),
    createValuation: (accountId, input) =>
      post<Valuation>(`${at('/accounts', accountId)}/valuations`, input),
    updateValuation: (accountId, id, body) =>
      patch(at(`${at('/accounts', accountId)}/valuations`, id), body),
    assets: () => get<Asset[]>('/assets'),
    createAsset: (input) => post('/assets', input),
    updateAsset: (id, body) => patch(at('/assets', id), body),
    createBucket: (input) => post<{ id: string }>('/buckets', input),
    updateBucket: (id, body) => patch(at('/buckets', id), body),
    archiveBucket: (id) => del(at('/buckets', id)),
    createGoal: (input) => post('/goals', input),
    updateGoal: (id, body) => patch(at('/goals', id), body),
    deleteGoal: (id) => del(at('/goals', id)),
    completedGoals: () => get<CompletedGoal[]>('/goals/completed'),
    completeGoal: (goalId, body) =>
      post(`${at('/goals', goalId)}/completion`, body),
    reopenGoal: (goalId, body) =>
      del(
        `${at('/goals', goalId)}/completion${body?.on ? `?on=${encodeURIComponent(body.on)}` : ''}`,
      ),
    // Without its bytes the photo can never be sent: refused here, as the
    // server refuses a record that is gone, so it does not hold up the rest.
    createGoalPhoto: async (goalId, { id }) => {
      const data = id === undefined ? null : await photos.get(id);
      if (data === null)
        throw new ApiError(404, { detail: t().errors.photoGone });
      await post(`${at('/goals', goalId)}/photos`, { id, data });
    },
    deleteGoalPhoto: (goalId, photoId) =>
      del(at(`${at('/goals', goalId)}/photos`, photoId)),
    recurring: () => get<Recurring[]>('/v1/recurring'),
    dueOccurrences: () => get<DueOccurrence[]>('/v1/recurring/due'),
    createRecurring: (body) => post('/v1/recurring', body),
    updateRecurring: (id, body) => patch(at('/v1/recurring', id), body),
    deleteRecurring: (id) => del(at('/v1/recurring', id)),
    confirmOccurrence: (id, { id: _, ...body } = {}) =>
      post(`${at('/v1/recurring', id)}/confirm`, said(body)),
    skipOccurrence: (id, body) =>
      post(`${at('/v1/recurring', id)}/skip`, said(body)),
  };
}
