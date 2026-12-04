// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  claimWriter,
  type WriterLock,
  type WriterState,
} from '@/lib/local/writer-lock';

// The browser's LockManager for one lock name: one holder at a time, the
// rest granted in the order they asked. Node has no navigator.locks.
function lockManager() {
  let held = false;
  const waiting: (() => void)[] = [];
  // Straight to the next in line, so nobody can slip in between.
  const release = () => {
    const next = waiting.shift();
    held = next !== undefined;
    next?.();
  };
  async function request(
    _name: string,
    options: { ifAvailable?: boolean; signal?: AbortSignal },
    callback: (lock: object | null) => unknown,
  ) {
    if (held && options.ifAvailable) return callback(null);
    if (held)
      await new Promise<void>((granted, refused) => {
        const turn = () => granted();
        waiting.push(turn);
        // Aborting matters only while in line, as in the browser.
        options.signal?.addEventListener('abort', () => {
          if (!waiting.includes(turn)) return;
          waiting.splice(waiting.indexOf(turn), 1);
          refused(new DOMException('aborted', 'AbortError'));
        });
      });
    else held = true;
    try {
      return await callback({});
    } finally {
      release();
    }
  }
  return { request } as unknown as LockManager;
}

const tabs: WriterLock[] = [];
afterEach(() => tabs.splice(0).forEach((tab) => tab.stop()));

// A tab of the app: its states in order, and how often it let go.
function openTab(locks: LockManager) {
  const states: WriterState[] = [];
  const letGo = vi.fn(async () => {});
  const lock = claimWriter({
    onChange: (state) => states.push(state),
    letGo,
    locks,
    channel: new BroadcastChannel('wealth:device-db'),
  });
  tabs.push(lock);
  return { states, letGo, lock };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('claimWriter', () => {
  it('makes the first tab the writer and the next one wait', async () => {
    const locks = lockManager();
    const first = openTab(locks);
    await settle();
    const second = openTab(locks);
    await settle();
    expect(first.states).toEqual(['writer']);
    expect(second.states).toEqual(['elsewhere']);
  });

  it('makes a waiting tab the writer when the writer closes', async () => {
    const locks = lockManager();
    const first = openTab(locks);
    await settle();
    const second = openTab(locks);
    await settle();
    first.lock.stop();
    await settle();
    expect(second.states).toEqual(['elsewhere', 'writer']);
  });

  it('hands over to a tab that takes over, after the writer lets go', async () => {
    const locks = lockManager();
    const first = openTab(locks);
    await settle();
    const second = openTab(locks);
    await settle();
    second.lock.takeOver();
    await settle();
    expect(first.letGo).toHaveBeenCalledOnce();
    expect(first.states).toEqual(['writer', 'elsewhere']);
    expect(second.states).toEqual(['elsewhere', 'writer']);
    expect(second.letGo).not.toHaveBeenCalled();
  });

  it('gives the lock back to a tab that handed it over, once free', async () => {
    const locks = lockManager();
    const first = openTab(locks);
    await settle();
    const second = openTab(locks);
    await settle();
    second.lock.takeOver();
    await settle();
    second.lock.stop();
    await settle();
    expect(first.states).toEqual(['writer', 'elsewhere', 'writer']);
  });

  // React's StrictMode claims, stops and claims again before the browser,
  // a task later, grants the first request.
  it('lets go of a lock granted after stop, for the next tab', async () => {
    const now = lockManager();
    const locks = {
      request: async (...args: Parameters<LockManager['request']>) => {
        await settle();
        return now.request(...args);
      },
    } as LockManager;
    const first = openTab(locks);
    first.lock.stop();
    const second = openTab(locks);
    await settle();
    await settle();
    expect(first.states).toEqual([]);
    expect(first.letGo).not.toHaveBeenCalled();
    expect(second.states).toEqual(['writer']);
  });
});
