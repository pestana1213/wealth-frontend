export type SqlValue = string | number | null;

// The only way local code reaches SQLite. Each engine adapter turns its
// connection into a Db with `serialize`.
export interface Db {
  query<T>(sql: string, params?: readonly SqlValue[]): Promise<T[]>;
  run(sql: string, params?: readonly SqlValue[]): Promise<void>;
  // Commits when fn resolves, rolls back when it throws. Inside fn, use tx:
  // tx.transaction joins the open transaction, and the outer Db waits until
  // this one ends.
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
}

// One statement at a time on one connection, as an engine runs it.
export interface Connection {
  query<T>(sql: string, params: readonly SqlValue[]): Promise<T[]>;
  run(sql: string, params: readonly SqlValue[]): Promise<void>;
}

// Calls on the Db run one after another, so a read never sees another
// caller's uncommitted transaction and two transactions never interleave on
// the connection.
export function serialize(connection: Connection): Db {
  const tx: Db = {
    query: <T>(sql: string, params: readonly SqlValue[] = []) =>
      connection.query<T>(sql, params),
    run: (sql, params = []) => connection.run(sql, params),
    transaction: (fn) => fn(tx),
  };

  let tail: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(work: () => Promise<T>): Promise<T> => {
    const result = tail.then(work);
    tail = result.catch(() => undefined);
    return result;
  };

  return {
    query: <T>(sql: string, params?: readonly SqlValue[]) =>
      exclusive(() => tx.query<T>(sql, params)),
    run: (sql, params) => exclusive(() => tx.run(sql, params)),
    transaction: (fn) =>
      exclusive(async () => {
        await connection.run('BEGIN', []);
        try {
          const result = await fn(tx);
          await connection.run('COMMIT', []);
          return result;
        } catch (error) {
          await connection.run('ROLLBACK', []);
          throw error;
        }
      }),
  };
}
