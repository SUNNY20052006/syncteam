import * as Y from 'yjs';
import { z } from 'zod';
import {
  addObject,
  boardBounds,
  imageIdSchema,
  readObjects,
  validateDocument,
  LOCAL_ORIGIN,
  MAX_OBJECTS,
  OBJECT_KINDS,
  brushStyleSchema,
  type CanvasObject,
} from '@syncteam/shared';
import { apiBlob } from './api';
import { boardImageUrls, uploadCanvasImage } from './canvas-images';
import { exportSvg } from './svg';
import { measureLabel } from './text-layout';

const number = z.number().min(-1e7).max(1e7);
const id = z.string().min(1).max(64);
const anchor = z.enum(['top', 'right', 'bottom', 'left']);
const color = z.string().regex(/^#[0-9a-f]{3,8}$/i);
const canvasBackup = z.object({
  format: z.literal('syncteam'),
  version: z.literal(1),
  objects: z
    .array(
      z.object({
        id,
        type: z.enum(OBJECT_KINDS),
        x: number,
        y: number,
        w: number,
        h: number,
        rotation: number.optional(),
        fill: color.optional(),
        textColor: color.optional(),
        stroke: color.optional(),
        strokeWidth: z.number().min(0).max(100).optional(),
        opacity: z.number().min(0).max(1).optional(),
        text: z.string().max(20000).optional(),
        textRuns: z
          .array(
            z.object({
              text: z.string().max(20000),
              bold: z.boolean().optional(),
              italic: z.boolean().optional(),
              fontSize: z.number().min(1).max(200).optional(),
              color: color.optional(),
            }),
          )
          .max(20000)
          .refine((r) => r.reduce((n, v) => n + v.text.length, 0) <= 20000)
          .optional(),
        fontSize: z.number().min(1).max(200).optional(),
        bold: z.boolean().optional(),
        italic: z.boolean().optional(),
        align: z.enum(['left', 'center', 'right']).optional(),
        points: z
          .array(number)
          .max(40000)
          .refine((v) => v.length % 2 === 0)
          .optional(),
        brush: brushStyleSchema.optional(),
        fromId: id.optional(),
        toId: id.optional(),
        fromAnchor: anchor.optional(),
        toAnchor: anchor.optional(),
        routing: z.enum(['straight', 'elbow', 'curved']).optional(),
        groupId: id.optional(),
        imageId: imageIdSchema.optional(),
      }),
    )
    .max(MAX_OBJECTS),
  images: z
    .record(
      imageIdSchema,
      z
        .string()
        .max(8_400_000)
        .regex(/^data:image\/png;base64,[a-z0-9+/]+=*$/i),
    )
    .optional(),
});

export function parseClipboardObjects(value: string) {
  if (value.length > 32 * 1024 * 1024) throw new Error('Clipboard content is too large.');
  let data;
  try {
    data = JSON.parse(value);
  } catch {
    return undefined;
  }
  if (data?.format !== 'syncteam-clipboard') return undefined;
  const parsed = canvasBackup.safeParse({ ...data, format: 'syncteam', version: 1 });
  if (!parsed.success) throw new Error('This clipboard contains unsupported canvas objects.');
  return {
    objects: parsed.data.objects as CanvasObject[],
    source:
      typeof data.boardId === 'string' && data.boardId.length <= 64
        ? (data.boardId as string)
        : undefined,
  };
}

export async function canvasRaster(objects: CanvasObject[], boardId: string, userId: string) {
  const { w, h } = boardBounds(objects);
  const ratio = Math.min(
    2,
    4096 / Math.max(w + 80, h + 80),
    Math.sqrt(16_000_000 / ((w + 80) * (h + 80))),
  );
  const width = Math.max(1, Math.round((w + 80) * ratio)),
    height = Math.max(1, Math.round((h + 80) * ratio));
  const images = await boardImageUrls(boardId, userId, objects);
  const svg = exportSvg(objects, measureLabel, images, { width, height });
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#faf9f6';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function canvasPng(objects: CanvasObject[], boardId: string, userId: string) {
  const canvas = await canvasRaster(objects, boardId, userId);
  const png = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  if (!png) throw new Error('Could not create the PNG image.');
  return png;
}

export async function importCanvasBackup(
  file: File,
  boardId: string,
  userId: string,
  existingCount: number,
) {
  if (file.size > 32 * 1024 * 1024) throw new Error('Choose a SyncTeam JSON backup under 32 MB.');
  const backup = canvasBackup.safeParse(JSON.parse(await file.text()));
  if (!backup.success) throw new Error('This is not a supported SyncTeam JSON backup.');
  const { objects, images } = backup.data;
  if (objects.length + existingCount > MAX_OBJECTS)
    throw new Error('This import would exceed the canvas object limit.');
  if (new Set(objects.map((o) => o.id)).size !== objects.length)
    throw new Error('The backup has duplicate object IDs.');
  const ids = new Map(objects.map((o) => [o.id, crypto.randomUUID()]));
  const groups = new Map<string, string>();
  const assetIds = new Map<string, string>();
  const scratch = new Y.Doc();
  try {
    for (const o of objects) {
      if (o.groupId && !groups.has(o.groupId)) groups.set(o.groupId, crypto.randomUUID());
      addObject(scratch, {
        ...o,
        id: ids.get(o.id)!,
        fromId: o.fromId ? ids.get(o.fromId) : undefined,
        toId: o.toId ? ids.get(o.toId) : undefined,
        groupId: o.groupId ? groups.get(o.groupId) : undefined,
      });
    }
    validateDocument(scratch);
    const imported = readObjects(scratch);
    for (const o of imported) {
      if (o.type !== 'image' || !o.imageId || assetIds.has(o.imageId)) continue;
      const data = images?.[o.imageId];
      if (data) {
        const binary = atob(data.slice(data.indexOf(',') + 1));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        const asset = await uploadCanvasImage(
          boardId,
          userId,
          new Blob([bytes], { type: 'image/png' }),
        );
        assetIds.set(o.imageId, asset.imageId);
      } else {
        await apiBlob(`/boards/${boardId}/images/${o.imageId}`);
        assetIds.set(o.imageId, o.imageId);
      }
    }
    return imported.map((o) =>
      o.imageId ? { ...o, imageId: assetIds.get(o.imageId) ?? o.imageId } : o,
    );
  } finally {
    scratch.destroy();
  }
}

export async function canvasPdf(objects: CanvasObject[], boardId: string, userId: string) {
  const { PDFDocument } = await import('pdf-lib');
  const { w, h } = boardBounds(objects);
  const ratio = Math.min(3, 2400 / Math.max(w + 80, h + 80));
  const width = Math.max(1, Math.round((w + 80) * ratio));
  const height = Math.max(1, Math.round((h + 80) * ratio));
  const images = await boardImageUrls(boardId, userId, objects);
  const svg = exportSvg(objects, measureLabel, images, { width, height });
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#faf9f6';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0);
    const jpeg = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.94),
    );
    if (!jpeg) throw new Error('Could not create the PDF image.');
    const pdf = await PDFDocument.create();
    const page = pdf.addPage(width >= height ? [842, 595] : [595, 842]);
    const content = await pdf.embedJpg(await jpeg.arrayBuffer());
    const scale = Math.min((page.getWidth() - 48) / width, (page.getHeight() - 48) / height);
    page.drawImage(content, {
      x: (page.getWidth() - width * scale) / 2,
      y: (page.getHeight() - height * scale) / 2,
      width: width * scale,
      height: height * scale,
    });
    return new Blob([new Uint8Array(await pdf.save())], { type: 'application/pdf' });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function appendCanvasBackup(doc: Y.Doc, objects: CanvasObject[]) {
  const candidate = new Y.Doc();
  try {
    Y.applyUpdateV2(candidate, Y.encodeStateAsUpdateV2(doc));
    for (const object of objects) addObject(candidate, object);
    validateDocument(candidate);
  } finally {
    candidate.destroy();
  }
  doc.transact(() => {
    for (const object of objects) addObject(doc, object);
  }, LOCAL_ORIGIN);
}
