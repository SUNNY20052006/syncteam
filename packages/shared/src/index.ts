import * as Y from 'yjs';
import { z } from 'zod';
export type Role = 'owner' | 'editor' | 'viewer';
export type Anchor = 'top' | 'right' | 'bottom' | 'left';
export type ObjectKind =
  | 'rectangle'
  | 'rounded'
  | 'ellipse'
  | 'diamond'
  | 'triangle'
  | 'text'
  | 'sticky'
  | 'pen'
  | 'line'
  | 'connector'
  | 'terminal'
  | 'database'
  | 'document'
  | 'input';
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
  fromId?: string;
  toId?: string;
  fromAnchor?: Anchor;
  toAnchor?: Anchor;
  routing?: 'straight' | 'elbow' | 'curved';
}
export interface Presence {
  userId: string;
  name: string;
  color: string;
  clientId: string;
  cursor?: { x: number; y: number };
  selection: string[];
}
export const LOCAL_ORIGIN = 'local-user';
export const REMOTE_ORIGIN = 'remote-provider';
export const MAX_FRAME = 512 * 1024;
export const MAX_DOCUMENT = 16 * 1024 * 1024;
export const MAX_OBJECTS = 10000;
export const Frame = { Vector: 0, Update: 1, Ack: 2, Chunk: 3 } as const;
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
  if (kind > Frame.Chunk) throw new Error('Unknown frame type');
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
    if (kind > Frame.Update || total > MAX_DOCUMENT || total <= MAX_FRAME - 5)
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
});
export function objectsMap(doc: Y.Doc): Y.Map<Y.Map<any>> {
  return doc.getMap('objects');
}
export function readObjects(doc: Y.Doc): CanvasObject[] {
  const map = objectsMap(doc);
  const seen = new Set<string>();
  const ids = [...doc.getArray<string>('order').toArray(), ...map.keys()];
  return ids
    .filter((id) => {
      if (seen.has(id) || !map.has(id)) return false;
      seen.add(id);
      return true;
    })
    .map((id) => {
      const object = map.get(id)!;
      return { ...object.toJSON(), id, text: object.get('text')?.toString() ?? '' } as CanvasObject;
    });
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
      fill: '#ede9fe',
      stroke: '#7870a8',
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
      if (key !== 'text' && value !== undefined) object.set(key, value);
    }
    object.set('text', new Y.Text(data.text ?? ''));
    objectsMap(doc).set(data.id, object);
    doc.getArray<string>('order').push([data.id]);
  }, LOCAL_ORIGIN);
}
export function patchObject(doc: Y.Doc, id: string, patch: Partial<CanvasObject>) {
  doc.transact(() => {
    const object = objectsMap(doc).get(id);
    if (!object) return;
    for (const [key, value] of Object.entries(patch)) {
      if (key !== 'text' && key !== 'id' && value !== undefined) object.set(key, value);
    }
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
  object: Pick<CanvasObject, 'x' | 'y' | 'w' | 'h' | 'rotation'>,
  anchor: Anchor = 'right',
) {
  const offsets = {
    top: [0, -object.h / 2],
    right: [object.w / 2, 0],
    bottom: [0, object.h / 2],
    left: [-object.w / 2, 0],
  };
  const [dx, dy] = offsets[anchor];
  const a = (object.rotation * Math.PI) / 180;
  return {
    x: object.x + object.w / 2 + dx * Math.cos(a) - dy * Math.sin(a),
    y: object.y + object.h / 2 + dx * Math.sin(a) + dy * Math.cos(a),
  };
}
export function connectorPoints(object: CanvasObject, all: CanvasObject[]) {
  const from = all.find((o) => o.id === object.fromId),
    to = all.find((o) => o.id === object.toId);
  const a = from ? anchorPoint(from, object.fromAnchor) : { x: object.x, y: object.y };
  const b = to
    ? anchorPoint(to, object.toAnchor ?? 'left')
    : { x: object.x + object.w, y: object.y + object.h };
  return object.routing === 'elbow'
    ? [a.x, a.y, (a.x + b.x) / 2, a.y, (a.x + b.x) / 2, b.y, b.x, b.y]
    : [a.x, a.y, b.x, b.y];
}
export function connectionPathPoints(object: CanvasObject, all: CanvasObject[]) {
  const p = connectorPoints(object, all);
  if (object.routing !== 'curved') return p;
  const mx = (p[0] + p.at(-2)!) / 2;
  return [p[0], p[1], mx, p[1], mx, p.at(-1)!, p.at(-2)!, p.at(-1)!];
}
export function rotateObjectPoint(object: CanvasObject, x: number, y: number) {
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
export function objectBounds(object: CanvasObject, all: CanvasObject[]): Bounds {
  let points: number[];
  if (object.type === 'connector') points = connectionPathPoints(object, all);
  else if (object.type === 'line') points = linePoints(object);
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
  const xs = points.filter((_, i) => i % 2 === 0),
    ys = points.filter((_, i) => i % 2 === 1);
  const pad = Math.max(0, object.strokeWidth / 2) + (object.type === 'connector' ? 10 : 0);
  let x = Math.min(...xs) - pad,
    y = Math.min(...ys) - pad;
  let right = Math.max(...xs) + pad,
    bottom = Math.max(...ys) + pad;
  if (object.type === 'connector' && object.text) {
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
  const bounds = objects.map((o) => objectBounds(o, objects));
  const x = Math.min(...bounds.map((b) => b.x)),
    y = Math.min(...bounds.map((b) => b.y));
  return {
    x,
    y,
    w: Math.max(...bounds.map((b) => b.x + b.w)) - x,
    h: Math.max(...bounds.map((b) => b.y + b.h)) - y,
  };
}
export function deleteObjects(doc: Y.Doc, ids: string[]) {
  const all = readObjects(doc);
  doc.transact(() => {
    for (const object of all) {
      if (object.type !== 'connector' || ids.includes(object.id)) continue;
      const points = connectorPoints(object, all),
        map = objectsMap(doc).get(object.id)!;
      if (object.fromId && ids.includes(object.fromId)) {
        map.delete('fromId');
        map.set('x', points[0]);
        map.set('y', points[1]);
        map.set('w', points.at(-2)! - points[0]);
        map.set('h', points.at(-1)! - points[1]);
      }
      if (object.toId && ids.includes(object.toId)) {
        map.delete('toId');
        map.set('w', points.at(-2)! - (map.get('x') as number));
        map.set('h', points.at(-1)! - (map.get('y') as number));
      }
    }
    for (const id of ids) objectsMap(doc).delete(id);
    const order = doc.getArray<string>('order');
    for (let i = order.length - 1; i >= 0; i--) if (ids.includes(order.get(i))) order.delete(i, 1);
  }, LOCAL_ORIGIN);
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
export function validateDocument(doc: Y.Doc) {
  const map = objectsMap(doc);
  if (map.size > MAX_OBJECTS) throw new Error('Board object limit exceeded');
  if (doc.getArray('order').length > MAX_OBJECTS * 3) throw new Error('Board order limit exceeded');
  for (const [id, object] of map) {
    if (!(object instanceof Y.Map) || id.length > 64) throw new Error('Invalid object');
    for (const key of ['x', 'y', 'w', 'h', 'rotation', 'fontSize', 'strokeWidth', 'opacity']) {
      const n = object.get(key);
      if (typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 1e7)
        throw new Error('Invalid geometry');
    }
    if (!(object.get('text') instanceof Y.Text) || object.get('text').length > 20000)
      throw new Error('Invalid text');
    const points = object.get('points');
    if (
      !Array.isArray(points) ||
      points.length > 40000 ||
      !points.every((p) => typeof p === 'number' && Number.isFinite(p))
    )
      throw new Error('Invalid points');
    if (
      ![
        'rectangle',
        'rounded',
        'ellipse',
        'diamond',
        'triangle',
        'text',
        'sticky',
        'pen',
        'line',
        'connector',
        'terminal',
        'database',
        'document',
        'input',
      ].includes(object.get('type'))
    )
      throw new Error('Invalid object type');
    for (const key of ['fill', 'stroke'])
      if (typeof object.get(key) !== 'string' || !/^#[0-9a-f]{3,8}$/i.test(object.get(key)))
        throw new Error('Invalid color');
    const textColor = object.get('textColor');
    if (
      textColor !== undefined &&
      (typeof textColor !== 'string' || !/^#[0-9a-f]{3,8}$/i.test(textColor))
    )
      throw new Error('Invalid text color');
  }
  if (Y.encodeStateAsUpdateV2(doc).byteLength > MAX_DOCUMENT)
    throw new Error('Board document limit exceeded');
}
