'use client';
import { useState } from 'react';
import { RefreshCw, Server } from 'lucide-react';
import { Alert } from '@/components/kit';
import { useBack } from '@/lib/back';
import { ServerInput } from '@/components/server-settings';
import { day } from '@/lib/format';
import { t } from '@/lib/i18n';
import type { Preview } from '@/lib/move';
import { serverUrl } from '@/lib/server';
import { useMove } from '@/lib/use-move';

// Moving the data on this device into an empty account on the person's
// server: sign in, see what goes, send it, then use the server.
export function Move({
  onClose,
  onUseServer,
}: {
  onClose: () => void;
  onUseServer: () => void;
}) {
  const move = useMove();
  const { state } = move;
  const [server, setServer] = useState(serverUrl);
  const say = t().move;
  // Back is "Not now", but never while the server is asked or sent to.
  useBack(() => {
    if (state.step !== 'checking' && state.step !== 'moving') onClose();
  });

  const cancel = (
    <button type="button" className="text-btn logout-link" onClick={onClose}>
      {say.cancel}
    </button>
  );
  const again = (
    <button
      type="button"
      className="btn primary wide"
      onClick={() => void move.check()}
    >
      <RefreshCw /> {say.tryAgain}
    </button>
  );

  let body;
  if (state.step === 'signIn')
    body = (
      <form
        className="move-form"
        onSubmit={(event) => {
          event.preventDefault();
          void move.signIn(server);
        }}
      >
        <p className="move-note">{say.signInHint}</p>
        <ServerInput value={server} onChange={setServer} />
        <button type="submit" className="btn primary wide">
          <Server /> {say.signIn}
        </button>
        {cancel}
      </form>
    );
  else if (state.step === 'checking')
    body = (
      <p className="move-status">
        <RefreshCw className="spin" /> {say.checking}
      </p>
    );
  else if (state.step === 'preview') {
    const { preview, done, steps } = state.prepared;
    body = (
      <>
        <p className="move-note">{say.preview}</p>
        <Facts preview={preview} />
        {preview.photosMissing > 0 && (
          <p className="move-note">
            {say.photosMissing(preview.photosMissing)}
          </p>
        )}
        {done > 0 && (
          <p className="move-note">{say.resumes(done, steps.length)}</p>
        )}
        <p className="move-note">{say.keep}</p>
        <button
          type="button"
          className="btn primary wide"
          onClick={() => void move.start(state.prepared)}
        >
          {say.start}
        </button>
        {cancel}
      </>
    );
  } else if (state.step === 'moving') {
    const { phase, done, total } = state.progress;
    body = (
      <>
        <p className="move-status" aria-live="polite">
          <RefreshCw className="spin" />{' '}
          {phase === 'copying'
            ? say.copying(done, total)
            : say.sending(done, total)}
        </p>
        <progress className="move-bar" max={total} value={done} />
        <p className="move-note">{say.doNotClose}</p>
      </>
    );
  } else if (state.step === 'done')
    body = (
      <>
        <p className="move-note">{say.doneHint}</p>
        <button
          type="button"
          className="btn primary wide"
          onClick={onUseServer}
        >
          <Server /> {say.useServer}
        </button>
      </>
    );
  else {
    const sent = state.step === 'differs';
    const [message, details] = sent
      ? [say.differs, state.details]
      : state.step === 'refused'
        ? [state.message, state.details]
        : [state.message, []];
    body = (
      <>
        <Alert>{message}</Alert>
        {details.length > 0 && (
          <ul className="move-details">
            {details.slice(0, 10).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
        {/* Everything was sent: comparing again would find the same. */}
        {sent ? (
          <button
            type="button"
            className="btn primary wide"
            onClick={() => void move.accept().then(onUseServer)}
          >
            <Server /> {say.useAnyway}
          </button>
        ) : (
          again
        )}
        {cancel}
      </>
    );
  }

  return (
    <div className="welcome">
      <div className="welcome-head">
        <span className="brand">
          <span className="brand-mark" aria-hidden="true" />
          wealth
        </span>
        <h1>
          {t().welcome.hello()}
          <br />
          <span>{state.step === 'done' ? say.done : say.title}</span>
        </h1>
      </div>
      {body}
    </div>
  );
}

function Facts({ preview }: { preview: Preview }) {
  const say = t().move;
  const rows: [string, number][] = [
    [say.accounts, preview.accounts],
    [say.buckets, preview.buckets],
    [say.goals, preview.goals],
    [say.completed, preview.completed],
    [say.photos, preview.photos],
    [say.recurrings, preview.recurrings],
    [say.movements, preview.movements],
    [say.assets, preview.assets],
    [say.valuations, preview.valuations],
  ];
  return (
    <dl className="facts">
      {rows.map(([label, count]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{count}</dd>
        </div>
      ))}
      {preview.from && preview.to && (
        <div>
          <dt>{say.dates}</dt>
          <dd>{t().backup.range(day(preview.from), day(preview.to))}</dd>
        </div>
      )}
    </dl>
  );
}
