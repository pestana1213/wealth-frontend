'use client';
import { useEffect, useState } from 'react';
import { LogOut, MonitorSmartphone, RefreshCw, Server } from 'lucide-react';
import { SIGNED_OUT_EVENT } from '@/lib/api';
import { LOGIN_ERROR } from '@/lib/auth';
import { t } from '@/lib/i18n';
import { chooseServer } from '@/lib/mode';
import { serverUrl } from '@/lib/server';
import { Alert, LanguageSwitch } from '@/components/kit';
import { ServerInput } from '@/components/server-settings';
import type { Wealth } from '@/lib/use-wealth';

// Shown when there is no money to show yet: before logging in, and when the
// data could not be loaded, from the server or from this device.
export function Welcome({ w }: { w: Wealth }) {
  const local = w.mode?.kind === 'local';
  if (!w.me && !local) return <Login w={w} />;
  return (
    <div className="welcome">
      <div className="welcome-head">
        <Brand />
        <h1>
          {t().welcome.hello(w.me?.name?.split(' ')[0])}
          <br />
          <span>{t().welcome.failed}</span>
        </h1>
        <p>{t().welcome.couldNotLoad}</p>
      </div>
      {w.error && <Alert>{w.error}</Alert>}
      <button
        type="button"
        className="btn primary wide"
        disabled={w.busy}
        onClick={() =>
          // Not registered yet: the start registers, so it runs again.
          w.me?.userId ? void w.reload() : window.location.reload()
        }
      >
        <RefreshCw className={w.busy ? 'spin' : undefined} /> {t().common.retry}
      </button>
      {!local && (
        <button
          type="button"
          className="text-btn logout-link"
          onClick={() => void w.disconnect()}
        >
          <LogOut /> {t().welcome.signOut}
        </button>
      )}
    </div>
  );
}

// The first launch: where the data is kept. Settings can change it later.
export function Picker({ w }: { w: Wealth }) {
  return (
    <div className="welcome">
      <div className="welcome-head">
        <Brand />
        <h1>
          {t().welcome.hello()}
          <br />
          <span>{t().mode.question}</span>
        </h1>
        <p>{t().mode.hint}</p>
      </div>
      <div className="tiles">
        <button
          type="button"
          className="tile"
          onClick={() => void w.chooseMode({ kind: 'local' })}
        >
          <span className="tile-icon">
            <MonitorSmartphone />
          </span>
          <b>{t().mode.local}</b>
          <small>{t().mode.localHint}</small>
        </button>
        <button
          type="button"
          className="tile"
          onClick={() =>
            void w.chooseMode({ kind: 'server', url: serverUrl() })
          }
        >
          <span className="tile-icon">
            <Server />
          </span>
          <b>{t().mode.server}</b>
          <small>{t().mode.serverHint}</small>
        </button>
      </div>
      {w.error && <Alert>{w.error}</Alert>}
      <div className="welcome-language">
        <LanguageSwitch />
      </div>
    </div>
  );
}

// In the browser, local mode: another tab of the app holds the data, and
// two tabs writing would undo each other's changes.
export function Elsewhere({ w }: { w: Wealth }) {
  return (
    <div className="welcome">
      <div className="welcome-head">
        <Brand />
        <h1>
          {t().welcome.hello()}
          <br />
          <span>{t().mode.elsewhere}</span>
        </h1>
        <p>{t().mode.elsewhereHint}</p>
      </div>
      <button type="button" className="btn primary wide" onClick={w.takeOver}>
        {t().mode.useHere}
      </button>
    </div>
  );
}

function Brand() {
  return (
    <span className="brand">
      <span className="brand-mark" aria-hidden="true" />
      wealth
    </span>
  );
}

// The login, the same on the web and on Android: which server, then the
// identity provider's pages (see lib/auth.ts).
function Login({ w }: { w: Wealth }) {
  const [server, setServer] = useState(serverUrl);
  const [problem, setProblem] = useState('');
  const [starting, setStarting] = useState(false);
  // A failed login, left by the web callback (src/main.tsx). Shown once.
  const [failed, setFailed] = useState(
    () => sessionStorage.getItem(LOGIN_ERROR) ?? '',
  );
  useEffect(() => {
    sessionStorage.removeItem(LOGIN_ERROR);
  }, []);
  // The address changed in the settings: show the new one, or signing in would
  // switch back to the old.
  useEffect(() => {
    const follow = () => setServer(serverUrl());
    window.addEventListener(SIGNED_OUT_EVENT, follow);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, follow);
  }, []);

  return (
    <form
      className="welcome"
      onSubmit={(event) => {
        event.preventDefault();
        setProblem('');
        setFailed('');
        setStarting(true);
        chooseServer(server)
          .then(() => {
            setServer(serverUrl());
            return w.signIn();
          })
          .catch((e: Error) => setProblem(e.message))
          .finally(() => setStarting(false));
      }}
    >
      <div className="welcome-head">
        <Brand />
        <h1>
          {t().welcome.hello()}
          <br />
          <span>{t().welcome.signInTitle}</span>
        </h1>
        <p>{t().welcome.signInHint}</p>
      </div>

      <ServerInput value={server} onChange={setServer} />

      {(problem || failed || w.error) && (
        <Alert>{problem || failed || w.error}</Alert>
      )}

      <button
        type="submit"
        className="btn primary wide"
        disabled={w.busy || starting}
      >
        {w.busy || starting ? (
          <>
            <RefreshCw className="spin" /> {t().welcome.signingIn}
          </>
        ) : (
          t().welcome.signIn
        )}
      </button>

      <button
        type="button"
        className="text-btn logout-link"
        onClick={() => void w.chooseMode({ kind: 'local' })}
      >
        {t().mode.localInstead}
      </button>

      <div className="welcome-language">
        <LanguageSwitch />
      </div>
    </form>
  );
}
