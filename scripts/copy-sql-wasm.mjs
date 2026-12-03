// Copies sql.js's WebAssembly file into public/assets/sql-wasm.wasm, where
// jeep-sqlite loads it in the browser. Run by `npm run dev` and `npm run build`.
//
// jeep-sqlite does not load sql.js from node_modules: it carries a copy of
// sql.js's JavaScript inside its own bundle, and that JavaScript only links
// with the wasm of the same sql.js release (another release fails with
// "LinkError: Import #34"). The bundle names no version, but its source map
// holds the exact dist/sql-wasm.js it was built from. The wasm is copied only
// when the sql.js installed for jeep-sqlite has that same file; otherwise the
// build stops. package.json's "overrides" pins that sql.js.

import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The chunk jeep-sqlite's loader imports, which holds sql.js.
const ENTRY = 'dist/esm/jeep-sqlite.entry.js';
const GLUE = 'sql.js/dist/sql-wasm.js';

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

// The sql-wasm.js that jeep-sqlite bundled, as its source map recorded it.
export function bundledGlue(jeepDir) {
  const mapPath = join(jeepDir, `${ENTRY}.map`);
  const fail = (why) => {
    throw new Error(
      `copy-sql-wasm: cannot tell which sql.js jeep-sqlite bundles: ${why}`,
    );
  };
  if (!existsSync(mapPath)) fail(`${mapPath} is missing`);
  const map = readJson(mapPath);
  const index = map.sources.findIndex((source) => source.endsWith(GLUE));
  if (index === -1) fail(`${mapPath} lists no ${GLUE}`);
  const glue = map.sourcesContent?.[index];
  if (typeof glue !== 'string') fail(`${mapPath} has no text for ${GLUE}`);
  return glue;
}

// Finds the sql.js release jeep-sqlite bundles and copies its wasm to `out`.
// Returns what it found, for the log line.
export function copySqlWasm(jeepDir, out) {
  const jeep = readJson(join(jeepDir, 'package.json'));
  const requireFromJeep = createRequire(join(jeepDir, 'package.json'));
  const sqlJsDir = dirname(requireFromJeep.resolve('sql.js/package.json'));
  const sqlJs = readJson(join(sqlJsDir, 'package.json'));

  const bundled = sha256(bundledGlue(jeepDir));
  const installed = sha256(readFileSync(join(sqlJsDir, 'dist/sql-wasm.js')));
  if (bundled !== installed)
    throw new Error(
      `copy-sql-wasm: jeep-sqlite ${jeep.version} bundles a different sql.js ` +
        `than the installed sql.js ${sqlJs.version} (sql-wasm.js sha256 ` +
        `${bundled.slice(0, 12)}, installed ${installed.slice(0, 12)}). Set ` +
        `"overrides": { "sql.js": "<the release jeep-sqlite ${jeep.version} ` +
        `was built with>" } in package.json and run npm install.`,
    );

  mkdirSync(dirname(out), { recursive: true });
  copyFileSync(join(sqlJsDir, 'dist/sql-wasm.wasm'), out);
  return { jeepSqlite: jeep.version, sqlJs: sqlJs.version };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const require = createRequire(join(root, 'package.json'));
  const jeepDir = dirname(require.resolve('jeep-sqlite/package.json'));
  const out = join(root, 'public', 'assets', 'sql-wasm.wasm');
  const found = copySqlWasm(jeepDir, out);
  console.log(
    `public/assets/sql-wasm.wasm: sql.js ${found.sqlJs}, as bundled by jeep-sqlite ${found.jeepSqlite}`,
  );
}
