import { readSession } from '@/lib/auth';
import { serverUrl, setServerUrl } from '@/lib/server';

// Where the person keeps their data: in SQLite on this device, or on their
// own wealth-service.
export type Mode = { kind: 'local' } | { kind: 'server'; url: string };

const STORED = 'wealth:mode';
// lib/server.ts keeps the address the person typed under this key.
const STORED_SERVER = 'wealth:server';

export function parseMode(text: string | null): Mode | null {
  if (!text) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const { kind, url } = value as { kind?: unknown; url?: unknown };
  if (kind === 'local') return { kind: 'local' };
  if (kind === 'server' && typeof url === 'string')
    return { kind: 'server', url };
  return null;
}

// The mode chosen on this device, or null before the person has chosen.
export function storedMode(): Mode | null {
  try {
    return parseMode(localStorage.getItem(STORED));
  } catch {
    return null;
  }
}

export function saveMode(mode: Mode) {
  localStorage.setItem(STORED, JSON.stringify(mode));
}

// The mode at startup. An install from before there was a choice, with a
// server address or a session, keeps its server and never sees the picker.
export async function resolveMode(): Promise<Mode | null> {
  const stored = storedMode();
  if (stored) return stored;
  // Also moves an address older builds kept under another key.
  const url = serverUrl();
  const known =
    localStorage.getItem(STORED_SERVER) !== null ||
    (url !== '' && (await readSession(url)) !== null);
  if (!known) return null;
  const mode: Mode = { kind: 'server', url };
  saveMode(mode);
  return mode;
}

// Saves the server's address and keeps the mode's copy of it in step.
// Resolves whether the address changed (which signs out).
export async function chooseServer(url: string): Promise<boolean> {
  const changed = await setServerUrl(url);
  saveMode({ kind: 'server', url: serverUrl() });
  return changed;
}
