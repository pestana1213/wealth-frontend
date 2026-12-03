'use client';
import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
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
import { t } from '@/lib/i18n';
import { pushAvailable } from '@/lib/platform';
import type { Wealth } from '@/lib/use-wealth';

const reminderRows = (
  say = t().settings,
): { key: keyof Reminders; label: string; hint: string }[] => [
  {
    key: 'valuations',
    label: say.updateInvestments,
    hint: say.updateInvestmentsHint,
  },
  { key: 'goals', label: say.goalDeadlines, hint: say.goalDeadlinesHint },
];

// Only in the Android app: reminders and push.
export function NativeSettings({ w }: { w: Wealth }) {
  const [reminders, setReminders] = useState(readReminders);
  const [token, setToken] = useState(storedPushToken);
  const [problem, setProblem] = useState('');
  const [copied, setCopied] = useState(false);

  async function toggle(key: keyof Reminders, on: boolean) {
    setProblem('');
    if (on && !(await allowNotifications())) {
      setProblem(t().settings.notificationsDenied);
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
        <h3>{t().settings.reminders}</h3>
        {reminderRows().map((item) => (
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
        <h3>{t().settings.push}</h3>
        {!pushAvailable() ? (
          <p className="field-hint">{t().settings.pushNotSetUp}</p>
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
            <span className="menu-icon">{copied ? <Check /> : <Copy />}</span>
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
            {t().settings.turnOnPush}
          </button>
        )}
      </section>

      {problem && <Alert>{problem}</Alert>}
    </>
  );
}
