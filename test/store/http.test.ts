import { describe, expect, it, vi } from 'vitest';
import { memoryPhotoFiles } from '@/lib/local/photo-files';
import { createHttpStore } from '@/lib/store/http';

function setup(answer?: unknown) {
  const send = vi.fn(async () => answer);
  return { send, store: createHttpStore(send as never) };
}
const movement = { transactionAmount: '5.00' } as never;

describe('HttpStore', () => {
  it('register', async () => {
    const { send, store } = setup({ id: 'u' });
    expect(await store.register()).toEqual({ id: 'u' });
    expect(send).toHaveBeenCalledWith('/users/me', undefined, 'POST');
  });
  it('transactions', async () => {
    const { send, store } = setup();
    await store.transactions(2);
    expect(send).toHaveBeenCalledWith('/transactions?page=2', undefined, 'GET');
  });
  it('createTransaction', async () => {
    const { send, store } = setup();
    await store.createTransaction(movement);
    expect(send).toHaveBeenCalledWith('/transactions', movement, 'POST');
  });
  it('updateTransaction', async () => {
    const { send, store } = setup();
    await store.updateTransaction('a/b', { category: 'FUEL' });
    expect(send).toHaveBeenCalledWith(
      '/transactions/a%2Fb',
      { category: 'FUEL' },
      'PATCH',
    );
  });
  it('reverseTransaction', async () => {
    const { send, store } = setup();
    await store.reverseTransaction('a/b');
    expect(send).toHaveBeenCalledWith(
      '/transactions/a%2Fb/reversal',
      undefined,
      'POST',
    );
  });
  it('createAccount', async () => {
    const { send, store } = setup();
    const input = { name: 'N', type: 'CHECKING', currentAmount: '1' } as never;
    await store.createAccount(input);
    expect(send).toHaveBeenCalledWith('/accounts', input, 'POST');
  });
  it('updateAccount', async () => {
    const { send, store } = setup();
    await store.updateAccount('a', { name: 'x' } as never);
    expect(send).toHaveBeenCalledWith('/accounts/a', { name: 'x' }, 'PATCH');
  });
  it('valuations with and without from', async () => {
    const { send, store } = setup([]);
    await store.valuations('acc', '2026-01-01');
    expect(send).toHaveBeenLastCalledWith(
      '/accounts/acc/valuations?from=2026-01-01',
      undefined,
      'GET',
    );
    await store.valuations('acc');
    expect(send).toHaveBeenLastCalledWith(
      '/accounts/acc/valuations',
      undefined,
      'GET',
    );
  });
  it('createValuation', async () => {
    const { send, store } = setup({});
    await store.createValuation('acc', { value: '1', valuedAt: '2026-01-01' });
    expect(send).toHaveBeenCalledWith(
      '/accounts/acc/valuations',
      { value: '1', valuedAt: '2026-01-01' },
      'POST',
    );
  });
  it('updateValuation', async () => {
    const { send, store } = setup({});
    const body = { value: '2', lines: [], version: 1 };
    await store.updateValuation('acc', 'v/1', body);
    expect(send).toHaveBeenCalledWith(
      '/accounts/acc/valuations/v%2F1',
      body,
      'PATCH',
    );
  });
  it('assets', async () => {
    const { send, store } = setup([]);
    await store.assets();
    expect(send).toHaveBeenLastCalledWith('/assets', undefined, 'GET');
    const input = { id: 'a', name: 'World', assetClass: 'FUND' as const };
    await store.createAsset(input);
    expect(send).toHaveBeenLastCalledWith('/assets', input, 'POST');
    await store.updateAsset('a', { name: 'W' });
    expect(send).toHaveBeenLastCalledWith('/assets/a', { name: 'W' }, 'PATCH');
  });
  it('buckets', async () => {
    const { send, store } = setup({ id: 'b' });
    const input = { accountId: 'a', name: 'n', currentAmount: '0' };
    await store.createBucket(input);
    expect(send).toHaveBeenLastCalledWith('/buckets', input, 'POST');
    await store.updateBucket('b', { name: 'x' } as never);
    expect(send).toHaveBeenLastCalledWith('/buckets/b', { name: 'x' }, 'PATCH');
    await store.archiveBucket('b');
    expect(send).toHaveBeenLastCalledWith('/buckets/b', undefined, 'DELETE');
  });
  it('goals', async () => {
    const { send, store } = setup();
    const input = { bucketId: 'b', goalAmount: '9', goalObjective: null };
    await store.createGoal(input);
    expect(send).toHaveBeenLastCalledWith('/goals', input, 'POST');
    await store.updateGoal('g', { goalAmount: '1' } as never);
    expect(send).toHaveBeenLastCalledWith(
      '/goals/g',
      { goalAmount: '1' },
      'PATCH',
    );
    await store.deleteGoal('g');
    expect(send).toHaveBeenLastCalledWith('/goals/g', undefined, 'DELETE');
  });
  it('spent goals', async () => {
    const { send, store } = setup([]);
    expect(await store.completedGoals()).toEqual([]);
    expect(send).toHaveBeenLastCalledWith('/goals/completed', undefined, 'GET');
    const body = {
      completedOn: '2026-12-05',
      expense: { id: 'e', amount: '5.00', category: 'OTHER' as const },
    };
    await store.completeGoal('g/1', body);
    expect(send).toHaveBeenLastCalledWith(
      '/goals/g%2F1/completion',
      body,
      'POST',
    );
    await store.reopenGoal('g/1');
    expect(send).toHaveBeenLastCalledWith(
      '/goals/g%2F1/completion',
      undefined,
      'DELETE',
    );
    await store.reopenGoal('g', { on: '2026-12-05&x' });
    expect(send).toHaveBeenLastCalledWith(
      '/goals/g/completion?on=2026-12-05%26x',
      undefined,
      'DELETE',
    );
  });
  it('photos, with the bytes read as they are sent', async () => {
    const send = vi.fn(async () => undefined);
    const files = memoryPhotoFiles();
    const store = createHttpStore(send as never, files);
    await expect(store.createGoalPhoto('g', { id: 'p' })).rejects.toMatchObject(
      { status: 404 },
    );
    expect(send).not.toHaveBeenCalled();
    await files.put('p', '/9j/');
    await store.createGoalPhoto('g/1', { id: 'p' });
    expect(send).toHaveBeenLastCalledWith(
      '/goals/g%2F1/photos',
      { id: 'p', data: '/9j/' },
      'POST',
    );
    await store.deleteGoalPhoto('g/1', 'p/2');
    expect(send).toHaveBeenLastCalledWith(
      '/goals/g%2F1/photos/p%2F2',
      undefined,
      'DELETE',
    );
  });
  it('recurring', async () => {
    const { send, store } = setup([]);
    await store.recurring();
    expect(send).toHaveBeenLastCalledWith('/v1/recurring', undefined, 'GET');
    await store.dueOccurrences();
    expect(send).toHaveBeenLastCalledWith(
      '/v1/recurring/due',
      undefined,
      'GET',
    );
    await store.createRecurring({ a: 1 } as never);
    expect(send).toHaveBeenLastCalledWith('/v1/recurring', { a: 1 }, 'POST');
    await store.updateRecurring('r', { a: 2 } as never);
    expect(send).toHaveBeenLastCalledWith('/v1/recurring/r', { a: 2 }, 'PATCH');
    await store.deleteRecurring('r');
    expect(send).toHaveBeenLastCalledWith(
      '/v1/recurring/r',
      undefined,
      'DELETE',
    );
  });
  it('occurrences', async () => {
    const { send, store } = setup();
    await store.confirmOccurrence('r', {});
    expect(send).toHaveBeenLastCalledWith(
      '/v1/recurring/r/confirm',
      undefined,
      'POST',
    );
    await store.confirmOccurrence('r');
    expect(send).toHaveBeenLastCalledWith(
      '/v1/recurring/r/confirm',
      undefined,
      'POST',
    );
    await store.confirmOccurrence('r', { occurredAt: '2026-12-01' });
    expect(send).toHaveBeenLastCalledWith(
      '/v1/recurring/r/confirm',
      { occurredAt: '2026-12-01' },
      'POST',
    );
    // The id is this device's own.
    await store.confirmOccurrence('r', { id: 'm', occurrenceOn: '2026-12-01' });
    expect(send).toHaveBeenLastCalledWith(
      '/v1/recurring/r/confirm',
      { occurrenceOn: '2026-12-01' },
      'POST',
    );
    await store.skipOccurrence('r');
    expect(send).toHaveBeenLastCalledWith(
      '/v1/recurring/r/skip',
      undefined,
      'POST',
    );
  });
  it('sends the explicit fields of F2', async () => {
    const { send, store } = setup();
    await store.reverseTransaction('t', { occurredAt: '2026-12-01' });
    expect(send).toHaveBeenLastCalledWith(
      '/transactions/t/reversal',
      { occurredAt: '2026-12-01' },
      'POST',
    );
    await store.reverseTransaction('t', {});
    expect(send).toHaveBeenLastCalledWith(
      '/transactions/t/reversal',
      undefined,
      'POST',
    );
    await store.skipOccurrence('r', { occurrenceOn: '2026-11-01' });
    expect(send).toHaveBeenLastCalledWith(
      '/v1/recurring/r/skip',
      { occurrenceOn: '2026-11-01' },
      'POST',
    );
    await store.confirmOccurrence('r', { occurrenceOn: '2026-11-01' });
    expect(send).toHaveBeenLastCalledWith(
      '/v1/recurring/r/confirm',
      { occurrenceOn: '2026-11-01' },
      'POST',
    );
    await store.createAccount({
      id: 'a',
      name: 'N',
      type: 'SAVINGS',
      currentAmount: '1',
    });
    expect(send).toHaveBeenLastCalledWith(
      '/accounts',
      { id: 'a', name: 'N', type: 'SAVINGS', currentAmount: '1' },
      'POST',
    );
    await store.updateRecurring('r', {
      name: 'x',
      asOf: '2026-12-01',
      version: 3,
    });
    expect(send).toHaveBeenLastCalledWith(
      '/v1/recurring/r',
      { name: 'x', asOf: '2026-12-01', version: 3 },
      'PATCH',
    );
    await store.updateBucket('b', { name: 'x', version: 2 });
    expect(send).toHaveBeenLastCalledWith(
      '/buckets/b',
      { name: 'x', version: 2 },
      'PATCH',
    );
  });
  it('dashboard is normalized', async () => {
    const { send, store } = setup({
      accounts: [
        {
          id: 'a',
          currentAmount: 10,
          buckets: [{ id: 'b', currentAmount: 4 }],
        },
      ],
    });
    const dashboard = await store.dashboard();
    expect(send).toHaveBeenCalledWith('/dashboard', undefined, 'GET');
    expect(dashboard.accounts[0].availableAmount).toBe(6);
    expect(dashboard.accounts[0].buckets[0].goals).toEqual([]);
  });
});
