'use client';
import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { SIGNED_OUT_EVENT } from '@/lib/api';
import { Alert, Switch } from '@/components/kit';
import {
  allowNotifications,
  enablePush,
  readReminders,
  saveReminders,
  storedPushToken,
  syncReminders,
  type Reminders,
} from '@/lib/notifications';
import { pushAvailable } from '@/lib/platform';
import { serverUrl, setServerUrl } from '@/lib/server';
import type { Wealth } from '@/lib/use-wealth';

const REMINDERS: { key: keyof Reminders; label: string; hint: string }[] = [
  {
    key: 'valuations',
    label: 'Atualizar investimentos',
    hint: 'Dia 1 de cada mês, às 10h.',
  },
  {
    key: 'goals',
    label: 'Prazos dos objetivos',
    hint: '30 dias antes da data de um objetivo por atingir.',
  },
];

// Only in the Android app: server address, reminders and push.
export function NativeSettings({ w }: { w: Wealth }) {
  const [server, setServer] = useState(serverUrl);
  const [reminders, setReminders] = useState(readReminders);
  const [token, setToken] = useState(storedPushToken);
  const [status, setStatus] = useState('');
  const [problem, setProblem] = useState('');
  const [copied, setCopied] = useState(false);

  async function toggle(key: keyof Reminders, on: boolean) {
    setProblem('');
    if (on && !(await allowNotifications())) {
      setProblem(
        'O Android não deu permissão para notificações. Ativa-a nas definições do telemóvel.',
      );
      return;
    }
    const next = { ...reminders, [key]: on };
    setReminders(next);
    saveReminders(next);
    syncReminders(next, w.buckets).catch(() => {});
  }

  return (
    <>
      <section className="block">
        <h3>Lembretes</h3>
        {REMINDERS.map((item) => (
          <div className="toggle-row" key={item.key}>
            <span>
              <b id={`reminder-${item.key}`}>{item.label}</b>
              <small>{item.hint}</small>
            </span>
            <Switch
              labelledBy={`reminder-${item.key}`}
              checked={reminders[item.key]}
              onChange={(on) => void toggle(item.key, on)}
            />
          </div>
        ))}
      </section>

      <section className="block">
        <h3>Notificações push</h3>
        {!pushAvailable() ? (
          <p className="field-hint">
            Ainda não configuradas nesta versão da app.
          </p>
        ) : token ? (
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              void navigator.clipboard?.writeText(token).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              });
            }}
          >
            <span className="menu-icon">
              {copied ? <Check /> : <Copy />}
            </span>
            <code>{token.slice(0, 24)}…</code>
          </button>
        ) : (
          <button
            type="button"
            className="btn ghost wide"
            onClick={() => {
              setProblem('');
              enablePush()
                .then(setToken)
                .catch((e: Error) => setProblem(e.message));
            }}
          >
            Ativar notificações push
          </button>
        )}
      </section>

      <section className="block">
        <h3>Servidor</h3>
        <form
          className="inline-form-row"
          onSubmit={(event) => {
            event.preventDefault();
            setProblem('');
            setStatus('');
            const changed = server.trim() !== serverUrl();
            setServerUrl(server)
              .then(() => {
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
          <input
            className="input"
            aria-label="Endereço do wealth-service"
            inputMode="url"
            required
            value={server}
            onChange={(event) => setServer(event.target.value)}
            placeholder="https://wealth.example.com"
          />
          <button type="submit" className="btn ghost">
            Guardar
          </button>
        </form>
        <small className="field-hint">
          Tem de ser HTTPS: cada pedido leva o teu token de sessão.
        </small>
        {status && <small className="field-hint in">{status}</small>}
      </section>
      {problem && <Alert>{problem}</Alert>}
    </>
  );
}
