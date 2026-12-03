'use client';
import { LogOut, RefreshCw } from 'lucide-react';
import { isNative } from '@/lib/platform';
import { Alert } from '@/components/kit';
import type { Wealth } from '@/lib/use-wealth';

// Shown when there is no money to show yet: on Android before logging in, and
// anywhere when the signed-in user's data could not be loaded.
export function Welcome({ w }: { w: Wealth }) {
  if (isNative() && !w.me) return <NativeLogin w={w} />;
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
          // Without a session there is nothing to retry but the whole start.
          w.me ? void w.reload() : window.location.reload()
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

// The Android login: the identity provider's pages in a browser sheet; see
// lib/native-auth.ts.
function NativeLogin({ w }: { w: Wealth }) {
  return (
    <div className="welcome">
      <div className="welcome-head">
        <Brand />
        <h1>
          Olá.
          <br />
          <span>Entra na tua conta.</span>
        </h1>
        <p>A mesma conta da versão web.</p>
      </div>

      {w.error && <Alert>{w.error}</Alert>}

      <button
        type="button"
        className="btn primary wide"
        disabled={w.busy}
        onClick={() => void w.signIn()}
      >
        {w.busy ? (
          <>
            <RefreshCw className="spin" /> A entrar…
          </>
        ) : (
          'Entrar pelo navegador'
        )}
      </button>
    </div>
  );
}
