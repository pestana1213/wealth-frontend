'use client';
import { useState } from 'react';
import { SIGNED_OUT_EVENT } from '@/lib/api';
import { Alert } from '@/components/kit';
import { t } from '@/lib/i18n';
import { chooseServer } from '@/lib/mode';
import { serverUrl } from '@/lib/server';
import type { Wealth } from '@/lib/use-wealth';

// The wealth-service address, on the web and on Android. Another server
// means another account: changing it signs out.
export function ServerSettings({ w }: { w: Wealth }) {
  const [server, setServer] = useState(serverUrl);
  const [status, setStatus] = useState('');
  const [problem, setProblem] = useState('');

  return (
    <section className="block">
      <h3>{t().settings.server}</h3>
      <form
        className="inline-form-row"
        onSubmit={(event) => {
          event.preventDefault();
          setProblem('');
          setStatus('');
          chooseServer(server)
            .then((changed) => {
              setServer(serverUrl());
              setStatus(
                changed
                  ? t().settings.addressSavedSignIn
                  : t().settings.addressSaved,
              );
              if (changed) window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
              else if (w.data.userId) void w.reload();
            })
            .catch((e: Error) => setProblem(e.message));
        }}
      >
        <ServerInput value={server} onChange={setServer} />
        <button type="submit" className="btn ghost">
          {t().common.save}
        </button>
      </form>
      <small className="field-hint">{t().settings.httpsHint}</small>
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
      aria-label={t().settings.serverAddress}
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
