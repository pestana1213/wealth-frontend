'use client';
import { useState } from 'react';
import { SIGNED_OUT_EVENT } from '@/lib/api';
import { Alert } from '@/components/kit';
import { serverUrl, setServerUrl } from '@/lib/server';
import type { Wealth } from '@/lib/use-wealth';

// The wealth-service address, on the web and on Android. Another server
// means another account: changing it signs out.
export function ServerSettings({ w }: { w: Wealth }) {
  const [server, setServer] = useState(serverUrl);
  const [status, setStatus] = useState('');
  const [problem, setProblem] = useState('');

  return (
    <section className="block">
      <h3>Servidor</h3>
      <form
        className="inline-form-row"
        onSubmit={(event) => {
          event.preventDefault();
          setProblem('');
          setStatus('');
          setServerUrl(server)
            .then((changed) => {
              setServer(serverUrl());
              setStatus(
                changed
                  ? 'Endereço guardado. Entra outra vez neste servidor.'
                  : 'Endereço guardado.',
              );
              if (changed) window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
              else if (w.data.userId) void w.reload();
            })
            .catch((e: Error) => setProblem(e.message));
        }}
      >
        <ServerInput value={server} onChange={setServer} />
        <button type="submit" className="btn ghost">
          Guardar
        </button>
      </form>
      <small className="field-hint">
        Tem de ser HTTPS: cada pedido leva o teu token de sessão.
      </small>
      {status && <small className="field-hint in">{status}</small>}
      {problem && <Alert>{problem}</Alert>}
    </section>
  );
}

export function ServerInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <input
      className="input"
      aria-label="Endereço do wealth-service"
      inputMode="url"
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      required
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder="https://wealth.example.com"
    />
  );
}
