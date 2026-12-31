import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, Unreachable } from '@/lib/api';
import { memoryPhotoFiles, type PhotoFiles } from '@/lib/local/photo-files';
import { currentPhotos, shrink } from '@/lib/photos';

const at = vi.hoisted(() => ({
  mode: 'server' as 'server' | 'local',
  files: null as unknown as PhotoFiles,
  user: 'u1' as string | null,
  createGoalPhoto: vi.fn(),
  request: vi.fn(),
}));
vi.mock('@/lib/mode', () => ({ storedMode: () => ({ kind: at.mode }) }));
vi.mock('@/lib/server', () => ({ serverUrl: () => 'https://w.example' }));
vi.mock('@/lib/api', async (original) => ({
  ...(await original<typeof import('@/lib/api')>()),
  request: at.request,
}));
vi.mock('@/lib/store', () => ({
  currentStore: () => ({ createGoalPhoto: at.createGoalPhoto }),
  openLocalFiles: async () => at.files,
  openServerFiles: async () => at.files,
  openServer: async () => ({
    copy: async () => (at.user === null ? null : { userId: at.user }),
  }),
}));

// jsdom draws nothing: a canvas here records its size and answers a blob of
// the size `sizeOf` says.
let image: { width: number; height: number; close: () => void };
let encoded: { width: number; height: number; quality: number }[];
let sizeOf: (width: number, quality: number) => number;
const decode = vi.fn();

beforeEach(() => {
  at.mode = 'server';
  at.files = memoryPhotoFiles();
  at.user = 'u1';
  at.createGoalPhoto.mockReset().mockResolvedValue(undefined);
  at.request.mockReset();
  image = { width: 4000, height: 3000, close: vi.fn() };
  encoded = [];
  sizeOf = () => 3;
  decode.mockReset().mockImplementation(async () => image);
  vi.stubGlobal('createImageBitmap', decode);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    fillRect: () => undefined,
    drawImage: () => undefined,
  } as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
    this: HTMLCanvasElement,
    done,
    type,
    quality = 1,
  ) {
    encoded.push({ width: this.width, height: this.height, quality });
    done(new Blob(['x'.repeat(sizeOf(this.width, quality))], { type }));
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const file = new Blob(['photo']);

describe('shrink', () => {
  it('makes the longest side 1600, turned as EXIF says', async () => {
    const blob = await shrink(file);
    expect(blob.type).toBe('image/jpeg');
    expect(encoded).toEqual([{ width: 1600, height: 1200, quality: 0.85 }]);
    expect(decode).toHaveBeenCalledWith(file, {
      imageOrientation: 'from-image',
    });
    expect(image.close).toHaveBeenCalled();
  });
  it('leaves a small image at its size', async () => {
    image = { ...image, width: 300, height: 800 };
    await shrink(file);
    expect(encoded[0]).toMatchObject({ width: 300, height: 800 });
  });
  it('lowers the quality until it fits, then the size', async () => {
    sizeOf = (_, quality) => (quality > 0.7 ? 500_001 : 500_000);
    expect((await shrink(file)).size).toBe(500_000);
    expect(encoded.map((one) => one.quality)).toEqual([0.85, 0.75, 0.65]);
    sizeOf = (width) => (width > 1200 ? 500_001 : 1);
    await shrink(file);
    expect(encoded.at(-1)).toMatchObject({ width: 1200, height: 900 });
  });
  it('says so when the file is no image', async () => {
    decode.mockRejectedValue(new DOMException('no', 'InvalidStateError'));
    await expect(shrink(file)).rejects.toThrow(/could not be opened/);
  });
});

describe('add', () => {
  it('saves the bytes before the row', async () => {
    at.createGoalPhoto.mockImplementation(async (_, { id }) => {
      expect(await at.files.get(id)).toBe(btoa('xxx'));
    });
    await currentPhotos().add('g', file);
    expect(at.createGoalPhoto).toHaveBeenCalledWith('g', {
      id: expect.stringMatching(/^[\da-f-]{36}$/),
    });
  });
  it('adds nothing when the file is no image, and passes a refusal on', async () => {
    decode.mockRejectedValueOnce(new Error('no'));
    await expect(currentPhotos().add('g', file)).rejects.toThrow();
    expect(at.createGoalPhoto).not.toHaveBeenCalled();
    const full = new ApiError(409, { detail: 'Goal already has 10 photos' });
    at.createGoalPhoto.mockRejectedValue(full);
    await expect(currentPhotos().add('g', file)).rejects.toBe(full);
  });
});

describe('src', () => {
  it('fetches a photo once and keeps it', async () => {
    at.request.mockResolvedValue({ data: 'QQ==' });
    const photos = currentPhotos();
    const url = 'data:image/jpeg;base64,QQ==';
    expect(
      await Promise.all([photos.src('g/1', 'p'), photos.src('g/1', 'p')]),
    ).toEqual([url, url]);
    expect(await photos.src('g/1', 'p')).toBe(url);
    expect(at.request).toHaveBeenCalledTimes(1);
    expect(at.request).toHaveBeenCalledWith('/goals/g%2F1/photos/p');
  });
  it('is null offline, and asks again later', async () => {
    at.request.mockRejectedValueOnce(new Unreachable('down'));
    expect(await currentPhotos().src('g', 'p')).toBeNull();
    at.request.mockResolvedValue({ data: 'QQ==' });
    expect(await currentPhotos().src('g', 'p')).not.toBeNull();
  });
  it('passes on what the server refuses', async () => {
    const gone = new ApiError(404, { detail: 'Photo not found' });
    at.request.mockRejectedValue(gone);
    await expect(currentPhotos().src('g', 'p')).rejects.toBe(gone);
  });
  it('keeps nothing for someone who signed out meanwhile', async () => {
    at.request.mockImplementation(async () => {
      at.user = null;
      return { data: 'QQ==' };
    });
    await currentPhotos().src('g', 'p');
    expect(await at.files.get('p')).toBeNull();
  });
  it('asks no server in local mode', async () => {
    at.mode = 'local';
    expect(await currentPhotos().src('g', 'p')).toBeNull();
    await at.files.put('p', 'QQ==');
    expect(await currentPhotos().src('g', 'p')).toMatch(/QQ==$/);
    expect(at.request).not.toHaveBeenCalled();
  });
});
