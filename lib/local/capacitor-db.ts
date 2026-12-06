import {
  CapacitorSQLite,
  SQLiteConnection,
  type SQLiteDBConnection,
} from '@capacitor-community/sqlite';
import { Capacitor } from '@capacitor/core';
import { serialize, type Connection, type Db } from '@/lib/local/db';
import { migrate } from '@/lib/local/migrate';

// This device's own data ("On this device"): wealthSQLite.db in the app's
// files on Android, a key of that name in IndexedDB in the browser. Server
// mode keeps its copy in a database of its own per server (lib/store).
export const DEVICE_DB = 'wealth';

// Statements reach the plugin one by one, outside its own transactions:
// serialize sends BEGIN, COMMIT and ROLLBACK itself. `saved` runs after each
// write that ended up committed (a COMMIT, or a statement outside a
// transaction) while the Db still holds the connection, so it never sees half
// a transaction.
export function pluginConnection(
  db: Pick<SQLiteDBConnection, 'query' | 'run'>,
  saved: () => Promise<void>,
): Connection {
  let inTransaction = false;
  return {
    query: async <T>(sql: string, params: readonly unknown[]) =>
      ((await db.query(sql, [...params])).values ?? []) as T[],
    run: async (sql, params) => {
      await db.run(sql, [...params], false);
      const verb = sql.trimStart().split(/\s/, 1)[0].toUpperCase();
      if (verb === 'BEGIN') inTransaction = true;
      else if (verb === 'ROLLBACK') inTransaction = false;
      else if (verb === 'COMMIT' || !inTransaction) {
        inTransaction = false;
        await saved();
      }
    },
  };
}

// In the browser the plugin runs sql.js in the <jeep-sqlite> element, which
// loads /assets/sql-wasm.wasm (scripts/copy-sql-wasm.mjs) and keeps the
// database in memory until saveToStore writes it to IndexedDB.
async function startWebStore(sqlite: SQLiteConnection) {
  const { defineCustomElements } = await import('jeep-sqlite/loader');
  defineCustomElements(window);
  if (!document.querySelector('jeep-sqlite')) {
    const element = document.createElement('jeep-sqlite');
    element.setAttribute('wasmpath', '/assets');
    document.body.appendChild(element);
  }
  await customElements.whenDefined('jeep-sqlite');
  await sqlite.initWebStore();
}

// One plugin connection per page, which knows every database the page opens.
let plugin: Promise<SQLiteConnection> | undefined;
function startPlugin() {
  plugin ??= (async () => {
    const sqlite = new SQLiteConnection(CapacitorSQLite);
    if (!Capacitor.isNativePlatform()) await startWebStore(sqlite);
    return sqlite;
  })().catch((error: unknown) => {
    plugin = undefined;
    throw error;
  });
  return plugin;
}

async function open(name: string): Promise<Db> {
  const sqlite = await startPlugin();
  const web = !Capacitor.isNativePlatform();
  // After the WebView reloads, the native side still holds the connection
  // this page no longer knows about; the check closes it so it can be made
  // again.
  await sqlite.checkConnectionsConsistency();
  const connection = (await sqlite.isConnection(name, false)).result
    ? await sqlite.retrieveConnection(name, false)
    : await sqlite.createConnection(name, false, 'no-encryption', 1, false);
  await connection.open();
  const db = serialize(
    pluginConnection(connection, async () => {
      if (web) await sqlite.saveToStore(name);
    }),
  );
  await migrate(db);
  return db;
}

const opening = new Map<string, Promise<Db>>();

// A database on this device, at the latest schema: native SQLite on
// Android, sql.js saved to IndexedDB in the browser. Opens once per page;
// later calls get the same Db. In the browser, only the tab that holds the
// writer lock (lib/local/writer-lock.ts) may open DEVICE_DB.
export function openDeviceDb(name = DEVICE_DB): Promise<Db> {
  let db = opening.get(name);
  if (!db) {
    db = open(name).catch((error: unknown) => {
      opening.delete(name);
      throw error;
    });
    opening.set(name, db);
  }
  return db;
}
