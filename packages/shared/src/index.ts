import * as Y from 'yjs';
import { z } from 'zod';
export * from './preview';
export * from './brushes';
export * from './playful';
export * from './destinations';
export * from './game-policy';
export * from './erasing';
import { brushStyleSchema, brushStrokePadding, type BrushStyle } from './brushes';
import { clearChoices, recordChoice, validateChoices } from './field-conflicts';
export { CONFLICT_FIELDS, fieldConflicts } from './field-conflicts';
export type Role = 'owner' | 'editor' | 'viewer';
export type Anchor = 'top' | 'right' | 'bottom' | 'left';
export const BOARD_CARD_COLORS = Object.freeze([
  '#ffdc58',
  '#7edcb5',
  '#f5a1d0',
  '#a4ccef',
  '#f6bd78',
  '#b6dca2',
  '#f2c5ad',
  '#abd8d1',
  '#d9d19b',
  '#f4c0c5',
  '#b7d7ec',
  '#e8dcae',
] as const);
export const OBJECT_KINDS = Object.freeze([
  'rectangle',
  'rounded',
  'ellipse',
  'diamond',
  'triangle',
  'text',
  'sticky',
  'image',
  'pen',
  'line',
  'arrow',
  'connector',
  'terminal',
  'database',
  'document',
  'input',
] as const);
export type ObjectKind = (typeof OBJECT_KINDS)[number];
const objectKinds = new Set(OBJECT_KINDS);
export interface CanvasObject {
  id: string;
  type: ObjectKind;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  fill: string;
  textColor?: string;
  stroke: string;
  strokeWidth: number;
  opacity: number;
  text: string;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  align: 'left' | 'center' | 'right';
  points: number[];
  brush?: BrushStyle;
  fromId?: string;
  toId?: string;
  fromAnchor?: Anchor;
  toAnchor?: Anchor;
  routing?: 'straight' | 'elbow' | 'curved';
  groupId?: string;
  imageId?: string;
  textRuns?: TextRun[];
  erasures?: Record<string, number[]>;
}
export type TextStyle = { bold?: boolean; italic?: boolean; fontSize?: number; color?: string };
export type TextRun = TextStyle & { text: string };
export function materializeObject(object: Y.Map<any>, id: string): CanvasObject {
  const text = object.get('text') as Y.Text;
  const runs = text
    .toDelta()
    .filter((d: any) => typeof d.insert === 'string')
    .map((d: any) => ({ text: d.insert, ...d.attributes }));
  const data = object.toJSON();
  const erasures: Record<string, number[]> = {};
  for (const key of Object.keys(data))
    if (key.startsWith('erase:')) {
      erasures[key.slice(6)] = data[key];
      delete data[key];
    }
  return {
    ...data,
    ...(Object.keys(erasures).length ? { erasures } : {}),
    id,
    ...(runs.some((r: any) => Object.keys(r).length > 1) ? { textRuns: runs } : {}),
  } as CanvasObject;
}
export const imageIdSchema = z.uuid();
export const MAX_IMAGE_DIMENSION = 1600;
export const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
export const MAX_BOARD_IMAGE_IDENTITIES = 10000;
export type EdgeEndpoint = { x: number; y: number; target?: { id: string; anchor: Anchor } };
export function isEdge(type: string): type is 'line' | 'arrow' | 'connector' {
  return type === 'line' || type === 'arrow' || type === 'connector';
}
export interface Presence {
  userId: string;
  name: string;
  color: string;
  clientId: string;
  cursor?: { x: number; y: number };
  selection: string[];
  editing?: string;
  viewport?: { x: number; y: number; scale: number };
  mark?: { kind: 'highlighter' | 'laser'; points: number[]; until: number };
}
export const LOCAL_ORIGIN = 'local-user';
export const REMOTE_ORIGIN = 'remote-provider';
export const MAX_FRAME = 512 * 1024;
export const MAX_DOCUMENT = 16 * 1024 * 1024;
export const MAX_OBJECTS = 10000;
export const Frame = { Vector: 0, Update: 1, Ack: 2, Chunk: 3, OfflineUpdate: 4 } as const;
export function frame(kind: number, payload: Uint8Array = new Uint8Array(), id = 0): Uint8Array {
  const result = new Uint8Array(payload.length + 5);
  result[0] = kind;
  new DataView(result.buffer).setUint32(1, id);
  result.set(payload, 5);
  return result;
}
export function parseFrame(input: Uint8Array) {
  if (input.length < 5 || input.length > MAX_FRAME) throw new Error('Invalid frame size');
  const kind = input[0];
  if (kind > Frame.OfflineUpdate) throw new Error('Unknown frame type');
  return {
    kind,
    id: new DataView(input.buffer, input.byteOffset, input.byteLength).getUint32(1),
    payload: input.subarray(5),
  };
}
export function frames(kind: number, payload: Uint8Array, id = 0): Uint8Array[] {
  if (payload.byteLength + 5 <= MAX_FRAME) return [frame(kind, payload, id)];
  if (payload.byteLength > MAX_DOCUMENT) throw new Error('Update is too large');
  const chunks: Uint8Array[] = [],
    size = MAX_FRAME - 14;
  for (let offset = 0; offset < payload.length; offset += size) {
    const data = payload.subarray(offset, offset + size),
      part = new Uint8Array(data.length + 9);
    part[0] = kind;
    const view = new DataView(part.buffer);
    view.setUint32(1, payload.length);
    view.setUint32(5, offset);
    part.set(data, 9);
    chunks.push(frame(Frame.Chunk, part, id));
  }
  return chunks;
}
export class FrameAssembler {
  private partial?: { id: number; kind: number; data: Uint8Array; received: number };
  reset() {
    this.partial = undefined;
  }
  accept(input: Uint8Array): ReturnType<typeof parseFrame> | undefined {
    const message = parseFrame(input);
    if (message.kind !== Frame.Chunk) {
      if (this.partial) throw new Error('Interrupted chunk stream');
      return message;
    }
    if (message.payload.length < 10) throw new Error('Invalid chunk');
    const view = new DataView(
        message.payload.buffer,
        message.payload.byteOffset,
        message.payload.byteLength,
      ),
      kind = message.payload[0],
      total = view.getUint32(1),
      offset = view.getUint32(5),
      data = message.payload.subarray(9);
    if (
      (kind > Frame.Update && kind !== Frame.OfflineUpdate) ||
      total > MAX_DOCUMENT ||
      total <= MAX_FRAME - 5
    )
      throw new Error('Invalid chunk header');
    if (!this.partial) {
      if (offset !== 0) throw new Error('Missing first chunk');
      this.partial = { id: message.id, kind, data: new Uint8Array(total), received: 0 };
    }
    const part = this.partial;
    if (
      part.id !== message.id ||
      part.kind !== kind ||
      part.data.length !== total ||
      part.received !== offset ||
      offset + data.length > total
    )
      throw new Error('Invalid chunk order');
    part.data.set(data, offset);
    part.received += data.length;
    if (part.received < total) return;
    this.partial = undefined;
    return { kind, id: part.id, payload: part.data };
  }
}
export const presenceSchema = z.object({
  type: z.literal('awareness'),
  cursor: z.object({ x: z.number().finite(), y: z.number().finite() }).optional(),
  selection: z.array(z.string().max(64)).max(100),
  editing: z.string().min(1).max(64).optional(),
  viewport: z
    .object({
      x: z.number().min(-1e8).max(1e8),
      y: z.number().min(-1e8).max(1e8),
      scale: z.number().min(0.1).max(4),
    })
    .optional(),
  mark: z
    .object({
      kind: z.enum(['highlighter', 'laser']),
      points: z
        .array(z.number().min(-1e8).max(1e8))
        .min(2)
        .max(192)
        .refine((values) => values.length % 2 === 0),
    })
    .optional(),
});
export function objectsMap(doc: Y.Doc): Y.Map<Y.Map<any>> {
  return doc.getMap('objects');
}
export function readObjects(doc: Y.Doc): CanvasObject[] {
  const map = objectsMap(doc);
  const seen = new Set<string>();
  const result: CanvasObject[] = [];
  const append = (id: string) => {
    if (seen.has(id) || !map.has(id)) return;
    seen.add(id);
    result.push(materializeObject(map.get(id)!, id));
  };
  doc.getArray<string>('order').forEach(append);
  map.forEach((_object, id) => append(id));
  return result;
}
/** Move each selected run across one neighbouring layer, preserving its internal order. */
export function moveObjectsOneLayer(doc: Y.Doc, selected: ReadonlySet<string>, forward: boolean) {
  if (!selected.size) return false;
  const order = doc.getArray<string>('order');
  const before = order.toArray();
  const objects = objectsMap(doc);
  // Match the visible stack, including legacy objects and duplicate IDs left by concurrent moves.
  const next = [...new Set([...before, ...objects.keys()])].filter((id) => objects.has(id));
  const step = forward ? -1 : 1;
  let moved = false;
  for (let i = forward ? next.length - 2 : 1; i >= 0 && i < next.length; i += step) {
    const neighbour = i - step;
    if (selected.has(next[i]) && !selected.has(next[neighbour])) {
      [next[i], next[neighbour]] = [next[neighbour], next[i]];
      moved = true;
    }
  }
  if (!moved) return false;
  // Leave the unchanged prefix/suffix in Yjs so unrelated layers retain their existing entries.
  let start = 0,
    end = before.length,
    nextEnd = next.length;
  while (start < end && before[start] === next[start]) start++;
  while (end > start && nextEnd > start && before[end - 1] === next[nextEnd - 1]) {
    end--;
    nextEnd--;
  }
  doc.transact(() => {
    if (end > start) order.delete(start, end - start);
    order.insert(start, next.slice(start, nextEnd));
  }, LOCAL_ORIGIN);
  return true;
}
export function readSnapshotObjects(state: Uint8Array) {
  const snapshot = new Y.Doc();
  try {
    Y.applyUpdateV2(snapshot, state);
    return readObjects(snapshot);
  } finally {
    snapshot.destroy();
  }
}
export async function replayDocument(updates: AsyncIterable<Uint8Array>) {
  const doc = new Y.Doc();
  try {
    for await (const update of updates) Y.applyUpdateV2(doc, update);
    return doc;
  } catch (error) {
    doc.destroy();
    throw error;
  }
}
export function addObject(
  doc: Y.Doc,
  data: Partial<CanvasObject> & Pick<CanvasObject, 'id' | 'type' | 'x' | 'y'>,
) {
  doc.transact(() => {
    const object = new Y.Map<any>();
    const defaults = {
      w: 180,
      h: 100,
      rotation: 0,
      fill: '#7edcb5',
      stroke: '#171715',
      strokeWidth: 1.5,
      opacity: 1,
      fontSize: 18,
      bold: false,
      italic: false,
      align: 'center',
      points: [],
      ...data,
    };
    for (const [key, value] of Object.entries(defaults)) {
      if (key === 'erasures') {
        for (const [id, path] of Object.entries(value as Record<string, number[]>))
          object.set('erase:' + id, path);
        continue;
      }
      if (key !== 'text' && key !== 'textRuns' && value !== undefined)
        object.set(
          key,
          key === 'erasures'
            ? new Y.Map(Object.entries(value as Record<string, number[]>))
            : key === 'points' && data.type === 'pen'
              ? Y.Array.from(value as number[])
              : value,
        );
    }
    object.set('text', new Y.Text(data.text ?? ''));
    objectsMap(doc).set(data.id, object);
    if (data.textRuns?.length) {
      const text = object.get('text') as Y.Text;
      text.delete(0, text.length);
      text.applyDelta(
        data.textRuns.map(({ text: insert, ...attributes }) => ({ insert, attributes })),
      );
    }
    doc.getArray<string>('order').push([data.id]);
  }, LOCAL_ORIGIN);
}
export function patchObject(doc: Y.Doc, id: string, patch: Partial<CanvasObject>) {
  doc.transact(() => {
    const object = objectsMap(doc).get(id);
    if (!object) return;
    for (const [key, value] of Object.entries(patch)) {
      if (key === 'erasures') {
        const next = value as Record<string, number[]>;
        for (const field of object.keys())
          if (field.startsWith('erase:') && !next[field.slice(6)]) object.delete(field);
        for (const [id, path] of Object.entries(next)) object.set('erase:' + id, path);
        continue;
      }
      if (key !== 'text' && key !== 'textRuns' && key !== 'id' && value !== undefined) {
        const previous = object.get(key);
        if (key === 'points' && previous instanceof Y.Array && Array.isArray(value)) {
          const before = previous.toArray();
          let start = 0,
            end = 0;
          while (start < before.length && start < value.length && before[start] === value[start])
            start++;
          while (
            end < before.length - start &&
            end < value.length - start &&
            before[before.length - 1 - end] === value[value.length - 1 - end]
          )
            end++;
          if (before.length - start - end) previous.delete(start, before.length - start - end);
          if (value.length - start - end)
            previous.insert(start, value.slice(start, value.length - end));
          continue;
        }
        recordChoice(doc, id, key, value, previous);
        if (!Object.is(previous, value)) object.set(key, value);
        if (['bold', 'italic', 'fontSize', 'textColor'].includes(key)) {
          const text = object.get('text') as Y.Text;
          text.format(0, text.length, { [key === 'textColor' ? 'color' : key]: null });
        }
      }
    }
  }, LOCAL_ORIGIN);
}
export function appendPenPoints(doc: Y.Doc, id: string, points: number[]) {
  doc.transact(() => {
    const object = objectsMap(doc).get(id);
    if (!object || object.get('type') !== 'pen') return;
    let stored = object.get('points');
    if (!(stored instanceof Y.Array)) {
      stored = Y.Array.from(stored as number[]);
      object.set('points', stored);
    }
    stored.push(points);
  }, LOCAL_ORIGIN);
}
export function formatText(
  doc: Y.Doc,
  id: string,
  start: number,
  length: number,
  style: TextStyle,
) {
  const text = objectsMap(doc).get(id)?.get('text') as Y.Text | undefined;
  if (!text || start < 0 || length < 1 || start + length > text.length) return;
  doc.transact(() => text.format(start, length, style), LOCAL_ORIGIN);
}
export function setObjectGroup(doc: Y.Doc, ids: string[], groupId?: string) {
  doc.transact(() => {
    for (const id of ids) {
      const object = objectsMap(doc).get(id);
      if (groupId) object?.set('groupId', groupId);
      else object?.delete('groupId');
    }
  }, LOCAL_ORIGIN);
}
export function restoreCanvasObjects(doc: Y.Doc, snapshot: CanvasObject[]) {
  const keep = new Set(snapshot.map((o) => o.id));
  const objects = objectsMap(doc);
  const order = doc.getArray<string>('order');
  doc.transact(() => {
    deleteObjects(
      doc,
      [...objects.keys()].filter((id) => !keep.has(id)),
    );
    for (const object of snapshot) {
      const stored = objects.get(object.id);
      if (!stored) {
        addObject(doc, object);
        continue;
      }
      for (const key of [
        'textColor',
        'fromId',
        'toId',
        'fromAnchor',
        'toAnchor',
        'routing',
        'groupId',
        'imageId',
      ] as const)
        if (object[key] === undefined) stored.delete(key);
      for (const field of stored.keys())
        if (field.startsWith('erase:') && !object.erasures?.[field.slice(6)]) stored.delete(field);
      patchObject(doc, object.id, object);
      editText(doc, object.id, object.text);
      const text = stored.get('text') as Y.Text;
      text.format(0, text.length, { bold: null, italic: null, fontSize: null, color: null });
      if (object.textRuns) {
        let at = 0;
        for (const { text: part, ...attributes } of object.textRuns) {
          text.format(at, part.length, attributes);
          at += part.length;
        }
      }
      clearChoices(doc, object.id);
    }
    order.delete(0, order.length);
    order.push(snapshot.map((o) => o.id));
  }, LOCAL_ORIGIN);
}
// Apply a minimal character splice. Replacing an entire Y.Text would lose concurrent edits.
export function editText(doc: Y.Doc, id: string, next: string) {
  const text = objectsMap(doc).get(id)?.get('text') as Y.Text | undefined;
  if (!text) return;
  const current = text.toString();
  let start = 0;
  while (start < current.length && start < next.length && current[start] === next[start]) start++;
  let end = 0;
  while (
    end < current.length - start &&
    end < next.length - start &&
    current[current.length - 1 - end] === next[next.length - 1 - end]
  )
    end++;
  doc.transact(() => {
    const remove = current.length - start - end;
    if (remove) text.delete(start, remove);
    const insert = next.slice(start, next.length - end);
    if (insert) text.insert(start, insert);
  }, LOCAL_ORIGIN);
}
export function anchorPoint(
  object: Pick<CanvasObject, 'x' | 'y' | 'w' | 'h' | 'rotation'> & { type?: ObjectKind },
  anchor: Anchor = 'right',
) {
  const sideInset = object.type === 'triangle' ? 0.25 : object.type === 'input' ? 0.08 : 0;
  const offsets = {
    top: [object.w / 2, 0],
    right: [object.w * (1 - sideInset), object.h / 2],
    bottom: [
      object.w / 2,
      object.h - (object.type === 'document' ? Math.min(10, object.h / 2) : 0),
    ],
    left: [object.w * sideInset, object.h / 2],
  };
  const [x, y] = offsets[anchor];
  return rotateObjectPoint(object, x, y);
}
export function connectorPoints(
  object: CanvasObject,
  all: CanvasObject[],
  lookup?: ReadonlyMap<string, CanvasObject>,
) {
  const from =
    object.fromId && (lookup ? lookup.get(object.fromId) : all.find((o) => o.id === object.fromId));
  const to =
    object.toId && (lookup ? lookup.get(object.toId) : all.find((o) => o.id === object.toId));
  const p =
    object.type === 'connector'
      ? [object.x, object.y, object.x + object.w, object.y + object.h]
      : linePoints(object);
  const a = from ? anchorPoint(from, object.fromAnchor) : { x: p[0], y: p[1] };
  const b = to ? anchorPoint(to, object.toAnchor ?? 'left') : { x: p[2], y: p[3] };
  return routedPoints(a, b, object.routing === 'elbow' ? 'elbow' : 'straight');
}
export function connectionPathPoints(
  object: CanvasObject,
  all: CanvasObject[],
  lookup?: ReadonlyMap<string, CanvasObject>,
) {
  if (object.type !== 'connector' && !object.fromId && !object.toId) {
    const local = routedPoints({ x: 0, y: 0 }, { x: object.w, y: object.h }, object.routing);
    const world: number[] = [];
    for (let i = 0; i < local.length; i += 2) {
      const p = rotateObjectPoint(object, local[i], local[i + 1]);
      world.push(p.x, p.y);
    }
    return world;
  }
  const p = connectorPoints(object, all, lookup);
  if (object.routing !== 'curved') return p;
  return routedPoints({ x: p[0], y: p[1] }, { x: p.at(-2)!, y: p.at(-1)! }, 'curved');
}
export function routedPoints(a: EdgeEndpoint, b: EdgeEndpoint, routing: CanvasObject['routing']) {
  const mx = (a.x + b.x) / 2;
  return routing === 'elbow' || routing === 'curved'
    ? [a.x, a.y, mx, a.y, mx, b.y, b.x, b.y]
    : [a.x, a.y, b.x, b.y];
}
export function rotateObjectPoint(
  object: Pick<CanvasObject, 'x' | 'y' | 'w' | 'h' | 'rotation'>,
  x: number,
  y: number,
) {
  const a = (object.rotation * Math.PI) / 180,
    dx = x - object.w / 2,
    dy = y - object.h / 2;
  return {
    x: object.x + object.w / 2 + dx * Math.cos(a) - dy * Math.sin(a),
    y: object.y + object.h / 2 + dx * Math.sin(a) + dy * Math.cos(a),
  };
}
export function linePoints(object: CanvasObject) {
  const a = rotateObjectPoint(object, 0, 0),
    b = rotateObjectPoint(object, object.w, object.h);
  return [a.x, a.y, b.x, b.y];
}
export function setEdgeEndpoints(doc: Y.Doc, id: string, start: EdgeEndpoint, end: EdgeEndpoint) {
  const object = objectsMap(doc).get(id);
  if (!object || !isEdge(object.get('type'))) return;
  doc.transact(() => {
    patchObject(doc, id, {
      x: start.x,
      y: start.y,
      w: end.x - start.x,
      h: end.y - start.y,
      rotation: 0,
      fromId: start.target?.id,
      fromAnchor: start.target?.anchor,
      toId: end.target?.id,
      toAnchor: end.target?.anchor,
    });
    if (!start.target) object.delete('fromId');
    if (!end.target) object.delete('toId');
  }, LOCAL_ORIGIN);
}
// Control hull used by the canvas's open, smoothed pen path (tension 0.35).
export function penControlPoints(points: number[], tension = 0.35) {
  const result: number[] = [];
  for (let i = 2; i < points.length - 2; i += 2) {
    const d1 = Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1]);
    const d2 = Math.hypot(points[i + 2] - points[i], points[i + 3] - points[i + 1]);
    if (!d1 && !d2) continue;
    const dx = points[i + 2] - points[i - 2],
      dy = points[i + 3] - points[i - 1];
    const a = (tension * d1) / (d1 + d2),
      b = (tension * d2) / (d1 + d2);
    result.push(
      points[i] - a * dx,
      points[i + 1] - a * dy,
      points[i],
      points[i + 1],
      points[i] + b * dx,
      points[i + 1] + b * dy,
    );
  }
  return result;
}
export type Bounds = { x: number; y: number; w: number; h: number };
export function pointBounds(points: readonly number[]) {
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    x = Math.min(x, points[i]);
    y = Math.min(y, points[i + 1]);
    right = Math.max(right, points[i]);
    bottom = Math.max(bottom, points[i + 1]);
  }
  return { x, y, w: right - x, h: bottom - y, right, bottom };
}
export function unionBounds(items: readonly Bounds[]): Bounds | undefined {
  if (!items.length) return;
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const box of items) {
    x = Math.min(x, box.x);
    y = Math.min(y, box.y);
    right = Math.max(right, box.x + box.w);
    bottom = Math.max(bottom, box.y + box.h);
  }
  return { x, y, w: right - x, h: bottom - y };
}
export function objectBounds(
  object: CanvasObject,
  all: CanvasObject[],
  lookup?: ReadonlyMap<string, CanvasObject>,
): Bounds {
  let points: number[];
  if (isEdge(object.type)) points = connectionPathPoints(object, all, lookup);
  else {
    const local =
      object.type === 'pen' && object.points.length
        ? [...object.points, ...penControlPoints(object.points)]
        : [0, 0, object.w, 0, object.w, object.h, 0, object.h];
    points = [];
    for (let i = 0; i < local.length; i += 2) {
      const p = rotateObjectPoint(object, local[i], local[i + 1]);
      points.push(p.x, p.y);
    }
  }
  const box = pointBounds(points);
  const pad =
    Math.max(0, object.type === 'pen' ? brushStrokePadding(object) : object.strokeWidth / 2) +
    (object.type === 'connector' || object.type === 'arrow' ? 10 : 0);
  let x = box.x - pad,
    y = box.y - pad;
  let right = box.right + pad,
    bottom = box.bottom + pad;
  if (isEdge(object.type) && object.text) {
    const cx = (points[0] + points.at(-2)!) / 2,
      cy = (points[1] + points.at(-1)!) / 2;
    const lines = object.text
      .split('\n')
      .reduce((n, line) => n + Math.max(1, Math.ceil((line.length * object.fontSize) / 140)), 0);
    x = Math.min(x, cx - 70);
    right = Math.max(right, cx + 70);
    y = Math.min(y, cy - 24);
    bottom = Math.max(bottom, cy - 24 + lines * object.fontSize * 1.4);
  }
  return { x, y, w: right - x, h: bottom - y };
}
export function boardBounds(objects: CanvasObject[]): Bounds {
  if (!objects.length) return { x: 0, y: 0, w: 800, h: 600 };
  const lookup = new Map(objects.map((o) => [o.id, o]));
  return unionBounds(objects.map((o) => objectBounds(o, objects, lookup)))!;
}
export function deleteObjects(doc: Y.Doc, ids: string[]) {
  const all = readObjects(doc);
  const removed = new Set(ids);
  const lookup = new Map(all.map((o) => [o.id, o]));
  doc.transact(() => {
    for (const object of all) {
      if (!isEdge(object.type) || removed.has(object.id)) continue;
      const from = object.fromId && !removed.has(object.fromId) ? object.fromId : undefined;
      const to = object.toId && !removed.has(object.toId) ? object.toId : undefined;
      if (from === object.fromId && to === object.toId) continue;
      const points = connectorPoints(object, all, lookup);
      setEdgeEndpoints(
        doc,
        object.id,
        {
          x: points[0],
          y: points[1],
          target: from ? { id: from, anchor: object.fromAnchor ?? 'right' } : undefined,
        },
        {
          x: points.at(-2)!,
          y: points.at(-1)!,
          target: to ? { id: to, anchor: object.toAnchor ?? 'left' } : undefined,
        },
      );
    }
    for (const id of ids) {
      clearChoices(doc, id);
      objectsMap(doc).delete(id);
    }
    const order = doc.getArray<string>('order');
    for (let i = order.length - 1; i >= 0; i--) if (removed.has(order.get(i))) order.delete(i, 1);
  }, LOCAL_ORIGIN);
}
// A missing key alone is ambiguous during sync. A deleted Y.Map item proves the target
// once existed, including in older board histories that predate this repair.
export function deletedEdgeReferences(doc: Y.Doc) {
  const objects = objectsMap(doc);
  const stale: { id: string; key: 'fromId' | 'toId' }[] = [];
  for (const [id, object] of objects) {
    if (!isEdge(object.get('type'))) continue;
    for (const key of ['fromId', 'toId'] as const) {
      const target = object.get(key);
      if (typeof target === 'string' && !objects.has(target) && objects._map.get(target)?.deleted)
        stale.push({ id, key });
    }
  }
  return stale;
}
export function simplify(points: number[], tolerance = 1.5): number[] {
  if (points.length <= 4) return points;
  const end = points.length - 2;
  let max = 0,
    at = 0;
  const dx = points[end] - points[0],
    dy = points[end + 1] - points[1],
    length = dx * dx + dy * dy;
  for (let i = 2; i < end; i += 2) {
    const t = length
      ? Math.max(
          0,
          Math.min(1, ((points[i] - points[0]) * dx + (points[i + 1] - points[1]) * dy) / length),
        )
      : 0;
    const distance = Math.hypot(points[i] - points[0] - t * dx, points[i + 1] - points[1] - t * dy);
    if (distance > max) {
      max = distance;
      at = i;
    }
  }
  return max > tolerance
    ? [
        ...simplify(points.slice(0, at + 2), tolerance).slice(0, -2),
        ...simplify(points.slice(at), tolerance),
      ]
    : [points[0], points[1], points[end], points[end + 1]];
}
export function validateDocument(
  doc: Y.Doc,
  changedObjectIds?: ReadonlySet<string>,
  changedChoiceKeys?: ReadonlySet<string>,
) {
  if (doc.store.pendingStructs || doc.store.pendingDs)
    throw new Error('Missing update dependencies');
  for (const key of doc.share.keys()) {
    if (!['objects', 'order', 'fieldChoices'].includes(key))
      throw new Error('Invalid document field');
  }
  const map = objectsMap(doc);
  validateChoices(doc, MAX_OBJECTS * 64, changedChoiceKeys);
  if (map.size > MAX_OBJECTS) throw new Error('Board object limit exceeded');
  if (doc.getArray('order').length > MAX_OBJECTS * 3) throw new Error('Board order limit exceeded');
  // A retained, previously validated document only needs object-level checks
  // for changed IDs. Global structure, choices and encoded-size checks below
  // still run even when the update did not touch an object.
  const entries = changedObjectIds
    ? [...changedObjectIds].flatMap((id) => (map.has(id) ? [[id, map.get(id)!] as const] : []))
    : map;
  for (const [id, object] of entries) {
    if (!(object instanceof Y.Map) || id.length > 64) throw new Error('Invalid object');
    for (const key of ['x', 'y', 'w', 'h', 'rotation', 'fontSize', 'strokeWidth', 'opacity']) {
      const n = object.get(key);
      if (typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 1e7)
        throw new Error('Invalid geometry');
    }
    if (!(object.get('text') instanceof Y.Text) || object.get('text').length > 20000)
      throw new Error('Invalid text');
    for (const delta of (object.get('text') as Y.Text).toDelta()) {
      if (typeof delta.insert !== 'string') throw new Error('Invalid text embed');
      for (const [key, value] of Object.entries(delta.attributes ?? {})) {
        if ((key === 'bold' || key === 'italic') && typeof value === 'boolean') continue;
        if (
          key === 'fontSize' &&
          typeof value === 'number' &&
          Number.isFinite(value) &&
          value >= 1 &&
          value <= 200
        )
          continue;
        if (key === 'color' && typeof value === 'string' && /^#[0-9a-f]{3,8}$/i.test(value))
          continue;
        throw new Error('Invalid inline text style');
      }
    }
    if (
      typeof object.get('bold') !== 'boolean' ||
      typeof object.get('italic') !== 'boolean' ||
      !['left', 'center', 'right'].includes(object.get('align'))
    )
      throw new Error('Invalid text style');
    if (
      object.get('opacity') < 0 ||
      object.get('opacity') > 1 ||
      object.get('strokeWidth') < 0 ||
      object.get('strokeWidth') > 100 ||
      object.get('fontSize') < 1 ||
      object.get('fontSize') > 200
    )
      throw new Error('Invalid drawing style');
    const storedPoints = object.get('points');
    const cuts = [...object].filter(([key]) => key.startsWith('erase:'));
    if (
      object.has('erasures') ||
      cuts.length > 4000 ||
      cuts.some(
        ([id, p]) =>
          id.length > 70 ||
          !Array.isArray(p) ||
          p.length < 8 ||
          p.length > 16 ||
          p.length % 2 !== 0 ||
          !p.every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e8),
      )
    )
      throw new Error('Invalid eraser mask');
    const points = storedPoints instanceof Y.Array ? storedPoints.toArray() : storedPoints;
    if (
      !Array.isArray(points) ||
      points.length > 40000 ||
      points.length % 2 !== 0 ||
      !points.every((p) => typeof p === 'number' && Number.isFinite(p) && Math.abs(p) <= 1e7)
    )
      throw new Error('Invalid points');
    if (!objectKinds.has(object.get('type'))) throw new Error('Invalid object type');
    const brush = object.get('brush');
    if (
      brush !== undefined &&
      (object.get('type') !== 'pen' || !brushStyleSchema.safeParse(brush).success)
    )
      throw new Error('Invalid brush style');
    for (const key of ['fromId', 'toId']) {
      const value = object.get(key);
      if (value !== undefined && (typeof value !== 'string' || !value || value.length > 64))
        throw new Error('Invalid attachment');
    }
    for (const key of ['fromAnchor', 'toAnchor']) {
      const value = object.get(key);
      if (value !== undefined && !['top', 'right', 'bottom', 'left'].includes(value))
        throw new Error('Invalid anchor');
    }
    const routing = object.get('routing');
    if (routing !== undefined && !['straight', 'elbow', 'curved'].includes(routing))
      throw new Error('Invalid routing');
    if (object.get('type') === 'image' && !imageIdSchema.safeParse(object.get('imageId')).success)
      throw new Error('Invalid canvas image reference');
    for (const key of ['fill', 'stroke'])
      if (typeof object.get(key) !== 'string' || !/^#[0-9a-f]{3,8}$/i.test(object.get(key)))
        throw new Error('Invalid color');
    const textColor = object.get('textColor');
    const groupId = object.get('groupId');
    if (groupId !== undefined && (typeof groupId !== 'string' || !groupId || groupId.length > 64))
      throw new Error('Invalid group');
    if (
      textColor !== undefined &&
      (typeof textColor !== 'string' || !/^#[0-9a-f]{3,8}$/i.test(textColor))
    )
      throw new Error('Invalid text color');
  }
  if (Y.encodeStateAsUpdateV2(doc).byteLength > MAX_DOCUMENT)
    throw new Error('Board document limit exceeded');
}
export * from './game-prompts';
