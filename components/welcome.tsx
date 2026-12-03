'use client';
import { useState } from 'react';
import { Eye, EyeOff, LogOut, RefreshCw, ShieldCheck } from 'lucide-react';
import { isNative } from '@/lib/platform';
import { Alert, Field } from '@/components/kit';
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

// The app's own login. wealth-service checks the password with the identity provider and
// hands back an authorization code; see lib/native-auth.ts.
function NativeLogin({ w }: { w: Wealth }) {
  const [loginName, setLoginName] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  // Set when the account asks for the code from an authenticator app.
  const [challenge, setChallenge] = useState('');
  const [code, setCode] = useState('');

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = challenge
      ? await w.confirmCode(challenge, code.trim())
      : await w.signInWithPassword(loginName.trim(), password);
    if (typeof result === 'string') {
      setChallenge(result);
      setCode('');
    } else if (!result && challenge) setCode('');
  }

  return (
    <form className="welcome" onSubmit={(event) => void submit(event)}>
      <div className="welcome-head">
        <Brand />
        {challenge ? (
          <>
            <h1>
              Só mais
              <br />
              <span>um passo.</span>
            </h1>
            <p>Escreve o código de 6 dígitos da tua app de autenticação.</p>
          </>
        ) : (
          <>
            <h1>
              Olá.
              <br />
              <span>Entra na tua conta.</span>
            </h1>
            <p>A mesma conta da versão web.</p>
          </>
        )}
      </div>

      {challenge ? (
        <Field label="Código">
          <input
            key="code"
            className="input code-input"
            name="one-time-code"
            autoComplete="one-time-code"
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            value={code}
            onChange={(event) =>
              setCode(event.target.value.replace(/\D/g, ''))
            }
          />
        </Field>
      ) : (
        <div className="login-fields">
          <Field label="Email ou utilizador">
            <input
              className="input"
              name="username"
              autoComplete="username"
              inputMode="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              value={loginName}
              onChange={(event) => setLoginName(event.target.value)}
            />
          </Field>
          <Field label="Palavra-passe">
            <span className="password">
              <input
                className="input"
                name="password"
                type={visible ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <button
                type="button"
                className="icon-btn"
                aria-label={
                  visible ? 'Esconder palavra-passe' : 'Mostrar palavra-passe'
                }
                aria-pressed={visible}
                onClick={() => setVisible((shown) => !shown)}
              >
                {visible ? <EyeOff /> : <Eye />}
              </button>
            </span>
          </Field>
        </div>
      )}

      {w.error && <Alert>{w.error}</Alert>}

      <button type="submit" className="btn primary wide" disabled={w.busy}>
        {w.busy ? (
          <>
            <RefreshCw className="spin" /> A entrar…
          </>
        ) : challenge ? (
          <>
            <ShieldCheck /> Confirmar
          </>
        ) : (
          'Entrar'
        )}
      </button>

      {challenge ? (
        <button
          type="button"
          className="text-btn login-more"
          onClick={() => {
            setChallenge('');
            setPassword('');
            w.setError('');
          }}
        >
          Voltar
        </button>
      ) : (
        <button
          type="button"
          className="text-btn login-more"
          disabled={w.busy}
          onClick={() => void w.signIn()}
        >
          Criar conta, recuperar a palavra-passe ou usar passkey
        </button>
      )}
    </form>
  );
}
