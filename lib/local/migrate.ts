import type { Db } from '@/lib/local/db';
import {
  SCHEMA_V1,
  SCHEMA_V2,
  SCHEMA_V4,
  SCHEMA_V5,
  SCHEMA_V6,
  SCHEMA_V7,
  uuidv7,
} from '@/lib/local/schema';

export type Migration = { version: number; up: (tx: Db) => Promise<void> };

// In ascending version order. Append; never edit one that has shipped.
export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    up: async (tx) => {
      for (const statement of SCHEMA_V1) await tx.run(statement);
      await tx.run(
        "INSERT INTO meta (key, value) VALUES ('device_id', ?), ('format_version', '1')",
        [uuidv7()],
      );
    },
  },
  {
    version: 2,
    up: async (tx) => {
      for (const statement of SCHEMA_V2) await tx.run(statement);
    },
  },
  {
    // Plan 3 F4: the device that recorded each movement, as the server's
    // snapshot names it. Null for one recorded before devices were tracked
    // and for one the AUTO job recorded.
    version: 3,
    up: async (tx) => {
      await tx.run('ALTER TABLE transactions ADD COLUMN device_id TEXT');
    },
  },
  {
    version: 4,
    up: async (tx) => {
      for (const statement of SCHEMA_V4) await tx.run(statement);
    },
  },
  {
    version: 5,
    up: async (tx) => {
      for (const statement of SCHEMA_V5) await tx.run(statement);
    },
  },
  {
    version: 6,
    up: async (tx) => {
      for (const statement of SCHEMA_V6) await tx.run(statement);
    },
  },
  {
    version: 7,
    up: async (tx) => {
      for (const statement of SCHEMA_V7) await tx.run(statement);
    },
  },
];

// Brings the database up to the latest version, all pending migrations in one
// transaction: if any fails, the database is left as it was. Run it on open;
// on an up-to-date database it changes nothing.
export async function migrate(
  db: Db,
  migrations: readonly Migration[] = MIGRATIONS,
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.run(
      'CREATE TABLE IF NOT EXISTS schema_version (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)',
    );
    const [{ current }] = await tx.query<{ current: number }>(
      'SELECT COALESCE(MAX(version), 0) AS current FROM schema_version',
    );
    const latest = migrations.at(-1)?.version ?? 0;
    if (current > latest)
      throw new Error(
        `The database is at version ${current}, newer than this app knows (${latest}).`,
      );
    for (const migration of migrations) {
      if (migration.version <= current) continue;
      await migration.up(tx);
      await tx.run(
        'INSERT INTO schema_version (version, applied_at) VALUES (?, ?)',
        [migration.version, new Date().toISOString()],
      );
    }
  });
}
