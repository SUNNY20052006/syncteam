import { MAX_IMAGE_BYTES, MAX_IMAGE_DIMENSION, type CanvasObject } from '@syncteam/shared';
import { useEffect, useState } from 'react';
import { api, apiBlob, ApiError } from './api';
import { queueAction, flushActions, pendingAction } from './offline-actions';

export type CanvasImageAsset = { imageId: string; width: number; height: number };
const imagePath = (boardId: string, imageId: string) => `/boards/${boardId}/images/${imageId}`;
const imageIds = (objects: CanvasObject[]) => [
  ...new Set(objects.flatMap((o) => (o.type === 'image' && o.imageId ? [o.imageId] : []))),
];
const imageCache = async (userId: string) =>
  globalThis.caches?.open(`syncteam-images:${userId}`).catch(() => undefined);

export async function normalizeImage(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
    throw new Error('Choose a PNG, JPEG, or WebP image.');
  if (file.size > 20 * 1024 * 1024) throw new Error('Choose an image under 20 MB.');
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('This image could not be opened.');
  });
  try {
    const scale = Math.min(
      1,
      MAX_IMAGE_DIMENSION / Math.max(bitmap.width, bitmap.height),
      Math.sqrt(1_350_000 / (bitmap.width * bitmap.height)),
    );
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!png || png.size > MAX_IMAGE_BYTES) throw new Error('This image is too large to upload.');
    return png;
  } finally {
    bitmap.close();
  }
}

export async function uploadCanvasImage(boardId: string, userId: string, png: Blob) {
  const bytes = await png.slice(0, 24).arrayBuffer(),
    view = new DataView(bytes);
  const asset = {
    imageId: crypto.randomUUID(),
    width: view.getUint32(16),
    height: view.getUint32(20),
  };
  await queueAction(userId, { id: asset.imageId, boardId, kind: 'image', blob: png });
  const cache = await imageCache(userId);
  await cache
    ?.put(`/api/v1${imagePath(boardId, asset.imageId)}`, new Response(png))
    .catch(() => {});
  void flushActions(userId).catch(() => {});
  return asset;
}

export async function getCanvasImage(boardId: string, userId: string, imageId: string) {
  const path = imagePath(boardId, imageId);
  const cache = await imageCache(userId);
  const cached = await cache?.match(`/api/v1${path}`).catch(() => undefined);
  if (cached) {
    const blob = await cached.blob();
    if (navigator.onLine !== false)
      void api(`${path}/retain`, { method: 'POST' })
        .catch(async (error) => {
          // An unpublished upload may have expired during a long offline period.
          // Restore our durable local bytes through the normal immutable outbox.
          if (error instanceof ApiError && error.status === 404) {
            await queueAction(userId, { id: imageId, boardId, kind: 'image', blob });
            await flushActions(userId);
          }
        })
        .catch(() => {});
    return blob;
  }
  const pending = await pendingAction(userId, imageId).catch(() => undefined);
  if (pending?.boardId === boardId && pending.blob) return pending.blob;
  const png = await apiBlob(path);
  await cache?.put(`/api/v1${path}`, new Response(png)).catch(() => {});
  return png;
}

export async function imageDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function boardImageUrls(boardId: string, userId: string, objects: CanvasObject[]) {
  const ids = imageIds(objects);
  const urls = new Map<string, string>();
  await Promise.all(
    ids.map(async (id) => {
      try {
        urls.set(id, await imageDataUrl(await getCanvasImage(boardId, userId, id)));
      } catch {
        /* A missing asset retains its placeholder in the preview or export. */
      }
    }),
  );
  return urls;
}

export function useCanvasImages(boardId: string, userId: string, objects: CanvasObject[]) {
  const key = JSON.stringify(imageIds(objects).sort());
  const [images, setImages] = useState<Map<string, HTMLImageElement>>(() => new Map());
  useEffect(() => {
    let active = true;
    const ids = JSON.parse(key) as string[];
    const wanted = new Set(ids);
    const loaded = new Set([...images.keys()].filter((id) => wanted.has(id))),
      inFlight = new Set<string>(),
      retryAt = new Map<string, number>(),
      attempts = new Map<string, number>();
    setImages((prev) => new Map([...prev].filter(([id]) => wanted.has(id))));
    const load = () => {
      for (const id of ids) {
        if (
          loaded.has(id) ||
          inFlight.has(id) ||
          (retryAt.get(id) ?? 0) > Date.now() ||
          inFlight.size >= 4
        )
          continue;
        inFlight.add(id);
        void getCanvasImage(boardId, userId, id)
          .then(async (blob) => {
            const url = URL.createObjectURL(blob);
            try {
              const image = new Image();
              image.src = url;
              await image.decode();
              if (active) {
                loaded.add(id);
                setImages((prev) => new Map(prev).set(id, image));
              }
            } finally {
              URL.revokeObjectURL(url);
            }
          })
          .catch(() => {
            const n = (attempts.get(id) ?? 0) + 1;
            attempts.set(id, n);
            retryAt.set(id, Date.now() + Math.min(30000, 500 * 2 ** Math.min(6, n)));
          })
          .finally(() => inFlight.delete(id));
      }
    };
    load();
    const timer = setInterval(load, 1000),
      online = () => {
        retryAt.clear();
        loaded.clear();
        load();
      };
    window.addEventListener('online', online);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('online', online);
    };
  }, [boardId, userId, key]);
  return images;
}
