// @vitest-environment node
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildId,
  precachePaths,
  renderServiceWorker,
  writeServiceWorker,
} from '../scripts/build-sw.mjs';

const TEMPLATE = fileURLToPath(
  new URL('../sw/sw.template.js', import.meta.url),
);

// A dist/ as `vite build` leaves it: the page, public/ files, hashed assets
// listed in .vite/manifest.json, and a file nobody lists.
const FILES: Record<string, string> = {
  'index.html': '<html>page</html>',
  'theme.js': 'theme',
  'manifest.webmanifest': '{}',
  'favicon.svg': '<svg/>',
  'icon-192.png': 'png192',
  'icon-512.png': 'png512',
  'assets/sql-wasm.wasm': 'wasm',
  'assets/index-AAA.js': 'entry',
  'assets/index-BBB.css': 'css',
  'assets/font-CCC.woff2': 'font',
  'assets/web-DDD.js': 'lazy',
  'assets/stray-EEE.js': 'not in the manifest',
  'robots.txt': 'unlisted',
  '.vite/manifest.json': JSON.stringify({
    'index.html': {
      file: 'assets/index-AAA.js',
      isEntry: true,
      css: ['assets/index-BBB.css'],
      assets: ['assets/font-CCC.woff2'],
      dynamicImports: ['web.js'],
    },
    'web.js': { file: 'assets/web-DDD.js', isDynamicEntry: true },
    'font.woff2': { file: 'assets/font-CCC.woff2' },
  }),
};

let dist: string;
const write = (path: string, content: string) => {
  mkdirSync(dirname(join(dist, path)), { recursive: true });
  writeFileSync(join(dist, path), content);
};

beforeEach(() => {
  dist = mkdtempSync(join(tmpdir(), 'wealth-sw-'));
  for (const [path, content] of Object.entries(FILES)) write(path, content);
});
afterEach(() => rmSync(dist, { recursive: true, force: true }));

describe('precachePaths', () => {
  it('lists the shell and every hashed file in the manifest', () => {
    expect(precachePaths(dist)).toEqual([
      '/',
      '/index.html',
      '/theme.js',
      '/manifest.webmanifest',
      '/favicon.svg',
      '/icon-192.png',
      '/icon-512.png',
      '/assets/sql-wasm.wasm',
      '/assets/font-CCC.woff2',
      '/assets/index-AAA.js',
      '/assets/index-BBB.css',
      '/assets/web-DDD.js',
    ]);
  });

  it('leaves out what the manifest does not list', () => {
    const paths = precachePaths(dist);
    expect(paths).not.toContain('/assets/stray-EEE.js');
    expect(paths).not.toContain('/robots.txt');
    expect(paths).not.toContain('/.vite/manifest.json');
    expect(paths).not.toContain('/sw.js');
  });
});

describe('buildId', () => {
  it('is the same for the same files', () => {
    const paths = precachePaths(dist);
    expect(buildId(dist, paths)).toBe(buildId(dist, paths));
    expect(buildId(dist, paths)).toMatch(/^[0-9a-f]{16}$/);
  });

  it('changes when any precached file changes', () => {
    const paths = precachePaths(dist);
    const before = buildId(dist, paths);
    const files = new Set(
      paths.map((path) => (path === '/' ? 'index.html' : path.slice(1))),
    );
    for (const file of files) {
      write(file, `${FILES[file]} changed`);
      expect(buildId(dist, paths), file).not.toBe(before);
      write(file, FILES[file]);
    }
    expect(buildId(dist, paths)).toBe(before);
  });

  it('ignores files outside the shell', () => {
    const paths = precachePaths(dist);
    const before = buildId(dist, paths);
    write('assets/stray-EEE.js', 'other');
    write('robots.txt', 'other');
    expect(buildId(dist, paths)).toBe(before);
  });
});

describe('writeServiceWorker', () => {
  it('writes dist/sw.js with the build id and the precache list', () => {
    const { buildId: id, precache } = writeServiceWorker(dist, TEMPLATE);
    const sw = readFileSync(join(dist, 'sw.js'), 'utf8');
    expect(sw).toContain(`const BUILD_ID = "${id}";`);
    expect(sw).toContain(`const PRECACHE = ${JSON.stringify(precache)};`);
    expect(sw).not.toMatch(/__BUILD_ID__|__PRECACHE__/);
  });

  it('gives a new worker after a rebuild with a changed file', () => {
    writeServiceWorker(dist, TEMPLATE);
    const first = readFileSync(join(dist, 'sw.js'), 'utf8');
    write('theme.js', 'theme v2');
    writeServiceWorker(dist, TEMPLATE);
    expect(readFileSync(join(dist, 'sw.js'), 'utf8')).not.toBe(first);
  });

  it('refuses a build that is missing a shell file', () => {
    rmSync(join(dist, 'icon-512.png'));
    expect(() => writeServiceWorker(dist, TEMPLATE)).toThrow(/icon-512\.png/);
  });

  it('refuses a build without SQLite for the browser', () => {
    rmSync(join(dist, 'assets/sql-wasm.wasm'));
    expect(() => writeServiceWorker(dist, TEMPLATE)).toThrow(
      /assets\/sql-wasm\.wasm/,
    );
  });

  it('refuses a template without its placeholders', () => {
    expect(() => renderServiceWorker('const BUILD_ID = 1;', 'x', [])).toThrow(
      /__BUILD_ID__/,
    );
  });
});

// The generated worker, run against fakes of the service worker globals.
describe('the service worker', () => {
  const ORIGIN = 'https://app.example';
  const PRECACHE = ['/', '/index.html', '/theme.js', '/assets/index-AAA.js'];
  const CACHE = 'wealth-0123456789abcdef';

  class FakeRequest {
    url: string;
    cache?: string;
    constructor(path: string, init: { cache?: string } = {}) {
      this.url = new URL(path, ORIGIN).href;
      this.cache = init.cache;
    }
  }
  type Listener = (event: unknown) => void;

  function start(stored: Record<string, Record<string, string>> = {}) {
    const listeners: Record<string, Listener> = {};
    const store = new Map(
      Object.entries(stored).map(([name, entries]) => [
        name,
        new Map(Object.entries(entries)),
      ]),
    );
    const added: FakeRequest[] = [];
    const self = {
      location: { origin: ORIGIN },
      addEventListener: (type: string, listener: Listener) => {
        listeners[type] = listener;
      },
      skipWaiting: vi.fn(async () => {}),
      clients: { claim: vi.fn(async () => {}) },
    };
    const caches = {
      open: async (name: string) => {
        if (!store.has(name)) store.set(name, new Map());
        const cache = store.get(name)!;
        return {
          addAll: async (requests: FakeRequest[]) => {
            added.push(...requests);
            for (const request of requests)
              cache.set(new URL(request.url).pathname, `cached ${request.url}`);
          },
        };
      },
      keys: async () => [...store.keys()],
      delete: async (name: string) => store.delete(name),
      match: async (path: string, options: { cacheName: string }) => {
        const body = store.get(options.cacheName)?.get(path);
        return body === undefined ? undefined : new Response(body);
      },
    };
    const network = vi.fn(async (request: { url: string }) => {
      return new Response(`network ${request.url}`);
    });
    const code = renderServiceWorker(
      readFileSync(TEMPLATE, 'utf8'),
      '0123456789abcdef',
      PRECACHE,
    );
    runInNewContext(code, {
      self,
      caches,
      fetch: network,
      Request: FakeRequest,
      Response,
      URL,
    });

    async function lifecycle(type: 'install' | 'activate') {
      let done: Promise<unknown> = Promise.resolve();
      listeners[type]({
        waitUntil: (promise: Promise<unknown>) => (done = promise),
      });
      await done;
    }
    // Resolves to the response the worker gave, or null when it let the
    // request through untouched.
    async function request(
      url: string,
      init: { method?: string; mode?: string } = {},
    ) {
      let response = null as Promise<Response> | null;
      listeners.fetch({
        request: {
          url,
          method: init.method ?? 'GET',
          mode: init.mode ?? 'cors',
        },
        respondWith: (promise: Promise<Response>) => (response = promise),
      });
      return response;
    }
    return { self, store, added, network, lifecycle, request };
  }

  it('precaches the shell on install, past the HTTP cache, and takes over', async () => {
    const sw = start();
    await sw.lifecycle('install');
    expect(sw.added.map((request) => new URL(request.url).pathname)).toEqual(
      PRECACHE,
    );
    expect(sw.added.every((request) => request.cache === 'reload')).toBe(true);
    expect([...sw.store.get(CACHE)!.keys()]).toEqual(PRECACHE);
    expect(sw.self.skipWaiting).toHaveBeenCalled();
  });

  it('deletes the caches of other builds on activate', async () => {
    const sw = start({ 'wealth-old': {}, [CACHE]: {}, 'not-ours': {} });
    await sw.lifecycle('activate');
    expect([...sw.store.keys()]).toEqual([CACHE, 'not-ours']);
    expect(sw.self.clients.claim).toHaveBeenCalled();
  });

  it('loads pages from the network first', async () => {
    const sw = start({ [CACHE]: { '/index.html': 'cached page' } });
    const response = await sw.request(`${ORIGIN}/callback?code=1`, {
      mode: 'navigate',
    });
    expect(await response!.text()).toBe(`network ${ORIGIN}/callback?code=1`);
  });

  it('falls back to the cached page when offline', async () => {
    const sw = start({ [CACHE]: { '/index.html': 'cached page' } });
    sw.network.mockRejectedValueOnce(new TypeError('offline'));
    const response = await sw.request(`${ORIGIN}/`, { mode: 'navigate' });
    expect(await response!.text()).toBe('cached page');
  });

  it('serves the shell files from the cache', async () => {
    const sw = start({ [CACHE]: { '/assets/index-AAA.js': 'cached js' } });
    const response = await sw.request(`${ORIGIN}/assets/index-AAA.js`);
    expect(await response!.text()).toBe('cached js');
    expect(sw.network).not.toHaveBeenCalled();
  });

  it('fetches a shell file that is missing from the cache', async () => {
    const sw = start({ [CACHE]: {} });
    const response = await sw.request(`${ORIGIN}/theme.js`);
    expect(await response!.text()).toBe(`network ${ORIGIN}/theme.js`);
  });

  it('leaves every other request to the network', async () => {
    const sw = start({ [CACHE]: { '/theme.js': 'cached' } });
    expect(await sw.request('https://wealth.example/dashboard')).toBeNull();
    expect(await sw.request('https://id.example/theme.js')).toBeNull();
    expect(await sw.request(`${ORIGIN}/assets/other-ZZZ.js`)).toBeNull();
    expect(
      await sw.request(`${ORIGIN}/theme.js`, { method: 'POST' }),
    ).toBeNull();
    expect(sw.network).not.toHaveBeenCalled();
  });
});
