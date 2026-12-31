import { request, Unreachable } from '@/lib/api';
import { t } from '@/lib/i18n';
import type { PhotoFiles } from '@/lib/local/photo-files';
import { uuidv7 } from '@/lib/local/schema';
import { storedMode } from '@/lib/mode';
import { serverUrl } from '@/lib/server';
import {
  currentStore,
  openLocalFiles,
  openServer,
  openServerFiles,
} from '@/lib/store';

// A goal's photos, by the mode in use: the only code screens use for photo
// bytes.
export type Photos = {
  // Shrinks the image and saves its bytes, then adds the photo to the goal.
  // Rejects when the file is no image this device can read, or as the store's
  // createGoalPhoto does.
  add(goalId: string, file: Blob): Promise<void>;
  // The photo as a data: URL. Null when its bytes are not on this device and
  // the server, if there is one, does not answer. Rejects when the server
  // refuses, as for a photo deleted elsewhere.
  src(goalId: string, photoId: string): Promise<string | null>;
};

const LONGEST_SIDE = 1600;
const MAX_BYTES = 500_000;
const QUALITIES = [0.85, 0.75, 0.65, 0.55, 0.45, 0.35];

const unreadable = () => new Error(t().errors.badPhoto);

function jpegOf(
  image: ImageBitmap,
  scale: number,
): (quality: number) => Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw unreadable();
  // JPEG has no transparency, which would turn black.
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return (quality) =>
    new Promise((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(unreadable())),
        'image/jpeg',
        quality,
      ),
    );
}

// The image as a JPEG of at most MAX_BYTES, upright. Drawing it again drops
// its EXIF data, the place it was taken included.
export async function shrink(file: Blob): Promise<Blob> {
  const image = await createImageBitmap(file, {
    // Turned as its EXIF orientation says, which is about to be dropped.
    imageOrientation: 'from-image',
  }).catch(() => {
    throw unreadable();
  });
  try {
    let scale = Math.min(1, LONGEST_SIDE / Math.max(image.width, image.height));
    for (;;) {
      const encode = jpegOf(image, scale);
      for (const quality of QUALITIES) {
        const blob = await encode(quality);
        if (blob.size <= MAX_BYTES) return blob;
      }
      // Too much detail even at the lowest quality.
      scale *= 0.75;
    }
  } finally {
    image.close();
  }
}

const base64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = reader.result as string;
      resolve(url.slice(url.indexOf(',') + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

const local = () => storedMode()?.kind === 'local';

// Photos being fetched, by server and id: calls made meanwhile share one
// request.
const fetching = new Map<string, Promise<string | null>>();

async function download(
  server: string,
  files: PhotoFiles,
  goalId: string,
  photoId: string,
): Promise<string | null> {
  const store = await openServer(server);
  const before = await store.copy();
  try {
    const { data } = await request<{ data: string }>(
      `/goals/${encodeURIComponent(goalId)}/photos/${encodeURIComponent(photoId)}`,
    );
    // Not kept for someone who signed out meanwhile: their files are gone.
    const after = await store.copy();
    if (after && after.userId === before?.userId)
      // Shown all the same when there is no room to keep it.
      await files.put(photoId, data).catch(() => undefined);
    return data;
  } catch (error) {
    if (error instanceof Unreachable) return null;
    throw error;
  }
}

function fetched(
  server: string,
  files: PhotoFiles,
  goalId: string,
  photoId: string,
): Promise<string | null> {
  const key = `${server} ${photoId}`;
  let data = fetching.get(key);
  if (!data) {
    data = download(server, files, goalId, photoId).finally(() =>
      fetching.delete(key),
    );
    fetching.set(key, data);
  }
  return data;
}

const photos: Photos = {
  add: async (goalId, file) => {
    const store = currentStore();
    const [files, data] = await Promise.all([
      local() ? openLocalFiles() : openServerFiles(),
      shrink(file).then(base64),
    ]);
    const id = uuidv7();
    // The bytes first: a row, or a change being sent, never names a photo
    // that is not there.
    await files.put(id, data);
    await store.createGoalPhoto(goalId, { id });
  },
  src: async (goalId, photoId) => {
    const server = local() ? null : serverUrl();
    const files = await (server === null
      ? openLocalFiles()
      : openServerFiles(server));
    const data =
      (await files.get(photoId)) ??
      (server === null ? null : await fetched(server, files, goalId, photoId));
    return data === null ? null : `data:image/jpeg;base64,${data}`;
  },
};

// The photos of the store currentStore() gives.
export const currentPhotos = (): Photos => photos;
