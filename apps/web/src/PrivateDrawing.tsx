import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { Stage, Layer, Transformer, Circle, Line } from 'react-konva';
import type Konva from 'konva';
import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import {
  addObject,
  appendPenPoints,
  editText,
  eraseSweep,
  isEdge,
  anchorPoint,
  moveObjectsOneLayer,
  type CanvasObject,
  type ObjectKind,
  deleteObjects,
  patchObject,
  readObjects,
  objectsMap,
  LOCAL_ORIGIN,
  REMOTE_ORIGIN,
  type BrushKind,
  type GameSession,
} from '@syncteam/shared';
import { api, type User } from './api';
import { CanvasNodeView } from './CanvasObjectView';

export type PrivateDrawingHandle = {
  flush: () => Promise<void>;
  undo: () => void;
  redo: () => void;
  remove: () => void;
  patch: (p: Partial<CanvasObject>) => void;
  duplicate: () => void;
  layer: (forward: boolean) => void;
};
export const PrivateDrawing = forwardRef<
  PrivateDrawingHandle,
  {
    game: GameSession;
    user: User;
    brush: BrushKind;
    color: string;
    fill: string;
    textColor: string;
    onTool: (tool: string) => void;
    onSelection: (object?: CanvasObject) => void;
    onObjects?: (objects: CanvasObject[]) => void;
    onPan: (dx: number, dy: number) => void;
    width: number;
    opacity: number;
    tool: string;
    bounds: { left: number; top: number; width: number; height: number };
    onReady: () => Promise<void>;
    onHistory: (state: { undo: boolean; redo: boolean }) => void;
  }
>(function PrivateDrawing(
  {
    game,
    user,
    brush,
    color,
    fill,
    textColor,
    width,
    opacity,
    tool,
    bounds,
    onReady,
    onHistory,
    onTool,
    onSelection,
    onObjects,
    onPan,
  },
  ref,
) {
  const [doc] = useState(() => new Y.Doc()),
    [undo] = useState(
      () =>
        new Y.UndoManager([objectsMap(doc), doc.getArray('order')], {
          trackedOrigins: new Set([LOCAL_ORIGIN]),
        }),
    );
  const [revision, render] = useState(0),
    [loaded, setLoaded] = useState(false),
    [status, setStatus] = useState('Loading your private drawing…'),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [selected, setSelected] = useState(''),
    [editing, setEditing] = useState('');
  const [mark, setMark] = useState<{ tool: string; points: number[] }>();
  const marking = useRef(false);
  useEffect(() => {
    if (!mark) return;
    const t = setTimeout(() => setMark(undefined), 1400);
    return () => clearTimeout(t);
  }, [mark]);
  const transformer = useRef<Konva.Transformer>(null),
    textarea = useRef<HTMLTextAreaElement>(null),
    start = useRef<{ x: number; y: number }>(),
    erase = useRef<{ x: number; y: number }>(),
    pan = useRef<{ x: number; y: number }>();
  const stage = useRef<Konva.Stage>(null),
    surface = useRef<HTMLElement>(null),
    active = useRef<string>(),
    version = useRef(0),
    saved = useRef(0),
    inflight = useRef<Promise<void>>(),
    mounted = useRef(true),
    historyCallback = useRef(onHistory);
  historyCallback.current = onHistory;
  const closed = game.ready.includes(user.id) || game.endAt! <= game.serverNow;
  function remove() {
    if (!closed && selected) {
      undo.stopCapturing();
      deleteObjects(doc, [selected]);
      undo.stopCapturing();
      setSelected('');
    }
  }
  useImperativeHandle(ref, () => ({
    flush,
    undo: () => {
      if (!closed) undo.undo();
    },
    redo: () => {
      if (!closed) undo.redo();
    },
    remove,
    patch: (p) => {
      if (!closed && selected) patchObject(doc, selected, p);
    },
    duplicate: () => {
      const o = readObjects(doc).find((o) => o.id === selected);
      if (o && !closed) {
        undo.stopCapturing();
        addObject(doc, {
          ...o,
          id: crypto.randomUUID(),
          x: Math.min(600 - o.w, o.x + 12),
          y: Math.min(440 - o.h, o.y + 12),
          groupId: undefined,
        });
        undo.stopCapturing();
      }
    },
    layer: (forward) => {
      if (!closed) moveObjectsOneLayer(doc, new Set([selected]), forward);
    },
  }));
  useEffect(() => {
    mounted.current = true;
    const local = new IndexeddbPersistence(
      `syncteam-secret:${user.id}:${game.id}:${game.round}`,
      doc,
    );
    const history = () =>
      historyCallback.current({ undo: undo.undoStack.length > 0, redo: undo.redoStack.length > 0 });
    const update = (_u: Uint8Array, origin: unknown) => {
      render((n) => n + 1);
      if (origin !== REMOTE_ORIGIN) {
        version.current++;
        setStatus('Saved on this device · private');
      }
    };
    doc.on('updateV2', update);
    undo.on('stack-item-added', history);
    undo.on('stack-item-popped', history);
    undo.on('stack-cleared', history);
    Promise.all([
      local.whenSynced,
      api<{ state: string | null }>(`/game-sessions/${game.id}/draft`).then((r) => {
        if (r.state)
          Y.applyUpdateV2(
            doc,
            Uint8Array.from(atob(r.state), (c) => c.charCodeAt(0)),
            REMOTE_ORIGIN,
          );
      }),
    ])
      .then(() => {
        if (mounted.current) {
          setLoaded(true);
          setStatus('Your drawing is private.');
        }
      })
      .catch((e) => {
        if (mounted.current) setError(e.message);
      });
    return () => {
      mounted.current = false;
      doc.off('updateV2', update);
      undo.off('stack-item-added', history);
      undo.off('stack-item-popped', history);
      undo.off('stack-cleared', history);
      void local.destroy();
    };
  }, [doc, undo, game.id, game.round, user.id]);
  async function flush() {
    // Explicit Done/End waits for every mark present when it was clicked.
    // Concurrent callers recheck the single flight after waiting; they must
    // never all wake up and send duplicate full snapshots together.
    const target = version.current;
    while (saved.current < target) {
      if (inflight.current) {
        await inflight.current;
        continue;
      }
      const current = version.current;
      const sending = api(`/game-sessions/${game.id}/draft`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: Y.encodeStateAsUpdateV2(doc) as Uint8Array<ArrayBuffer>,
      }).then(() => {
        saved.current = current;
        if (mounted.current) {
          setStatus(
            current === version.current
              ? 'Saved privately to the server'
              : 'Saving your latest private marks…',
          );
          setError('');
        }
      });
      inflight.current = sending;
      try {
        await sending;
      } finally {
        if (inflight.current === sending) inflight.current = undefined;
      }
    }
  }
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => {
    if (!loaded || closed) return;
    const timer = setInterval(() => {
      if (inflight.current) return;
      void flushRef.current().catch((e) => {
        if (mounted.current) {
          setError(e.message);
          setStatus('Private copy retained on this device');
        }
      });
    }, 400);
    return () => clearInterval(timer);
  }, [loaded, closed]);
  function point() {
    const p = stage.current?.getPointerPosition();
    return p
      ? {
          x: Math.max(2, Math.min(598, (p.x * 600) / bounds.width)),
          y: Math.max(2, Math.min(438, (p.y * 440) / bounds.height)),
        }
      : null;
  }
  const objects = readObjects(doc),
    current = objects.find((o) => o.id === selected);
  useLayoutEffect(() => {
    const node = stage.current?.findOne('#' + selected);
    transformer.current?.nodes(
      node && tool === 'select' && !editing && !isEdge(current?.type ?? '') ? [node] : [],
    );
    onSelection(current);
    onObjects?.(objects);
  }, [selected, tool, editing, doc, revision, onObjects]);
  useEffect(() => {
    if (editing) {
      const frame = requestAnimationFrame(() => {
        textarea.current?.focus();
        textarea.current?.select();
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [editing]);
  function endpoint(p: { x: number; y: number }) {
    const node = [...readObjects(doc)]
      .reverse()
      .find(
        (o) =>
          !isEdge(o.type) &&
          o.type !== 'pen' &&
          p.x >= o.x - 12 &&
          p.x <= o.x + o.w + 12 &&
          p.y >= o.y - 12 &&
          p.y <= o.y + o.h + 12,
      );
    if (!node) return { ...p };
    const anchor = (['top', 'right', 'bottom', 'left'] as const)
      .map((a) => ({ a, p: anchorPoint(node, a) }))
      .sort(
        (a, b) => Math.hypot(a.p.x - p.x, a.p.y - p.y) - Math.hypot(b.p.x - p.x, b.p.y - p.y),
      )[0];
    return { ...anchor.p, id: node.id, anchor: anchor.a };
  }
  function eraseAt(a: { x: number; y: number }, b: { x: number; y: number }) {
    try {
      eraseSweep(
        doc,
        readObjects(doc),
        a,
        b,
        (width * 600) / game.area.w,
        () => true,
        (width * 440) / game.area.h,
      );
    } catch (e) {
      erase.current = undefined;
      setError((e as Error).message);
    }
  }
  function down(e: Konva.KonvaEventObject<PointerEvent>) {
    if (e.evt.target instanceof Element && e.evt.target.closest('textarea')) return;
    if (['text', 'sticky', 'comment'].includes(tool)) e.evt.preventDefault();
    surface.current?.focus({ preventScroll: true });
    if (!loaded || closed || e.evt.button !== 0) return;
    const p = point();
    if (!p) return;
    if (tool === 'hand') {
      pan.current = { x: e.evt.clientX, y: e.evt.clientY };
      return;
    }
    if (tool === 'select') {
      if (e.target === e.target.getStage()) setSelected('');
      return;
    }
    if (tool === 'laser' || tool === 'highlighter') {
      marking.current = true;
      setMark({ tool, points: [p.x, p.y, p.x + 0.01, p.y + 0.01] });
      return;
    }
    setEditing('');
    setSelected('');
    undo.stopCapturing();
    if (tool === 'eraser') {
      erase.current = p;
      eraseAt(p, p);
      return;
    }
    const kind = tool === 'highlighter' ? 'pen' : tool === 'comment' ? 'sticky' : tool;
    if (kind === 'image') return;
    const id = crypto.randomUUID(),
      text = ['text', 'sticky'].includes(kind);
    const w = text ? Math.min(200, 600 - p.x) : 1,
      h = text ? Math.min(kind === 'sticky' ? 150 : 55, 440 - p.y) : 1;
    addObject(doc, {
      id,
      type: kind as ObjectKind,
      x: p.x,
      y: p.y,
      w,
      h,
      stroke: color,
      fill: kind === 'sticky' ? '#ffdc58' : fill,
      textColor,
      strokeWidth: text ? 0 : tool === 'highlighter' ? Math.max(12, width) : width,
      opacity: tool === 'highlighter' ? 0.3 : opacity,
      text: text ? 'Write something…' : '',
      points: kind === 'pen' ? [0, 0, 0.01, 0.01] : [],
      ...(kind === 'pen' ? { brush: { v: 1 as const, kind: brush } } : {}),
    });
    setSelected(id);
    start.current = p;
    if (text) {
      setEditing(id);
      onTool('select');
    } else active.current = id;
  }
  function move(e?: Konva.KonvaEventObject<PointerEvent>) {
    if (pan.current && e) {
      onPan(e.evt.clientX - pan.current.x, e.evt.clientY - pan.current.y);
      pan.current = { x: e.evt.clientX, y: e.evt.clientY };
      return;
    }
    const p = point();
    if (!p || closed) return;
    if (tool === 'laser' || (tool === 'highlighter' && marking.current)) {
      setMark((m) => ({
        tool,
        points: tool === 'laser' ? [p.x, p.y] : [...(m?.points ?? []), p.x, p.y].slice(-192),
      }));
      return;
    }
    if (erase.current) {
      if (Math.hypot(p.x - erase.current.x, p.y - erase.current.y) > Math.max(0.5, width / 8)) {
        eraseAt(erase.current, p);
        if (erase.current) erase.current = p;
      }
      return;
    }
    const o = readObjects(doc).find((o) => o.id === active.current),
      a = start.current;
    if (!o || !a) return;
    if (o.type === 'pen') appendPenPoints(doc, o.id, [p.x - a.x, p.y - a.y]);
    else if (isEdge(o.type)) patchObject(doc, o.id, { w: p.x - a.x, h: p.y - a.y });
    else
      patchObject(doc, o.id, {
        x: Math.min(a.x, p.x),
        y: Math.min(a.y, p.y),
        w: Math.abs(p.x - a.x),
        h: Math.abs(p.y - a.y),
      });
  }
  function up() {
    const id = active.current,
      p = point();
    active.current = undefined;
    pan.current = undefined;
    marking.current = false;
    if (erase.current && p) {
      eraseAt(erase.current, p);
      erase.current = undefined;
    }
    const o = readObjects(doc).find((o) => o.id === id);
    if (o?.type === 'pen') {
      const xs = o.points.filter((_, i) => i % 2 === 0),
        ys = o.points.filter((_, i) => i % 2 === 1),
        x = Math.min(...xs),
        y = Math.min(...ys);
      patchObject(doc, o.id, {
        x: o.x + x,
        y: o.y + y,
        w: Math.max(1, Math.max(...xs) - x),
        h: Math.max(1, Math.max(...ys) - y),
        points: o.points.map((v, i) => v - (i % 2 ? y : x)),
      });
    } else if (o && isEdge(o.type)) {
      const a = endpoint({ x: o.x, y: o.y }),
        b = endpoint({ x: o.x + o.w, y: o.y + o.h });
      patchObject(doc, o.id, {
        x: a.x,
        y: a.y,
        w: b.x - a.x,
        h: b.y - a.y,
        fromId: 'id' in a ? a.id : undefined,
        toId: 'id' in b ? b.id : undefined,
        fromAnchor: 'anchor' in a ? a.anchor : undefined,
        toAnchor: 'anchor' in b ? b.anchor : undefined,
      });
      onTool('select');
    } else if (o) {
      if (o.w < 3 && o.h < 3)
        patchObject(doc, o.id, { w: Math.min(120, 600 - o.x), h: Math.min(90, 440 - o.y) });
      onTool('select');
    }
    undo.stopCapturing();
    void flush().catch((e) => setError(e.message));
  }
  return (
    <section
      ref={surface}
      tabIndex={0}
      className="private-drawing private-round-surface"
      aria-label="Your private round drawing"
      style={bounds as CSSProperties}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.target instanceof HTMLTextAreaElement) return;
        if ((e.ctrlKey || e.metaKey) && ['z', 'y'].includes(e.key.toLowerCase())) {
          e.stopPropagation();
          e.preventDefault();
          if (!closed) {
            if (e.shiftKey || e.key.toLowerCase() === 'y') undo.redo();
            else undo.undo();
          }
        }
        if (['Delete', 'Backspace'].includes(e.key)) {
          e.stopPropagation();
          e.preventDefault();
          remove();
        }
        if (e.key === 'Escape') {
          e.stopPropagation();
          setSelected('');
        }
      }}
    >
      <div className="private-drawing-area">
        <Stage
          ref={stage}
          width={bounds.width}
          height={bounds.height}
          scaleX={bounds.width / 600}
          scaleY={bounds.height / 440}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerLeave={up}
        >
          <Layer>
            {objects.map((o) => (
              <CanvasNodeView
                key={o.id}
                object={o}
                all={objects}
                editing={editing === o.id}
                detail
                hidden={false}
                draggable={tool === 'select' && !closed && !isEdge(o.type)}
                onSelect={(e) => {
                  if (tool === 'select') {
                    e.cancelBubble = true;
                    setSelected(o.id);
                  }
                }}
                onEdit={() => {
                  if (!closed && o.type !== 'pen') {
                    setSelected(o.id);
                    setEditing(o.id);
                  }
                }}
                onDragStart={() => undo.stopCapturing()}
                onDrag={(node, ended) => {
                  node.x(Math.max(o.w / 2, Math.min(600 - o.w / 2, node.x())));
                  node.y(Math.max(o.h / 2, Math.min(440 - o.h / 2, node.y())));
                  if (ended) {
                    patchObject(doc, o.id, { x: node.x() - o.w / 2, y: node.y() - o.h / 2 });
                    undo.stopCapturing();
                  }
                }}
                onTransform={(node) => {
                  const sx = node.scaleX(),
                    sy = node.scaleY(),
                    w = Math.max(1, o.w * sx),
                    h = Math.max(1, o.h * sy);
                  node.scale({ x: 1, y: 1 });
                  patchObject(doc, o.id, {
                    x: Math.max(0, Math.min(600 - w, node.x() - w / 2)),
                    y: Math.max(0, Math.min(440 - h, node.y() - h / 2)),
                    w,
                    h,
                    rotation: node.rotation(),
                    ...(o.type === 'pen'
                      ? { points: o.points.map((v, i) => v * (i % 2 ? sy : sx)) }
                      : {}),
                  });
                  undo.stopCapturing();
                }}
              />
            ))}
            {mark &&
              (mark.tool === 'laser' ? (
                <Circle
                  x={mark.points[0]}
                  y={mark.points[1]}
                  radius={5}
                  fill="#de4f62"
                  listening={false}
                />
              ) : (
                <Line
                  points={mark.points}
                  stroke={color}
                  strokeWidth={Math.max(12, width)}
                  opacity={0.3}
                  lineCap="round"
                  listening={false}
                />
              ))}
            <Transformer
              ref={transformer}
              rotateEnabled={false}
              flipEnabled={false}
              boundBoxFunc={(old, b) =>
                b.width < 4 ||
                b.height < 4 ||
                b.x < 0 ||
                b.y < 0 ||
                b.x + b.width > bounds.width ||
                b.y + b.height > bounds.height
                  ? old
                  : b
              }
            />
          </Layer>
        </Stage>
      </div>
      {editing && current && (
        <textarea
          ref={textarea}
          aria-label="Edit private object text"
          className="private-text-editor"
          style={{
            left: (current.x * bounds.width) / 600,
            top: (current.y * bounds.height) / 440,
            width: (current.w * bounds.width) / 600,
            height: (current.h * bounds.height) / 440,
            fontSize: (current.fontSize * bounds.width) / 600,
            textAlign: current.align,
            background: current.type === 'text' ? 'transparent' : current.fill,
            color: current.textColor ?? current.stroke,
          }}
          value={current.text}
          onChange={(e) => editText(doc, current.id, e.target.value.slice(0, 20000))}
          onBlur={() => {
            setEditing('');
            undo.stopCapturing();
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (
              !e.nativeEvent.isComposing &&
              (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey))
            ) {
              e.preventDefault();
              setEditing('');
              undo.stopCapturing();
            }
          }}
        />
      )}
      <div className="private-round-status">
        <span role="status">{status}</span>
        <button
          disabled={closed || !loaded || busy}
          onClick={async () => {
            setBusy(true);
            try {
              await flush();
              await onReady();
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {game.ready.includes(user.id)
            ? 'Ready · waiting for the timer'
            : busy
              ? 'Saving…'
              : 'Done drawing'}
        </button>
      </div>
      {error && (
        <p className="private-round-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
});
