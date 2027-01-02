import type { Db } from '@/lib/local/db';
import { uuidv7 } from '@/lib/local/schema';
import type { WriteCall } from '@/lib/local/explicit';

// A change made in server mode that the server has not accepted yet: a
// WealthStore write call with its arguments, already made explicit.
export type Entry = {
  id: string;
  call: WriteCall;
  args: unknown[];
  queuedAt: string;
};

export type Refused = Entry & {
  // The server's answer; null when no answer refused it.
  status: number | null;
  reason: string;
  current: unknown;
};

type Row = {
  id: string;
  call: string;
  args: string;
  queued_at: string;
  status: number | null;
  reason: string | null;
  current: string | null;
};

const entry = (row: Row): Entry => ({
  id: row.id,
  call: row.call as WriteCall,
  args: JSON.parse(row.args) as unknown[],
  queuedAt: row.queued_at,
});

export async function queue(
  tx: Db,
  call: WriteCall,
  args: unknown[],
): Promise<Entry> {
  const queued = {
    id: uuidv7(),
    call,
    args,
    queuedAt: new Date().toISOString(),
  };
  await tx.run(
    'INSERT INTO outbox (id, call, args, queued_at) VALUES (?, ?, ?, ?)',
    [queued.id, call, JSON.stringify(args), queued.queuedAt],
  );
  return queued;
}

// Oldest first. The id is a UUIDv7, so it orders entries queued in the same
// millisecond.
export async function waiting(db: Db): Promise<Entry[]> {
  const rows = await db.query<Row>(
    "SELECT * FROM outbox WHERE state = 'waiting' ORDER BY queued_at, id",
  );
  return rows.map(entry);
}

// The first of `waiting`, read alone: a sender takes one at a time.
export async function oldest(db: Db): Promise<Entry | undefined> {
  const [row] = await db.query<Row>(
    "SELECT * FROM outbox WHERE state = 'waiting' ORDER BY queued_at, id LIMIT 1",
  );
  return row && entry(row);
}

export async function refused(db: Db): Promise<Refused[]> {
  const rows = await db.query<Row>(
    "SELECT * FROM outbox WHERE state = 'refused' ORDER BY queued_at, id",
  );
  return rows.map((row) => ({
    ...entry(row),
    status: row.status,
    reason: row.reason ?? '',
    current: row.current === null ? null : (JSON.parse(row.current) as unknown),
  }));
}

export const remove = (db: Db, entry: Pick<Entry, 'id'>) =>
  db.run('DELETE FROM outbox WHERE id = ?', [entry.id]);

// The server recorded as `theirs` what this device called `ours`: the changes
// still waiting name it so from now on.
export const rename = (tx: Db, ours: string, theirs: string) =>
  tx.run(
    "UPDATE outbox SET args = replace(args, ?, ?) WHERE state = 'waiting'",
    [ours, theirs],
  );

// Why an entry is refused when the one it depends on was: it names a record
// that entry was to create.
export const dependantOf = (id: string) => `depends on ${id}`;

// The id of the refused entry `entry` depends on, if that is why it was
// refused.
export const dependsOn = (entry: Pick<Refused, 'status' | 'reason'>) =>
  entry.status === null
    ? /^depends on (.+)$/.exec(entry.reason)?.[1]
    : undefined;

// Removes the refused entry `id` and every refused entry that depends on it,
// at any depth: they name a record that will never exist. A waiting entry is
// never removed here.
export async function discard(tx: Db, id: string): Promise<void> {
  const all = await refused(tx);
  const gone = new Set(all.some((entry) => entry.id === id) ? [id] : []);
  for (const entry of all) {
    const parent = dependsOn(entry);
    if (parent !== undefined && gone.has(parent)) gone.add(entry.id);
  }
  for (const entry of gone) await remove(tx, { id: entry });
}

// `current` is the server's record when the refusal was a stale version.
export const refuse = (
  db: Db,
  entry: Pick<Entry, 'id'>,
  status: number | null,
  reason: string,
  current?: unknown,
) =>
  db.run(
    "UPDATE outbox SET state = 'refused', status = ?, reason = ?, current = ? WHERE id = ?",
    [
      status,
      reason,
      current === undefined ? null : JSON.stringify(current),
      entry.id,
    ],
  );

export async function counts(
  db: Db,
): Promise<{ waiting: number; refused: number }> {
  const [row] = await db.query<{ waiting: number; refused: number }>(
    `SELECT COALESCE(SUM(state = 'waiting'), 0) AS waiting,
       COALESCE(SUM(state = 'refused'), 0) AS refused FROM outbox`,
  );
  return row;
}

// Kept in meta under this prefix: what tracks the outbox's entries, such as
// a move's progress (lib/move.ts), and so goes with them.
export const OUTBOX_META = 'outbox:';

// Forgets every entry, waiting or refused: the copy they were made on is gone.
export async function dropOutbox(tx: Db) {
  await tx.run('DELETE FROM outbox');
  await tx.run('DELETE FROM meta WHERE key LIKE ?', [`${OUTBOX_META}%`]);
}
