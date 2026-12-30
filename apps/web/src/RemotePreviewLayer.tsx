import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Group, Layer } from 'react-konva';
import type Konva from 'konva';
import { blendPreviewPose, type CanvasObject, type PreviewPose } from '@syncteam/shared';
import type { PreviewChannel, VisiblePreview } from './preview-channel';
import { PenStroke } from './PenStroke';

type Motion = {
  key: string;
  from: PreviewPose;
  target: PreviewPose;
  current: PreviewPose;
  at: number;
  duration: number;
  arrival: number;
};
export function RemotePreviewLayer({
  channel,
  objects,
  excluded,
  hiddenId,
  render,
}: {
  channel: PreviewChannel;
  objects: CanvasObject[];
  excluded?: string;
  hiddenId?: string;
  render: (object: CanvasObject, all: CanvasObject[]) => ReactNode;
}) {
  const layer = useRef<Konva.Layer>(null),
    latest = useRef(objects);
  latest.current = objects;
  const excludedId = useRef(excluded);
  excludedId.current = excluded;
  const externallyHidden = useRef(hiddenId);
  externallyHidden.current = hiddenId;
  const motions = useRef(new Map<string, Motion>()),
    hidden = useRef(new Set<Konva.Node>());
  const painted = useRef(new Map<string, VisiblePreview>());
  const [poses, setPoses] = useState(new Map<string, PreviewPose>());
  const [ink, setInk] = useState(() => [...channel.ink.values()]);
  const recentlyCommitted = useRef(new Set<string>());
  const existing = useMemo(() => new Map(objects.map((o) => [o.id, o])), [objects]);
  const shownInk = ink.filter((stream) => {
    const base = existing.get(stream.id);
    if (!base) return !recentlyCommitted.current.has(stream.id);
    if (base.type !== 'pen' || base.rotation !== 0 || base.points.length >= stream.points.length)
      return false;
    const last = base.points.length - 2;
    // An active durable prefix must match before it can be covered.
    // A simplified terminal stroke retains its endpoint.
    const x = base.x + base.points[last],
      y = base.y + base.points[last + 1];
    const matches = (i: number) =>
      Math.abs(x - stream.points[i]) < 0.01 && Math.abs(y - stream.points[i + 1]) < 0.01;
    return matches(last) && !matches(stream.points.length - 2);
  });
  const inkIds = new Set(shownInk.map((m) => m.id));
  const schedule = useRef<() => void>(() => {}),
    suspended = useRef(false);
  const reveal = (node: Konva.Node) => {
    const parent = node.getParent();
    if (parent?.isCached()) parent.clearCache();
    node.show();
  };
  const restore = () => {
    for (const n of hidden.current)
      if (n.getStage() && n.id() !== externallyHidden.current) reveal(n);
    hidden.current.clear();
  };
  const visibility = () => {
    if (suspended.current) return false;
    const stage = layer.current?.getStage();
    if (!stage) return false;
    let changed = false;
    const ids = new Set(
      [...poses.keys()].filter((id) => !channel.localIds.has(id) && id !== excludedId.current),
    );
    if (ids.size)
      for (const o of latest.current)
        if (ids.has(o.fromId ?? '') || ids.has(o.toId ?? '')) ids.add(o.id);
    for (const id of inkIds) ids.add(id);
    for (const n of hidden.current)
      if (!ids.has(n.id()) || !n.getStage()) {
        if (n.getStage() && n.id() !== externallyHidden.current) reveal(n);
        hidden.current.delete(n);
        changed = true;
      }
    for (const id of ids) {
      const base = stage.getLayers()[0]?.findOne(`#${id}`);
      if (base?.isVisible()) {
        const parent = base.getParent();
        if (parent?.isCached()) parent.clearCache();
        base.hide();
        hidden.current.add(base);
        changed = true;
      }
    }
    for (const stream of painted.current.values())
      for (const pose of stream.poses) {
        layer.current?.findOne(`#preview-${pose.id}`)?.setAttrs({
          visible: !channel.localIds.has(pose.id) && pose.id !== excludedId.current,
          previewGesture: stream.gesture,
          previewSample: stream.sample,
          previewSource: stream.source,
        });
      }
    return changed;
  };
  useLayoutEffect(() => {
    recentlyCommitted.current = new Set(
      ink.filter((m) => existing.has(m.id) || recentlyCommitted.current.has(m.id)).map((m) => m.id),
    );
    const changed = visibility();
    if (changed) layer.current?.getStage()?.getLayers()[0]?.draw();
    if (changed || poses.size || shownInk.length) layer.current?.draw();
  });
  useEffect(() => {
    let frame = 0,
      previousFrame = 0,
      slowFrames = 0;
    let priorInk: typeof ink = [];
    const tick = (now: number) => {
      frame = 0;
      const hadDrawing = motions.current.size > 0 || hidden.current.size > 0;
      if (previousFrame && now - previousFrame > 25) slowFrames++;
      else slowFrames = 0;
      previousFrame = now;
      painted.current = channel.paintPoses();
      const streams = [...painted.current.values()],
        counts = new Map<string, number>();
      for (const m of streams)
        for (const p of m.poses) counts.set(p.id, (counts.get(p.id) ?? 0) + 1);
      const next = new Map<string, PreviewPose>(),
        live = new Set<string>();
      let moving = false;
      if (latest.current.length <= 2000)
        for (const m of streams)
          for (const p of m.poses) {
            if (
              counts.get(p.id)! > 1 ||
              channel.localIds.has(p.id) ||
              p.id === excludedId.current ||
              !latest.current.some((o) => o.id === p.id)
            )
              continue;
            live.add(p.id);
            const key = `${m.source}:${m.gesture}:${m.sample}`,
              old = motions.current.get(p.id);
            let motion = old;
            if (!old || old.key !== key) {
              const gap = old ? m.arrived - old.arrival : Infinity;
              const interpolate =
                import.meta.env.VITE_PREVIEW_INTERPOLATION !== '0' &&
                old &&
                m.phase !== 'end' &&
                gap < 100 &&
                slowFrames < 3 &&
                Math.hypot(old.current.x - p.x, old.current.y - p.y) < 200;
              motion = {
                key,
                from: old?.current ?? p,
                current: old?.current ?? p,
                target: p,
                at: now,
                duration: interpolate ? Math.min(24, Math.max(8, gap / 2)) : 0,
                arrival: m.arrived,
              };
              motions.current.set(p.id, motion);
            }
            const current = motion!;
            const u = current.duration ? Math.min(1, (now - current.at) / current.duration) : 1;
            current.current = blendPreviewPose(current.from, current.target, u);
            next.set(p.id, current.current);
            moving ||= u < 1;
          }
      for (const id of motions.current.keys()) if (!live.has(id)) motions.current.delete(id);
      const streamsInk = [...channel.ink.values()];
      const inkChanged =
        streamsInk.length !== priorInk.length || streamsInk.some((m, i) => m !== priorInk[i]);
      if (next.size || hadDrawing || inkChanged)
        flushSync(() => {
          if (next.size || hadDrawing) setPoses(next);
          if (inkChanged) setInk(streamsInk);
        });
      priorInk = streamsInk;
      if (
        moving ||
        channel.hasFinalPoses ||
        streams.some((stream) => channel.remote.get(stream.source) !== stream)
      )
        frame = requestAnimationFrame(tick);
    };
    const request = () => {
      if (!frame) frame = requestAnimationFrame(tick);
    };
    schedule.current = request;
    const unsubscribe = channel.subscribe(request);
    channel.capture = () => {
      suspended.current = true;
      restore();
      const shown = layer.current?.visible();
      layer.current?.hide();
      layer.current?.getStage()?.getLayers()[0]?.draw();
      return () => {
        suspended.current = false;
        layer.current?.visible(shown ?? true);
        request();
      };
    };
    if (channel.remote.size || channel.ink.size) request();
    return () => {
      unsubscribe();
      cancelAnimationFrame(frame);
      restore();
      channel.capture = undefined;
      layer.current?.getStage()?.getLayers()[0]?.batchDraw();
    };
  }, [channel]);
  useLayoutEffect(() => {
    if (channel.remote.size || hidden.current.size) schedule.current();
  }, [objects, excluded]);
  const applied = new Map(
    [...poses].filter(([id]) => id !== excluded && !channel.localIds.has(id)),
  );
  const composed = applied.size
    ? objects.map((o) => {
        const pose = applied.get(o.id);
        if (!pose) return o;
        return {
          ...o,
          ...pose,
          ...(o.type === 'pen'
            ? {
                points: o.points.map(
                  (v, i) => v * (i % 2 ? (o.h ? pose.h / o.h : 1) : o.w ? pose.w / o.w : 1),
                ),
              }
            : {}),
        };
      })
    : objects;
  const changed = applied.size
    ? composed.filter(
        (o) => applied.has(o.id) || applied.has(o.fromId ?? '') || applied.has(o.toId ?? ''),
      )
    : [];
  return (
    <Layer ref={layer} name="remote-previews export-hide" listening={false}>
      {changed.map((o) => render(o, composed))}
      {shownInk.map((m) => (
        <Group key={m.id} name="canvas-object ink-preview" opacity={m.opacity} listening={false}>
          <PenStroke object={{ ...m, brush: { v: 1, kind: m.brush } }} />
        </Group>
      ))}
    </Layer>
  );
}
