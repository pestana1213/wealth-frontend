import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryPhotoFiles, openPhotoFiles } from '@/lib/local/photo-files';

// Android's side, on a fake of the Filesystem plugin: files by path, with the
// time each was written. The browser's IndexedDB is not in jsdom.
const disk = vi.hoisted(
  () => new Map<string, { data: string; mtime: number }>(),
);
const plugin = vi.hoisted(() => {
  const missing = () =>
    Object.assign(new Error('does not exist'), { code: 'OS-PLUG-FILE-0008' });
  return {
    writeFile: vi.fn(async (o: { path: string; data: string }) => {
      disk.set(o.path, { data: o.data, mtime: Date.now() });
    }),
    rename: vi.fn(async (o: { from: string; to: string }) => {
      disk.set(o.to, disk.get(o.from)!);
      disk.delete(o.from);
    }),
    readFile: vi.fn(async (o: { path: string }) => {
      const file = disk.get(o.path);
      if (!file) throw missing();
      return { data: file.data };
    }),
    readdir: vi.fn(async (o: { path: string }) => {
      const files = [...disk]
        .filter(([path]) => path.startsWith(`${o.path}/`))
        .map(([path, { mtime }]) => ({
          name: path.slice(o.path.length + 1),
          mtime,
        }));
      if (files.length === 0) throw missing();
      return { files };
    }),
    deleteFile: vi.fn(async (o: { path: string }) => void disk.delete(o.path)),
  };
});
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Data: 'DATA' },
  Filesystem: plugin,
}));
vi.mock('@/lib/platform', () => ({ isNative: () => true }));

beforeEach(() => {
  disk.clear();
  vi.clearAllMocks();
});

describe.each([
  ['on Android', () => openPhotoFiles('wealth')],
  ['in memory', async () => memoryPhotoFiles()],
])('photo files %s', (_, open) => {
  it('gives back what it was given, and null for the rest', async () => {
    const files = await open();
    await files.put('a', 'A');
    expect(await files.get('a')).toBe('A');
    expect(await files.get('b')).toBeNull();
  });
  it('keeps only the named files', async () => {
    const files = await open();
    await files.keep([]);
    await files.put('a', 'A');
    await files.put('b', 'B');
    await files.keep(['b', 'c']);
    expect(await files.get('a')).toBeNull();
    expect(await files.get('b')).toBe('B');
  });
});

describe('on Android', () => {
  it('writes bytes, not text, under the database, and names a whole file only', async () => {
    const files = await openPhotoFiles('wealth');
    await files.put('a', 'A');
    expect(plugin.writeFile).toHaveBeenCalledWith({
      path: 'photos/wealth/a.jpg.part',
      data: 'A',
      directory: 'DATA',
      recursive: true,
    });
    expect([...disk.keys()]).toEqual(['photos/wealth/a.jpg']);
    const other = await openPhotoFiles('wealth-server-1');
    expect(await other.get('a')).toBeNull();
    await other.keep([]);
    expect(await files.get('a')).toBe('A');
  });
  it('sweeps old files nothing names and spares one just saved', async () => {
    const files = await openPhotoFiles('wealth');
    await files.put('old', 'A');
    await files.put('named', 'B');
    disk.set('photos/wealth/cut.jpg.part', { data: '', mtime: 0 });
    for (const file of disk.values()) file.mtime = Date.now() - 2 * 3_600_000;
    await files.put('adding', 'C');
    await files.sweep(['named']);
    expect([...disk.keys()].sort()).toEqual([
      'photos/wealth/adding.jpg',
      'photos/wealth/named.jpg',
    ]);
  });
  it('does not take a failed read for a missing photo', async () => {
    const files = await openPhotoFiles('wealth');
    plugin.readFile.mockRejectedValueOnce(new Error('disk'));
    await expect(files.get('a')).rejects.toThrow('disk');
  });
});
