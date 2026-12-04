import { DatabaseSync } from 'node:sqlite';
import { serialize, type Db, type SqlValue } from '@/lib/local/db';

// SQLite in Node, for tests. Not bundled into the app.
export function openNodeDb(path = ':memory:'): Db {
  const sqlite = new DatabaseSync(path);
  sqlite.exec('PRAGMA foreign_keys = ON');
  return serialize({
    query: async <T>(sql: string, params: readonly SqlValue[]) =>
      sqlite.prepare(sql).all(...params) as T[],
    run: async (sql, params) => {
      sqlite.prepare(sql).run(...params);
    },
  });
}
