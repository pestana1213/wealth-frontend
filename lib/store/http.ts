import type { request } from '@/lib/api';
import type { WealthStore } from '@/lib/store/types';
import {
  normalizeDashboard,
  type Dashboard,
  type DueOccurrence,
  type Recurring,
  type TransactionPage,
  type Valuation,
} from '@/lib/types';

const at = (path: string, id: string) => `${path}/${encodeURIComponent(id)}`;

// The store over wealth-service's REST API. `send` is lib/api's `request`.
export function createHttpStore(send: typeof request): WealthStore {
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
    reverseTransaction: (id) => post(`${at('/transactions', id)}/reversal`),
    createAccount: (input) => post('/accounts', input),
    updateAccount: (id, body) => patch(at('/accounts', id), body),
    valuations: (accountId, from) =>
      get<Valuation[]>(
        `${at('/accounts', accountId)}/valuations${from ? `?from=${encodeURIComponent(from)}` : ''}`,
      ),
    createValuation: (accountId, input) =>
      post<Valuation>(`${at('/accounts', accountId)}/valuations`, input),
    createBucket: (input) => post<{ id: string }>('/buckets', input),
    updateBucket: (id, body) => patch(at('/buckets', id), body),
    archiveBucket: (id) => del(at('/buckets', id)),
    createGoal: (input) => post('/goals', input),
    updateGoal: (id, body) => patch(at('/goals', id), body),
    deleteGoal: (id) => del(at('/goals', id)),
    recurring: () => get<Recurring[]>('/v1/recurring'),
    dueOccurrences: () => get<DueOccurrence[]>('/v1/recurring/due'),
    createRecurring: (body) => post('/v1/recurring', body),
    updateRecurring: (id, body) => patch(at('/v1/recurring', id), body),
    deleteRecurring: (id) => del(at('/v1/recurring', id)),
    confirmOccurrence: (id, body = {}) =>
      post(
        `${at('/v1/recurring', id)}/confirm`,
        Object.keys(body).length ? body : undefined,
      ),
    skipOccurrence: (id) => post(`${at('/v1/recurring', id)}/skip`),
  };
}
