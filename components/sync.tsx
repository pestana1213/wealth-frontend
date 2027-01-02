'use client';
import { useState } from 'react';
import {
  AlertTriangle,
  CloudUpload,
  RefreshCw,
  RotateCcw,
  Trash2,
  WifiOff,
} from 'lucide-react';
import type { Open, SheetState } from '@/components/flows';
import {
  describe,
  grouped,
  reasonOf,
  redoDraft,
  staleFields,
  type Names,
} from '@/lib/couldnt-sync';
import { day, moment } from '@/lib/format';
import { t } from '@/lib/i18n';
import type { Refused } from '@/lib/store/outbox';
import { useNeed, type Wealth } from '@/lib/use-wealth';

/*
 * Server mode's connection state, as a small indicator in the header, and
 * the sheet it opens: the state in full and the changes the server refused.
 * Local mode has neither: it has no server.
 */

// Shown when there is something to say: offline, a round under way, or
// changes waiting or refused.
export function SyncIndicator({ w, open }: { w: Wealth; open: Open }) {
  const { state, waiting, refused } = w.sync;
  if (w.mode?.kind !== 'server') return null;
  if (state === 'online' && !waiting && !refused) return null;
  const label =
    state === 'offline'
      ? t().shell.offline
      : state === 'syncing'
        ? t().shell.syncing
        : '';
  return (
    <button
      type="button"
      className="sync-pill"
      data-state={state}
      data-refused={refused ? '' : undefined}
      aria-label={t().shell.syncState(
        label || t().couldntSync.online,
        waiting,
        refused,
      )}
      onClick={() => open({ kind: 'sync' })}
    >
      {state === 'offline' && <WifiOff aria-hidden="true" />}
      {state === 'syncing' && <RefreshCw className="spin" aria-hidden="true" />}
      {label && <span>{label}</span>}
      {waiting > 0 && (
        <span className="sync-count" data-kind="waiting">
          <CloudUpload aria-hidden="true" />
          {waiting}
        </span>
      )}
      {refused > 0 && (
        <span className="sync-count" data-kind="refused">
          <AlertTriangle aria-hidden="true" />
          {refused}
        </span>
      )}
    </button>
  );
}

// The sheet a refused change's redo opens, filled in from its args, or null
// when the change only offers discard: there is no form for it, or what it
// changes is no longer in the copy.
export function redoSheet(entry: Refused, w: Wealth): SheetState | null {
  const [first] = entry.args;
  switch (entry.call) {
    case 'createTransaction':
      return {
        kind: 'movement',
        draft: redoDraft(entry, w.couldntSync),
        redo: entry,
      };
    case 'updateTransaction':
      return w.transactions.some((item) => item.transactionId === first)
        ? { kind: 'transaction', id: first as string, redo: entry }
        : null;
    case 'updateAccount':
      return w.data.accounts.some((item) => item.id === first)
        ? { kind: 'account', id: first as string, redo: entry }
        : null;
    case 'updateAsset':
      return w.assets.some((item) => item.id === first)
        ? { kind: 'asset', id: first as string, redo: entry }
        : null;
    case 'updateValuation': {
      const accountId = first as string;
      const id = entry.args[1] as string;
      return w.valuations[accountId]?.some((item) => item.id === id)
        ? { kind: 'valuation', accountId, id, redo: entry }
        : null;
    }
    case 'updateBucket':
      return w.buckets.some((item) => item.id === first)
        ? { kind: 'bucket', id: first as string, redo: entry }
        : null;
    case 'updateGoal': {
      const goal = w.goals.find((item) => item.id === first);
      return goal ? { kind: 'bucket', id: goal.bucketId, redo: entry } : null;
    }
    case 'confirmOccurrence':
    case 'skipOccurrence':
      return w.due.some((item) => item.recurringId === first)
        ? { kind: 'due', id: first as string, redo: entry }
        : null;
    default:
      return null;
  }
}

const namesOf = (w: Wealth): Names => ({
  accounts: w.data.accounts,
  buckets: w.buckets,
  goals: w.goals,
  completed: w.completed,
  recurring: w.recurring,
  transactions: w.transactions,
  assets: w.assets,
  valuations: w.valuations,
});

export function SyncSheet({ w, open }: { w: Wealth; open: Open }) {
  // The names of recurrings, spent goals, movements and assets, the dates of
  // valuations, and whether an occurrence is still due to redo.
  useNeed(w, 'recurring', 'completed', 'history', 'assets', 'valuations');
  const { state, waiting, lastSyncedAt } = w.sync;
  const groups = grouped(w.couldntSync);
  return (
    <div className="flow">
      <section className="block sync-state" data-state={state}>
        <p>
          {state === 'offline' && <WifiOff aria-hidden="true" />}
          <b>
            {state === 'offline'
              ? t().shell.offline
              : state === 'syncing'
                ? t().shell.syncing
                : t().couldntSync.online}
          </b>
        </p>
        {state === 'offline' && <p>{t().shell.offlineKept}</p>}
        <p>
          {waiting > 0
            ? t().shell.offlineWaiting(waiting)
            : t().couldntSync.allSent}
        </p>
        {lastSyncedAt && (
          <small>
            {state === 'offline'
              ? t().shell.offlineSince(moment(lastSyncedAt))
              : t().couldntSync.lastSynced(moment(lastSyncedAt))}
          </small>
        )}
      </section>
      {groups.length > 0 && (
        <section className="block">
          <h3>{t().couldntSync.title}</h3>
          <p className="field-hint">{t().couldntSync.hint}</p>
          <ul className="sync-list">
            {groups.map(({ entry, dependants }) => (
              <RefusedItem
                key={entry.id}
                w={w}
                open={open}
                entry={entry}
                dependants={dependants}
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function RefusedItem({
  w,
  open,
  entry,
  dependants,
}: {
  w: Wealth;
  open: Open;
  entry: Refused;
  dependants: Refused[];
}) {
  const [discarding, setDiscarding] = useState(false);
  const names = namesOf(w);
  const change = describe(entry, names);
  const compared = staleFields(entry, names);
  const redo = redoSheet(entry, w);
  return (
    <li className="sync-entry">
      <b>{change.text}</b>
      {change.on && <small>{t().couldntSync.on(day(change.on))}</small>}
      <p className="field-hint warn">
        <AlertTriangle aria-hidden="true" />
        {reasonOf(entry)}
      </p>
      {compared.length > 0 && (
        <table className="sync-compare">
          <thead>
            <tr>
              <th scope="col">{t().couldntSync.field}</th>
              <th scope="col">{t().couldntSync.yours}</th>
              <th scope="col">{t().couldntSync.theirs}</th>
            </tr>
          </thead>
          <tbody>
            {compared.map((row) => (
              <tr key={row.field}>
                <th scope="row">{row.label}</th>
                <td>{row.yours}</td>
                <td>{row.theirs}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {dependants.length > 0 && (
        <div className="sync-dependants">
          <small>{t().couldntSync.dependants}</small>
          <ul>
            {dependants.map((item) => {
              const described = describe(item, names);
              return (
                <li key={item.id}>
                  {described.text}
                  {described.on && (
                    <small> · {t().couldntSync.on(day(described.on))}</small>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {!redo && <small>{t().couldntSync.onlyDiscard}</small>}
      {discarding ? (
        <div className="confirm">
          <p>
            {dependants.length
              ? t().couldntSync.discardAll(dependants.length)
              : t().couldntSync.discardThis}
          </p>
          <div className="btn-row">
            <button
              type="button"
              className="btn ghost"
              onClick={() => setDiscarding(false)}
            >
              {t().common.cancel}
            </button>
            <button
              type="button"
              className="btn danger"
              disabled={w.busy}
              onClick={() => void w.discard(entry.id)}
            >
              <Trash2 /> {t().couldntSync.discard}
            </button>
          </div>
        </div>
      ) : (
        <div className="btn-row">
          <button
            type="button"
            className="btn ghost danger compact"
            onClick={() => setDiscarding(true)}
          >
            <Trash2 /> {t().couldntSync.discard}
          </button>
          {redo && (
            <button
              type="button"
              className="btn primary compact"
              onClick={() => open(redo)}
            >
              <RotateCcw /> {t().couldntSync.redo}
            </button>
          )}
        </div>
      )}
    </li>
  );
}
