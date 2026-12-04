// In the browser every tab of the app loads its own copy of the database from
// IndexedDB and saves the whole file back, so two tabs writing would undo each
// other's changes. One tab at a time holds this Web Lock and writes; the
// others say the app is open in another tab. Closing the writing tab frees
// the lock for the next one, and `takeOver` asks it to let go, over a
// BroadcastChannel of the same name.
const NAME = 'wealth:device-db';
const TAKE_OVER = 'take-over';

// writer: this tab opens and writes the database.
// elsewhere: another tab does; this one shows "open in another tab".
export type WriterState = 'writer' | 'elsewhere';

export type WriterLock = {
  // Asks the writing tab to let go. This tab becomes the writer once it has.
  takeOver(): void;
  // Lets go of the lock, or stops waiting for it, for good.
  stop(): void;
};

export function claimWriter({
  onChange,
  letGo,
  locks = navigator.locks,
  channel = new BroadcastChannel(NAME),
}: {
  onChange: (state: WriterState) => void;
  // Runs on the writer before another tab takes over: resolve once this tab
  // has stopped writing and its last change is saved. A tab that wrote and
  // becomes the writer again must reload, since its copy is out of date.
  letGo: () => Promise<void>;
  locks?: Pick<LockManager, 'request'>;
  channel?: BroadcastChannel;
}): WriterLock {
  const stopped = new AbortController();
  let handOver: (() => void) | undefined;

  // Holds the lock until another tab asks for it or stop() is called.
  const hold = async () => {
    // stop() came before the lock: the abort below has already fired, and
    // waiting for it would keep the lock from every other tab for good.
    if (stopped.signal.aborted) return;
    onChange('writer');
    await new Promise<void>((resolve) => {
      handOver = resolve;
      stopped.signal.addEventListener('abort', () => resolve());
    });
    handOver = undefined;
    await letGo();
  };

  channel.onmessage = (event: MessageEvent) => {
    if (event.data === TAKE_OVER) handOver?.();
  };

  void (async () => {
    // Without waiting first, so a second tab learns at once that it is not
    // the writer.
    await locks.request(NAME, { ifAvailable: true }, (lock) =>
      lock ? hold() : undefined,
    );
    while (!stopped.signal.aborted) {
      onChange('elsewhere');
      try {
        await locks.request(NAME, { signal: stopped.signal }, hold);
      } catch (error) {
        if (stopped.signal.aborted) return; // stop() while waiting in line.
        throw error;
      }
    }
  })();

  return {
    takeOver: () => channel.postMessage(TAKE_OVER),
    stop: () => {
      stopped.abort();
      channel.close();
    },
  };
}
