import type * as Y from 'yjs';
import {
  materializeObject,
  objectsMap,
  previewSampleSchema,
  remotePreviewSchema,
  samePreviewPose,
  remoteInkPreviewSchema,
  INK_FRAME_POINTS,
  INK_STREAM_POINTS,
  type InkPreview,
  type PreviewPose,
  type PreviewSample,
  type RemotePreview,
} from '@syncteam/shared';

export type VisiblePreview = RemotePreview & { arrived: number };
type InkStart = Extract<InkPreview, { type: 'ink-start' }>;
type VisibleInk = InkStart & { source: string; arrived: number; ended: boolean };
// All state here is disposable. This class never edits Yjs, pending counters,
// IndexedDB, undo history, or the authoritative presentation cache.
export class PreviewChannel {
  readonly remote = new Map<string, VisiblePreview>();
  private readonly finalPoses = new Map<string, VisiblePreview[]>();
  readonly ink = new Map<string, VisibleInk>();
  private inkSupported = false;
  private inkSequence = 0;
  private outgoingInk?: {
    gesture: number;
    offset: number;
    points: number[];
    lastPointAt: number;
    fastSamples: number;
  };
  private inkTimer?: ReturnType<typeof setTimeout>;
  private inkSentAt = 0;
  readonly localIds = new Set<string>();
  private listeners = new Set<() => void>();
  private covered = new Map<string, number>();
  private gesture = 0;
  private sample = 0;
  private tool: PreviewSample['tool'] = 'translate';
  private supported = false;
  private enabled = false;
  private requested = false;
  private lastSent?: PreviewSample;
  private latest?: { poses: PreviewPose[]; end: boolean };
  private lastDispatch = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private expiry?: ReturnType<typeof setTimeout>;
  private epoch = 0;
  private generation = 0;
  capture?: () => () => void;
  constructor(
    private doc: Y.Doc,
    private send: (text: string) => boolean,
    private writable: () => boolean,
  ) {}
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  private emit() {
    for (const fn of this.listeners) fn();
  }
  ready(supported: boolean, ink = false) {
    this.supported = supported;
    this.inkSupported = ink;
  }
  get hasInk() {
    return this.enabled && this.inkSupported;
  }
  caughtUp() {
    if (this.supported && !this.requested)
      this.requested = this.send(
        JSON.stringify({
          type: 'preview-enable',
          v: 1,
          ...(this.inkSupported ? { ink: true } : {}),
        }),
      );
  }
  startInk(style: Omit<InkStart, 'type' | 'v' | 'gesture' | 'points'>, x: number, y: number) {
    this.finishInk();
    if (!this.hasInk || !this.writable()) return;
    const gesture = ++this.inkSequence;
    if (this.send(JSON.stringify({ type: 'ink-start', v: 1, gesture, ...style, points: [x, y] }))) {
      this.inkSentAt = performance.now();
      this.outgoingInk = {
        gesture,
        offset: 1,
        points: [],
        lastPointAt: this.inkSentAt,
        fastSamples: 0,
      };
    }
  }
  pointInk(x: number, y: number) {
    const ink = this.outgoingInk;
    if (!ink) return;
    if (ink.offset + ink.points.length / 2 >= INK_STREAM_POINTS) {
      this.finishInk();
      return;
    }
    const now = performance.now();
    ink.fastSamples = now - ink.lastPointAt < 90 ? Math.min(3, ink.fastSamples + 1) : 0;
    ink.lastPointAt = now;
    ink.points.push(x, y);
    // Sparse strokes keep their leading-edge send. High-rate strokes pack
    // every point into fewer packets to budget CPU for other editors.
    const interval = ink.fastSamples >= 2 ? 90 : 25;
    const wait = interval - (now - this.inkSentAt);
    if (wait <= 0 || ink.points.length === 2 * INK_FRAME_POINTS) this.dispatchInk(false);
    else this.inkTimer ??= setTimeout(() => this.dispatchInk(false), wait);
  }
  finishInk() {
    this.dispatchInk(true);
  }
  cancelInk() {
    clearTimeout(this.inkTimer);
    this.inkTimer = undefined;
    this.outgoingInk = undefined;
  }
  private dispatchInk(end: boolean) {
    clearTimeout(this.inkTimer);
    this.inkTimer = undefined;
    const ink = this.outgoingInk;
    if (!ink) return;
    if (
      !this.writable() ||
      !this.send(
        JSON.stringify({
          type: 'ink-points',
          v: 1,
          gesture: ink.gesture,
          offset: ink.offset,
          points: ink.points,
          end,
        }),
      ) ||
      end
    )
      this.outgoingInk = undefined;
    else {
      ink.offset += ink.points.length / 2;
      ink.points = [];
      this.inkSentAt = performance.now();
    }
  }
  begin(tool: PreviewSample['tool']) {
    this.cancel(!(this.hasInk && this.lastSent?.phase === 'end'));
    this.gesture++;
    this.sample = 0;
    this.tool = tool;
  }
  publish(poses: PreviewPose[], end = false) {
    this.localIds.clear();
    if (!end) for (const p of poses) this.localIds.add(p.id);
    if (this.remote.size) this.emit();
    if (!this.enabled || !this.writable() || !poses.length || poses.length > 16) return;
    // An unchanged single-step drag already has its exact target on the
    // wire. Keep its original coverage ID, even if bind() has already run.
    const first = this.lastSent;
    if (
      end &&
      !this.hasInk &&
      !this.latest &&
      first?.phase === 'start' &&
      performance.now() - this.lastDispatch < 50 &&
      first.poses.length === poses.length &&
      first.poses.every((p, i) => samePreviewPose(p, poses[i]))
    )
      return;
    this.latest = { poses: poses.map((p) => ({ ...p })), end };
    // A short nudge often starts and finishes within the same frame. Give
    // it one small collection window so only the final pose crosses the wire.
    const wait = end
      ? 0
      : this.sample
        ? Math.max(0, 50 - (performance.now() - this.lastDispatch))
        : this.hasInk
          ? 28
          : 8;
    if (!wait) {
      clearTimeout(this.timer);
      this.timer = undefined;
      this.dispatch();
    } else if (!this.timer)
      this.timer = setTimeout(() => {
        this.timer = undefined;
        this.dispatch();
      }, wait);
  }
  private dispatch() {
    const latest = this.latest;
    this.latest = undefined;
    if (!latest || !this.enabled || !this.writable()) return;
    const parsed = previewSampleSchema.safeParse({
      type: 'preview',
      v: 1,
      gesture: this.gesture,
      sample: this.sample + 1,
      phase: latest.end ? 'end' : this.sample ? 'move' : 'start',
      tool: this.tool,
      poses: latest.poses,
    });
    if (!parsed.success) return;
    const text = JSON.stringify(parsed.data);
    if (new TextEncoder().encode(text).length > 2048 || !this.send(text)) return;
    this.lastSent = parsed.data;
    this.sample++;
    this.lastDispatch = performance.now();
  }
  bind(messageId: number) {
    // A durable flush can win the timer race. Bind only after the first
    // pose is on the socket, without delaying the document update.
    if (this.latest && !this.sample) {
      clearTimeout(this.timer);
      this.timer = undefined;
      this.dispatch();
    }
    const sent = this.lastSent;
    if (!this.enabled || !sent) return;
    const objects = objectsMap(this.doc);
    if (
      sent.poses.every(
        (p) => objects.has(p.id) && samePreviewPose(p, materializeObject(objects.get(p.id)!, p.id)),
      )
    )
      this.send(
        JSON.stringify({
          type: 'covers',
          v: 1,
          messageId,
          coverage: { gesture: sent.gesture, sample: sent.sample },
        }),
      );
  }
  receive(message: any) {
    if (message.type === 'preview-enabled' && message.v === 1 && this.requested)
      this.enabled = true;
    if (message.type === 'ink-start' || message.type === 'ink-points') {
      if (!this.hasInk) return;
      const parsed = remoteInkPreviewSchema.safeParse(message);
      if (!parsed.success) return;
      const m = parsed.data;
      if (!this.acceptEpoch(m)) return;
      const key = `${m.source}:${m.gesture}`;
      const current = this.ink.get(key);
      if (m.type === 'ink-start') {
        const previous = [...this.ink].filter(([, s]) => s.source === m.source);
        if (m.points.length !== 2 || previous.some(([, s]) => s.gesture >= m.gesture)) return;
        // A new stroke must not erase the preceding completed stroke while
        // its save is queued. Keep one prior ended stroke per source.
        for (const [oldKey] of previous.slice(0, -1)) this.ink.delete(oldKey);
        const last = previous.at(-1);
        if (last && !last[1].ended) this.ink.delete(last[0]);
        if (this.ink.size >= 32) return;
        this.ink.set(key, { ...m, arrived: performance.now(), ended: false });
      } else {
        if (!current || m.gesture !== current.gesture || current.ended) return;
        if (
          m.points.length % 2 ||
          current.points.length !== m.offset * 2 ||
          m.offset + m.points.length / 2 > INK_STREAM_POINTS
        ) {
          this.ink.delete(key);
        } else {
          this.ink.set(key, {
            ...current,
            points: current.points.concat(m.points),
            arrived: performance.now(),
            ended: m.end,
          });
        }
      }
      this.expire();
      this.emit();
    }
    if (message.type === 'ink-reset' && message.v === 1) {
      let removed = false;
      for (const [key, ink] of this.ink)
        if (ink.source === message.source) removed = this.ink.delete(key) || removed;
      if (removed) this.emit();
    }
    if (message.type === 'preview') {
      const parsed = remotePreviewSchema.safeParse(message);
      if (!parsed.success) return;
      const m = parsed.data;
      if (!this.acceptEpoch(m)) return;
      const key = `${m.source}:${m.gesture}`,
        previous = this.remote.get(m.source);
      if (
        (this.covered.get(key) ?? 0) >= m.sample ||
        (previous &&
          (previous.gesture > m.gesture ||
            (previous.gesture === m.gesture && previous.sample >= m.sample)))
      )
        return;
      if (this.remote.size >= 32 && !this.remote.has(m.source)) return;
      this.remote.set(m.source, { ...m, arrived: performance.now() });
      if (this.hasInk && m.phase === 'end') {
        const finals = this.finalPoses.get(m.source) ?? [];
        if (finals.length < 8) {
          finals.push(this.remote.get(m.source)!);
          this.finalPoses.set(m.source, finals);
        }
      }
      this.expire();
      this.emit();
    }
    if (message.type === 'settled' && message.v === 1 && Array.isArray(message.coverage)) {
      for (const c of message.coverage.slice(0, 32)) {
        if (Number.isSafeInteger(c.generation) && c.generation < this.generation) continue;
        if (Number.isSafeInteger(c.generation) && c.generation > this.generation) {
          this.remote.clear();
          this.finalPoses.clear();
          this.ink.clear();
          this.covered.clear();
          this.generation = c.generation;
          if (Number.isSafeInteger(message.epoch)) this.epoch = message.epoch;
        }
        if (
          typeof c.source !== 'string' ||
          !Number.isSafeInteger(c.gesture) ||
          !Number.isSafeInteger(c.sample)
        )
          continue;
        const key = `${c.source}:${c.gesture}`;
        this.covered.set(key, Math.max(this.covered.get(key) ?? 0, c.sample));
        const current = this.remote.get(c.source);
        if (current && current.gesture === c.gesture) {
          const objects = objectsMap(this.doc);
          const matches = current.poses.every(
            (p) =>
              objects.has(p.id) && samePreviewPose(p, materializeObject(objects.get(p.id)!, p.id)),
          );
          if (current.sample <= c.sample || matches) {
            // A later end event can repeat geometry already committed by an
            // earlier sample. Retire only its disposable drawing, never ACKs.
            this.covered.set(key, Math.max(this.covered.get(key) ?? 0, current.sample));
            this.remote.delete(c.source);
          }
        }
      }
      while (this.covered.size > 64) this.covered.delete(this.covered.keys().next().value!);
      this.emit();
    }
    if (message.type === 'preview-reset' && message.v === 1 && typeof message.source === 'string') {
      const current = this.remote.get(message.source);
      if (current) this.covered.set(`${current.source}:${current.gesture}`, current.sample);
      this.remote.delete(message.source);
      this.finalPoses.delete(message.source);
      this.emit();
    }
  }
  paintPoses() {
    const frames = new Map(this.remote);
    for (const [source, finals] of this.finalPoses) {
      frames.set(source, finals.shift()!);
      if (!finals.length) this.finalPoses.delete(source);
    }
    return frames;
  }
  get hasFinalPoses() {
    return this.finalPoses.size > 0;
  }
  private acceptEpoch({ generation, epoch }: { generation: number; epoch: number }) {
    if (generation < this.generation || (generation === this.generation && epoch < this.epoch))
      return false;
    if (generation !== this.generation || epoch !== this.epoch) {
      this.remote.clear();
      this.finalPoses.clear();
      this.ink.clear();
      this.covered.clear();
      this.generation = generation;
      this.epoch = epoch;
    }
    return true;
  }
  private expire() {
    clearTimeout(this.expiry);
    let wait = Infinity;
    for (const [source, m] of this.remote) {
      const remaining = (m.phase === 'end' ? 1500 : 750) - (performance.now() - m.arrived);
      if (remaining <= 0) this.remote.delete(source);
      else wait = Math.min(wait, remaining);
    }
    for (const [source, m] of this.ink) {
      const remaining = 1800 - (performance.now() - m.arrived);
      if (remaining <= 0) this.ink.delete(source);
      else wait = Math.min(wait, remaining);
    }
    if (Number.isFinite(wait))
      this.expiry = setTimeout(
        () => {
          this.expire();
          this.emit();
        },
        Math.max(1, wait),
      );
  }
  cancel(notify = true) {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.latest = undefined;
    const hadLocal = this.localIds.size > 0;
    this.localIds.clear();
    if (hadLocal && this.remote.size) this.emit();
    if (notify && this.lastSent)
      this.send(JSON.stringify({ type: 'preview-cancel', v: 1, gesture: this.lastSent.gesture }));
    this.lastSent = undefined;
  }
  reset() {
    this.cancel();
    this.cancelInk();
    this.inkSupported = false;
    this.ink.clear();
    this.finalPoses.clear();
    this.supported = false;
    this.enabled = false;
    this.requested = false;
    this.remote.clear();
    this.covered.clear();
    this.epoch = 0;
    this.generation = 0;
    clearTimeout(this.expiry);
    this.emit();
  }
  destroy() {
    this.reset();
    this.listeners.clear();
  }
}
