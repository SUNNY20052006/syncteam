import { z } from 'zod';
import { BRUSH_KINDS } from './brushes';

export const PREVIEW_CAPABILITY = 'preview-v1';
export const PREVIEW_MAX_BYTES = 2048;
const sequence = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
export const previewPoseSchema = z
  .object({
    id: z.string().min(1).max(64),
    x: z.number().min(-1e8).max(1e8),
    y: z.number().min(-1e8).max(1e8),
    w: z.number().min(-1e6).max(1e6),
    h: z.number().min(-1e6).max(1e6),
    rotation: z.number().min(-36000).max(36000),
  })
  .strict();
export const previewSampleSchema = z
  .object({
    type: z.literal('preview'),
    v: z.literal(1),
    gesture: sequence,
    sample: sequence,
    phase: z.enum(['start', 'move', 'end']),
    tool: z.enum(['translate', 'transform']),
    poses: z
      .array(previewPoseSchema)
      .min(1)
      .max(16)
      .refine((a) => new Set(a.map((p) => p.id)).size === a.length),
  })
  .strict();
export const coverageSchema = z.object({ gesture: sequence, sample: sequence }).strict();
export const previewControlSchema = z.discriminatedUnion('type', [
  z
    .object({ type: z.literal('preview-enable'), v: z.literal(1), ink: z.literal(true).optional() })
    .strict(),
  z
    .object({
      type: z.literal('covers'),
      v: z.literal(1),
      messageId: sequence,
      coverage: coverageSchema,
    })
    .strict(),
  z.object({ type: z.literal('preview-cancel'), v: z.literal(1), gesture: sequence }).strict(),
]);
export type PreviewPose = z.infer<typeof previewPoseSchema>;
export type PreviewSample = z.infer<typeof previewSampleSchema>;
export type PreviewCoverage = z.infer<typeof coverageSchema>;
export type RemotePreview = PreviewSample & { source: string; epoch: number; generation: number };
export const INK_PREVIEW_CAPABILITY = 'ink-preview-v1';
export const INK_FRAME_POINTS = 32;
export const INK_STREAM_POINTS = 4096;
const inkSample = {
  v: z.literal(1),
  gesture: sequence,
  points: z.array(z.number().min(-1e8).max(1e8)).max(2 * INK_FRAME_POINTS),
};
const inkStartSchema = z
  .object({
    ...inkSample,
    type: z.literal('ink-start'),
    id: z.uuid(),
    stroke: z.string().regex(/^#[\da-f]{6}([\da-f]{2})?$/i),
    strokeWidth: z.number().min(0).max(100),
    opacity: z.number().min(0).max(1),
    brush: z.enum(BRUSH_KINDS),
  })
  .strict();
const inkPointsSchema = z
  .object({
    ...inkSample,
    type: z.literal('ink-points'),
    offset: z.number().int().min(1).max(INK_STREAM_POINTS),
    end: z.boolean(),
  })
  .strict();
export const inkPreviewSchema = z.discriminatedUnion('type', [inkStartSchema, inkPointsSchema]);
const remoteInkFields = {
  source: z.string().min(1).max(64),
  epoch: sequence,
  generation: sequence,
};
export const remoteInkPreviewSchema = z.discriminatedUnion('type', [
  inkStartSchema.extend(remoteInkFields),
  inkPointsSchema.extend(remoteInkFields),
]);
export type InkPreview = z.infer<typeof inkPreviewSchema>;
export const remotePreviewSchema = previewSampleSchema
  .extend({
    source: z.string().min(1).max(64),
    epoch: sequence,
    generation: sequence,
  })
  .strict();
export function samePreviewPose(a: PreviewPose, b: PreviewPose) {
  return (
    a.id === b.id &&
    a.x === b.x &&
    a.y === b.y &&
    a.w === b.w &&
    a.h === b.h &&
    a.rotation === b.rotation
  );
}

export function blendPreviewPose(a: PreviewPose, b: PreviewPose, progress: number): PreviewPose {
  const u = Math.max(0, Math.min(1, progress));
  const angle = ((((b.rotation - a.rotation + 540) % 360) + 360) % 360) - 180;
  return {
    id: b.id,
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    w: a.w + (b.w - a.w) * u,
    h: a.h + (b.h - a.h) * u,
    rotation: u >= 1 ? b.rotation : a.rotation + angle * u,
  };
}
