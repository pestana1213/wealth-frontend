'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { App as NativeApp } from '@capacitor/app';
import * as auth from '@/lib/auth';
import { today } from '@/lib/format';
import {
  finishMove,
  MoveRefused,
  prepareMove,
  runMove,
  type Prepared,
  type Progress,
  type Refusal,
} from '@/lib/move';
import { isNative } from '@/lib/platform';
import { setServerUrl } from '@/lib/server';
import {
  openLocalDb,
  openLocalFiles,
  openServer,
  openServerFiles,
  type ServerStore,
} from '@/lib/store';

/*
 * The screen's side of moving "On this device" data to a server
 * (lib/move.ts). The app stays in local mode throughout: it signs in to the
 * server, which on the web leaves the page and comes back, so the wish to
 * move is kept until the move is done or the person drops it.
 */

const WANTED = 'wealth:move';

export const moveWanted = () => {
  try {
    return localStorage.getItem(WANTED) === '1';
  } catch {
    return false;
  }
};
export const wantMove = () => localStorage.setItem(WANTED, '1');
export const dropMove = () => localStorage.removeItem(WANTED);

export type MoveState =
  | { step: 'signIn' }
  | { step: 'checking' }
  | { step: 'preview'; prepared: Prepared }
  | { step: 'moving'; progress: Progress }
  | { step: 'done' }
  // Sent, but the server's data does not read as the device's.
  | { step: 'differs'; details: string[] }
  | { step: 'refused'; reason: Refusal; message: string; details: string[] }
  | { step: 'failed'; message: string };

// Where a move that threw stops: at the login when the session is gone.
function stopped(error: unknown): MoveState {
  if (error instanceof auth.SignedOut) return { step: 'signIn' };
  if (error instanceof MoveRefused)
    return {
      step: 'refused',
      reason: error.reason,
      message: error.message,
      details: error.details,
    };
  return { step: 'failed', message: (error as Error).message };
}

// Photo bytes are copied from this device's files to the server copy's.
const openFiles = async () => ({
  device: await openLocalFiles(),
  server: await openServerFiles(),
});

export function useMove() {
  const [state, setState] = useState<MoveState>({ step: 'checking' });
  const server = useRef<ServerStore | undefined>(undefined);

  // Signed in: the server is asked what it holds, and the move is planned
  // and rehearsed. A move that stopped before goes on from where it was.
  const check = useCallback(async () => {
    setState({ step: 'checking' });
    try {
      if (!(await auth.readSession())) {
        setState({ step: 'signIn' });
        return;
      }
      const store = await openServer();
      const { id } = await store.register();
      await auth.rememberUser(id);
      server.current = store;
      const prepared = await prepareMove(
        await openLocalDb(),
        store,
        id,
        today(),
        await openFiles(),
      );
      setState({ step: 'preview', prepared });
    } catch (error) {
      setState(stopped(error));
    }
  }, []);

  useEffect(() => {
    let current = true;
    void (async () => {
      // Android: the login came back while the app was not running.
      if (isNative()) {
        const launch = await NativeApp.getLaunchUrl();
        if (launch?.url && auth.isCallback(launch.url))
          await auth.finishLogin(launch.url).catch(() => null);
      }
      if (current) await check();
    })();
    const opened = isNative()
      ? NativeApp.addListener('appUrlOpen', ({ url }) => {
          if (!auth.isCallback(url)) return;
          void auth
            .finishLogin(url)
            .then(check)
            .catch((error: unknown) => setState(stopped(error)));
        })
      : undefined;
    return () => {
      current = false;
      void opened?.then((handle) => handle.remove());
    };
  }, [check]);

  return {
    state,
    check,
    // The identity provider's login for the server at `url`: the whole page
    // on the web, a browser sheet on Android.
    async signIn(url: string) {
      try {
        await setServerUrl(url);
        await auth.startLogin();
      } catch (error) {
        setState({ step: 'failed', message: (error as Error).message });
      }
    },
    // Takes the server as it is after a move that differs: the device keeps
    // its own copy either way.
    async accept() {
      if (server.current) await finishMove(server.current);
    },
    async start(prepared: Prepared) {
      const store = server.current;
      if (!store) return;
      const progress = { phase: 'copying', done: prepared.done } as const;
      setState({
        step: 'moving',
        progress: { ...progress, total: prepared.steps.length },
      });
      try {
        const left = await runMove(
          await openLocalDb(),
          store,
          prepared,
          await openFiles(),
          (next) => setState({ step: 'moving', progress: next }),
        );
        setState(
          left.length ? { step: 'differs', details: left } : { step: 'done' },
        );
      } catch (error) {
        setState(stopped(error));
      }
    },
  };
}
