// @vitest-environment node
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bundledGlue, copySqlWasm } from '../scripts/copy-sql-wasm.mjs';

// node_modules as npm lays it out: jeep-sqlite with its bundle's source map,
// and the sql.js installed for it.
let root: string;
const jeepDir = () => join(root, 'node_modules/jeep-sqlite');
const write = (path: string, content: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
};
const sourceMap = (glue: string | null) =>
  JSON.stringify({
    version: 3,
    sources: [
      'node_modules/rollup-plugin-node-polyfills/polyfills/path.js',
      'node_modules/sql.js/dist/sql-wasm.js',
      'src/utils/utils-sqlite.ts',
    ],
    ...(glue === null ? {} : { sourcesContent: ['path', glue, 'utils'] }),
  });

function install({
  bundled,
  installed,
}: {
  bundled: string;
  installed: string;
}) {
  write(
    'node_modules/jeep-sqlite/package.json',
    JSON.stringify({ name: 'jeep-sqlite', version: '2.8.0' }),
  );
  write(
    'node_modules/jeep-sqlite/dist/esm/jeep-sqlite.entry.js.map',
    sourceMap(bundled),
  );
  write(
    'node_modules/sql.js/package.json',
    JSON.stringify({ name: 'sql.js', version: '1.11.0' }),
  );
  write('node_modules/sql.js/dist/sql-wasm.js', installed);
  write('node_modules/sql.js/dist/sql-wasm.wasm', 'wasm 1.11.0');
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wealth-sql-wasm-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('copySqlWasm', () => {
  it('copies the wasm of the sql.js release jeep-sqlite bundles', () => {
    install({ bundled: 'glue 1.11.0', installed: 'glue 1.11.0' });
    const out = join(root, 'public/assets/sql-wasm.wasm');
    expect(copySqlWasm(jeepDir(), out)).toEqual({
      jeepSqlite: '2.8.0',
      sqlJs: '1.11.0',
    });
    expect(readFileSync(out, 'utf8')).toBe('wasm 1.11.0');
  });

  it('stops when the installed sql.js is another release', () => {
    install({ bundled: 'glue 1.11.0', installed: 'glue 1.17.0' });
    const out = join(root, 'public/assets/sql-wasm.wasm');
    expect(() => copySqlWasm(jeepDir(), out)).toThrow(
      /jeep-sqlite 2\.8\.0 bundles a different sql\.js than the installed sql\.js 1\.11\.0/,
    );
    expect(() => readFileSync(out)).toThrow();
  });

  it('stops when the bundle does not say which sql.js it holds', () => {
    install({ bundled: 'glue', installed: 'glue' });
    const map = 'node_modules/jeep-sqlite/dist/esm/jeep-sqlite.entry.js.map';
    write(map, sourceMap(null));
    expect(() => bundledGlue(jeepDir())).toThrow(/has no text for/);
    write(map, JSON.stringify({ version: 3, sources: ['src/a.ts'] }));
    expect(() => bundledGlue(jeepDir())).toThrow(/lists no sql\.js/);
    rmSync(join(root, map));
    expect(() => bundledGlue(jeepDir())).toThrow(/is missing/);
  });
});

// The packages this repository installs: a jeep-sqlite upgrade that bundles a
// new sql.js fails here until package.json's override follows it.
it('the installed sql.js is the one jeep-sqlite bundles', () => {
  const require = createRequire(import.meta.url);
  const realJeep = dirname(require.resolve('jeep-sqlite/package.json'));
  const out = join(root, 'sql-wasm.wasm');
  expect(() => copySqlWasm(realJeep, out)).not.toThrow();
  expect(() => new WebAssembly.Module(readFileSync(out))).not.toThrow();
});
