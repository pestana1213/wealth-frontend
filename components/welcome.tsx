'use client';
import { useEffect, useState } from 'react';
import { LogOut, RefreshCw } from 'lucide-react';
import { SIGNED_OUT_EVENT } from '@/lib/api';
import { LOGIN_ERROR } from '@/lib/auth';
import { serverUrl, setServerUrl } from '@/lib/server';
import { Alert } from '@/components/kit';
import { ServerInput } from '@/components/server-settings';
import type { Wealth } from '@/lib/use-wealth';

// Shown when there is no money to show yet: before logging in, and when the
// signed-in user's data could not be loaded.
export function Welcome({ w }: { w: Wealth }) {
  if (!w.me) return <Login w={w} />;
  return (
    <div className="welcome">
      <div className="welcome-head">
        <Brand />
        <h1>
          {w.me?.name ? `Olá, ${w.me.name.split(' ')[0]}.` : 'Olá.'}
          <br />
          <span>Algo falhou.</span>
        </h1>
        <p>Não foi possível carregar as tuas contas.</p>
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
        <RefreshCw className={w.busy ? 'spin' : undefined} /> Tentar outra vez
      </button>
      <button
        type="button"
        className="text-btn logout-link"
        onClick={() => void w.disconnect()}
      >
        <LogOut /> Terminar sessão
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
  // The address changed in the settings: show the new one, or Entrar would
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
        setServerUrl(server)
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
          Olá.
          <br />
          <span>Entra na tua conta.</span>
        </h1>
        <p>
          Indica o endereço do teu wealth-service e entra pelo teu fornecedor de
          identidade.
        </p>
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
            <RefreshCw className="spin" /> A entrar…
          </>
        ) : (
          'Entrar'
        )}
      </button>
    </form>
  );
}
