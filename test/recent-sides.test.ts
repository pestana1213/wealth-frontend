import { afterEach, describe, expect, it } from 'vitest';
import { recentSides, remember, rememberSides } from '@/lib/recent';
import { OUTSIDE } from '@/lib/movement';

afterEach(() => localStorage.clear());

describe('remember', () => {
  it('putsTheLastUsedFirstOnceAndKeepsThree', () => {
    expect(remember(['a', 'b', 'c'], 'c')).toEqual(['c', 'a', 'b']);
    expect(remember(['a', 'b', 'c'], 'd')).toEqual(['d', 'a', 'b']);
    expect(remember([], 'a')).toEqual(['a']);
  });
  it('leavesOutsideOutItIsAlwaysListedFirst', () => {
    expect(remember(['a'], OUTSIDE)).toEqual(['a']);
  });
});

describe('recentSides', () => {
  it('readsBackWhatWasSavedPerRole', () => {
    rememberSides('account:a1', OUTSIDE);
    rememberSides('bucket:b1', OUTSIDE);
    expect(recentSides('from', new Set(['account:a1', 'bucket:b1']))).toEqual([
      'bucket:b1',
      'account:a1',
    ]);
    expect(recentSides('to', new Set(['account:a1']))).toEqual([]);
  });
  it('dropsSidesThatAreGone', () => {
    rememberSides('bucket:gone', 'account:a1');
    expect(recentSides('from', new Set(['account:a1']))).toEqual([]);
    expect(recentSides('to', new Set(['account:a1']))).toEqual(['account:a1']);
  });
  it('survivesABrokenStoredValue', () => {
    localStorage.setItem('wealth:recent-sides', '{nope');
    expect(recentSides('from', new Set(['a']))).toEqual([]);
  });
});
