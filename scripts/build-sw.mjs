// Writes dist/sw.js from sw/sw.template.js after `vite build`. Run by
// `npm run build`.
//
// PRECACHE is the app shell: the page, the theme script, the web manifest, the
// icons, SQLite's wasm and every hashed file Vite lists in
// dist/.vite/manifest.json. BUILD_ID
// is a hash of the contents of all of them, so any change to the shell gives a
// new worker and a new cache.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Sorted by code unit, so the order never depends on the locale.
const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Files from public/ and the page itself, served at fixed paths. The wasm,
// copied by scripts/copy-sql-wasm.mjs, lets local mode open offline.
export const SHELL = [
  '/',
  '/index.html',
  '/theme.js',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/assets/sql-wasm.wasm',
];

// The hashed files of the build, as Vite's manifest lists them: each chunk,
// its CSS and the assets (fonts) it references.
export function hashedAssets(distDir) {
  const manifest = JSON.parse(
    readFileSync(join(distDir, '.vite', 'manifest.json'), 'utf8'),
  );
  const files = new Set();
  for (const chunk of Object.values(manifest)) {
    for (const file of [
      chunk.file,
      ...(chunk.css ?? []),
      ...(chunk.assets ?? []),
    ])
      if (file?.startsWith('assets/')) files.add(`/${file}`);
  }
  return [...files].sort(byCodeUnit);
}

export function precachePaths(distDir) {
  return [...SHELL, ...hashedAssets(distDir)];
}

// The file a precached path is served from: / is the page.
const fileFor = (distDir, path) =>
  join(distDir, path === '/' ? 'index.html' : path.slice(1));

export function buildId(distDir, paths) {
  const hash = createHash('sha256');
  for (const path of [...paths].sort(byCodeUnit)) {
    hash.update(path);
    hash.update('\0');
    hash.update(readFileSync(fileFor(distDir, path)));
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, 16);
}

export function renderServiceWorker(template, id, paths) {
  for (const placeholder of ['__BUILD_ID__', '__PRECACHE__'])
    if (!template.includes(placeholder))
      throw new Error(`sw template: ${placeholder} is missing`);
  return template
    .replace('__BUILD_ID__', () => JSON.stringify(id))
    .replace('__PRECACHE__', () => JSON.stringify(paths));
}

export function writeServiceWorker(distDir, templatePath) {
  const paths = precachePaths(distDir);
  const missing = paths.filter((path) => !existsSync(fileFor(distDir, path)));
  if (missing.length)
    throw new Error(`sw: missing from ${distDir}: ${missing.join(', ')}`);
  const id = buildId(distDir, paths);
  const template = readFileSync(templatePath, 'utf8');
  writeFileSync(
    join(distDir, 'sw.js'),
    renderServiceWorker(template, id, paths),
  );
  return { buildId: id, precache: paths };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const { buildId: id, precache } = writeServiceWorker(
    join(root, 'dist'),
    join(root, 'sw', 'sw.template.js'),
  );
  console.log(`dist/sw.js: build ${id}, ${precache.length} files precached`);
}
