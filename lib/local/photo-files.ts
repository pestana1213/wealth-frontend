import type { FileInfo } from '@capacitor/filesystem';
import { isNative } from '@/lib/platform';

/*
 * Photo bytes, kept as files beside a database and never in it: the browser
 * rewrites the whole database on each write. A photo is saved here before its
 * row in goal_photos, and its bytes never change, so a file found is never
 * out of date.
 */

// Photo bytes by photo id, as base64 JPEG.
export interface PhotoFiles {
  put(id: string, data: string): Promise<void>;
  get(id: string): Promise<string | null>;
  // Deletes every other file.
  keep(ids: readonly string[]): Promise<void>;
}

// What opening a database adds: `sweep` is `keep` sparing files saved within
// the last hour. In the browser another tab may be adding a photo right now,
// its file saved and its row not yet, or not in the copy this tab loaded.
export type SweptPhotoFiles = PhotoFiles & {
  sweep(ids: readonly string[]): Promise<void>;
};

const SPARED_MS = 60 * 60 * 1000;

// One place per database name. Nothing is opened before the first call.
export async function openPhotoFiles(name: string): Promise<SweptPhotoFiles> {
  return isNative() ? nativeFiles(name) : browserFiles(name);
}

// For tests: files that last as long as the object.
export function memoryPhotoFiles(): PhotoFiles {
  const files = new Map<string, string>();
  return {
    put: async (id, data) => void files.set(id, data),
    get: async (id) => files.get(id) ?? null,
    keep: async (ids) => {
      for (const id of files.keys()) if (!ids.includes(id)) files.delete(id);
    },
  };
}

// The plugin's code for a file or directory that is not there.
const isMissing = (error: unknown) =>
  (error as { code?: unknown } | null)?.code === 'OS-PLUG-FILE-0008';

// Android: photos/<database>/<id>.jpg in the app's own files. The plugin
// takes base64 and writes the bytes when no encoding is given.
async function nativeFiles(name: string): Promise<SweptPhotoFiles> {
  const { Directory, Filesystem } = await import('@capacitor/filesystem');
  const directory = Directory.Data;
  const folder = `photos/${name}`;
  const fileName = (id: string) => `${encodeURIComponent(id)}.jpg`;

  async function drop(
    ids: readonly string[],
    spared: (file: FileInfo) => boolean,
  ) {
    const kept = new Set(ids.map(fileName));
    const files = await Filesystem.readdir({ path: folder, directory }).then(
      (found) => found.files,
      (error: unknown) => {
        if (isMissing(error)) return [];
        throw error;
      },
    );
    for (const file of files)
      if (!kept.has(file.name) && !spared(file))
        await Filesystem.deleteFile({
          path: `${folder}/${file.name}`,
          directory,
        });
  }

  return {
    // Under another name until it is whole: a write cut short must not pass
    // for the photo.
    put: async (id, data) => {
      const path = `${folder}/${fileName(id)}`;
      const part = `${path}.part`;
      await Filesystem.writeFile({
        path: part,
        data,
        directory,
        recursive: true,
      });
      await Filesystem.rename({
        from: part,
        to: path,
        directory,
        toDirectory: directory,
      });
    },
    get: async (id) => {
      try {
        const { data } = await Filesystem.readFile({
          path: `${folder}/${fileName(id)}`,
          directory,
        });
        return data as string;
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
    },
    keep: (ids) => drop(ids, () => false),
    sweep: (ids) => drop(ids, (file) => file.mtime > Date.now() - SPARED_MS),
  };
}

type Saved = { data: string; savedAt: number };
const STORE = 'photos';

const answer = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

// The browser: an IndexedDB database of its own, <database>-photos.
function browserFiles(name: string): SweptPhotoFiles {
  let opening: Promise<IDBDatabase> | undefined;
  const open = () => {
    opening ??= (async () => {
      const request = indexedDB.open(`${name}-photos`, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      const db = await answer(request);
      // The browser may close it, as when the site's data is cleared.
      db.onclose = () => (opening = undefined);
      return db;
    })().catch((error: unknown) => {
      opening = undefined;
      throw error;
    });
    return opening;
  };

  // Resolves once what `work` wrote is saved.
  async function within<T>(
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore) => Promise<T>,
  ): Promise<T> {
    const tx = (await open()).transaction(STORE, mode);
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    const [result] = await Promise.all([work(tx.objectStore(STORE)), done]);
    return result;
  }

  const drop = (
    ids: readonly string[],
    spared: ((file: Saved) => boolean) | null,
  ) =>
    within('readwrite', async (store) => {
      const kept = new Set<IDBValidKey>(ids);
      for (const id of await answer(store.getAllKeys())) {
        if (kept.has(id)) continue;
        if (spared && spared(await answer<Saved>(store.get(id)))) continue;
        await answer(store.delete(id));
      }
    });

  return {
    put: async (id, data) => {
      const saved: Saved = { data, savedAt: Date.now() };
      await within('readwrite', (store) => answer(store.put(saved, id)));
    },
    get: async (id) => {
      const saved = await within('readonly', (store) =>
        answer<Saved | undefined>(store.get(id)),
      );
      return saved?.data ?? null;
    },
    keep: (ids) => drop(ids, null),
    sweep: (ids) => drop(ids, (file) => file.savedAt > Date.now() - SPARED_MS),
  };
}
