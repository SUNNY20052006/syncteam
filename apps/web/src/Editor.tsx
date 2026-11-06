import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Stage,
  Layer,
  Group,
  Rect,
  Ellipse,
  Line,
  Arrow,
  Text,
  Transformer,
  Path,
} from 'react-konva';
import type Konva from 'konva';
import {
  ArrowLeft,
  ChevronDown,
  MousePointer2,
  Hand,
  Pencil,
  Type,
  Square,
  Circle,
  Diamond,
  StickyNote,
  GitBranch,
  Eraser,
  Undo2,
  Redo2,
  Plus,
  Minus,
  Maximize2,
  Share2,
  Download,
  X,
  Link,
  Copy,
  Check,
  Layers,
  Trash2,
  ArrowUpToLine,
  ArrowDownToLine,
  WifiOff,
  Loader2,
  Keyboard,
  Bold,
  Italic,
  AlignLeft,
  AlignCenter,
  AlignRight,
  MoveUpRight,
  Database,
  Triangle,
  FileText,
  Play,
  CornerDownRight,
  Palette,
} from 'lucide-react';
import {
  addObject,
  patchObject,
  readObjects,
  objectsMap,
  deleteObjects,
  editText,
  connectionPathPoints,
  objectBounds,
  boardBounds,
  simplify,
  LOCAL_ORIGIN,
  type CanvasObject,
  type ObjectKind,
} from '@syncteam/shared';
import { Collaboration } from './collaboration';
import { api, type Board, type User } from './api';
import { InvitationsButton } from './Invitations';
import { colorChannel, primaryColorFor, textColorFor } from './colors';
import { labelConfig, shapePath, shapeDetailPath } from './canvas-presentation';
import { exportSvg } from './svg';
import { measureLabel } from './text-layout';
type Tool =
  | 'select'
  | 'hand'
  | 'pen'
  | 'text'
  | 'rectangle'
  | 'ellipse'
  | 'diamond'
  | 'sticky'
  | 'connector'
  | 'eraser'
  | 'rounded'
  | 'terminal'
  | 'database'
  | 'document'
  | 'input'
  | 'triangle'
  | 'line';
type Point = { x: number; y: number };
const palette = ['#ede9fe', '#dff1eb', '#fff0bd', '#fce1db', '#e2ecfc', '#ffffff', '#32323d'];
const tools: { id: Tool; icon: typeof Square; label: string; key?: string }[] = [
  { id: 'select', icon: MousePointer2, label: 'Select', key: 'V' },
  { id: 'hand', icon: Hand, label: 'Pan', key: 'H' },
  { id: 'pen', icon: Pencil, label: 'Pen', key: 'P' },
  { id: 'text', icon: Type, label: 'Text', key: 'T' },
  { id: 'rectangle', icon: Square, label: 'Rectangle', key: 'R' },
  { id: 'ellipse', icon: Circle, label: 'Ellipse', key: 'O' },
  { id: 'diamond', icon: Diamond, label: 'Decision', key: 'D' },
  { id: 'sticky', icon: StickyNote, label: 'Sticky note', key: 'S' },
  { id: 'connector', icon: GitBranch, label: 'Connect two nodes', key: 'C' },
  { id: 'eraser', icon: Eraser, label: 'Object eraser', key: 'E' },
];
export function Editor({
  boardId,
  user,
  onBack,
}: {
  boardId: string;
  user: User;
  onBack: () => void;
}) {
  const [collab] = useState(() => new Collaboration(boardId, user.id));
  const [, refresh] = useState(0);
  const [board, setBoard] = useState<Board | null>(null),
    [error, setError] = useState(''),
    [tool, setTool] = useState<Tool>('select');
  const [selected, setSelected] = useState<string[]>([]),
    [editing, setEditing] = useState<string | null>(null),
    [share, setShare] = useState(false),
    [help, setHelp] = useState(false),
    [library, setLibrary] = useState(false),
    [exportOpen, setExportOpen] = useState(false);
  const [propertiesOpen, setPropertiesOpen] = useState(false);
  const [view, setView] = useState({ x: 170, y: 120, scale: 1 }),
    [size, setSize] = useState({ w: innerWidth, h: innerHeight - 76 });
  const [fill, setFill] = useState('#ede9fe'),
    [fillChosen, setFillChosen] = useState(false),
    [textColor, setTextColor] = useState('#393642'),
    [stroke, setStroke] = useState('#7870a8'),
    [width, setWidth] = useState(2),
    [opacity, setOpacity] = useState(1),
    [grid, setGrid] = useState(false),
    [space, setSpace] = useState(false);
  const [marquee, setMarquee] = useState<{ start: Point; end: Point } | null>(null),
    [connecting, setConnecting] = useState<string | null>(null);
  const container = useRef<HTMLDivElement>(null),
    textEditor = useRef<HTMLTextAreaElement>(null),
    stage = useRef<Konva.Stage>(null),
    transformer = useRef<Konva.Transformer>(null);
  const drawing = useRef<{ id: string; start: Point; type: Tool } | null>(null),
    objectsRef = useRef<CanvasObject[]>([]),
    dragStarts = useRef<CanvasObject[]>([]);
  const all = readObjects(collab.doc);
  objectsRef.current = all;
  const current = all.find((o) => o.id === selected[0]);
  const selectedObjects = all.filter((o) => selected.includes(o.id));
  const channel = colorChannel(current?.type ?? tool);
  const primaryColor = current
    ? primaryColorFor(current)
    : channel === 'stroke'
      ? stroke
      : channel === 'textColor'
        ? textColor
        : tool === 'sticky' && !fillChosen
          ? '#fff0bd'
          : fill;
  const mixedColors = selectedObjects.some((o) => primaryColorFor(o) !== primaryColor);
  const colorLabel = selectedObjects.some((o) => colorChannel(o.type) !== channel)
    ? 'Object color'
    : channel === 'stroke'
      ? 'Stroke color'
      : channel === 'textColor'
        ? 'Text color'
        : 'Fill color';
  const editable =
    !!board && board.role !== 'viewer' && !board.archived && collab.status !== 'denied';
  useEffect(() => {
    if (!editing) return;
    const timer = setTimeout(() => {
      textEditor.current?.focus();
      textEditor.current?.select();
    }, 0);
    return () => clearTimeout(timer);
  }, [editing]);
  const visible = all.filter((o) => {
    if (o.type === 'connector' || o.type === 'line' || selected.includes(o.id)) return true;
    const radius = Math.hypot(o.w, o.h);
    return (
      (o.x + radius) * view.scale + view.x > -100 &&
      (o.y + radius) * view.scale + view.y > -100 &&
      (o.x - radius) * view.scale + view.x < size.w + 100 &&
      (o.y - radius) * view.scale + view.y < size.h + 100
    );
  });
  useEffect(() => {
    const unsubscribe = collab.subscribe(() => refresh((n) => n + 1));
    const resize = () =>
      setSize({
        w: container.current?.clientWidth ?? innerWidth,
        h: container.current?.clientHeight ?? innerHeight - 76,
      });
    const observer = new ResizeObserver(resize);
    if (container.current) observer.observe(container.current);
    resize();
    api<{ board: Board }>(`/boards/${boardId}`)
      .then((data) => {
        setBoard(data.board);
        localStorage.setItem(`syncteam-board:${user.id}:${boardId}`, JSON.stringify(data.board));
      })
      .catch((e) => {
        const cached = localStorage.getItem(`syncteam-board:${user.id}:${boardId}`);
        if (cached && !navigator.onLine) setBoard(JSON.parse(cached));
        else setError(e.message);
      });
    return () => {
      unsubscribe();
      observer.disconnect();
      collab.destroy();
    };
  }, [collab]);
  useEffect(() => {
    if (collab.status !== 'synced' || !board || board.role !== 'owner') return;
    const template = sessionStorage.getItem(`syncteam-template:${boardId}`);
    if (!template) return;
    sessionStorage.removeItem(`syncteam-template:${boardId}`);
    if (objectsMap(collab.doc).size) return;
    seedTemplate(collab, template);
    setView({ x: 170, y: 150, scale: 0.9 });
  }, [collab.status, board]);
  useEffect(() => {
    const tr = transformer.current;
    if (!tr || !stage.current) return;
    tr.nodes(
      selected.map((id) => stage.current!.findOne(`#${id}`)).filter(Boolean) as Konva.Node[],
    );
    tr.getLayer()?.batchDraw();
  }, [selected, visible.length, tool]);
  function remove() {
    if (!editable) return;
    collab.undo.stopCapturing();
    deleteObjects(collab.doc, selected);
    setSelected([]);
    setEditing(null);
  }
  function copy() {
    sessionStorage.setItem(
      'syncteam-clipboard',
      JSON.stringify(all.filter((o) => selected.includes(o.id))),
    );
  }
  function paste() {
    if (!editable) return;
    try {
      const data = JSON.parse(
        sessionStorage.getItem('syncteam-clipboard') ?? '[]',
      ) as CanvasObject[];
      const ids = new Map(data.map((o) => [o.id, crypto.randomUUID()]));
      collab.undo.stopCapturing();
      collab.doc.transact(() => {
        for (const o of data)
          addObject(collab.doc, {
            ...o,
            id: ids.get(o.id)!,
            x: o.x + 30,
            y: o.y + 30,
            fromId: ids.get(o.fromId ?? ''),
            toId: ids.get(o.toId ?? ''),
          });
      }, LOCAL_ORIGIN);
      setSelected([...ids.values()]);
    } catch {
      setError('Could not paste these objects.');
    }
  }
  useEffect(() => {
    function down(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)
        return;
      const mod = e.ctrlKey || e.metaKey;
      if (e.code === 'Space') {
        e.preventDefault();
        setSpace(true);
        return;
      }
      if (e.key === 'Escape') {
        setSelected([]);
        setEditing(null);
        setConnecting(null);
        setTool('select');
        setShare(false);
        setHelp(false);
        return;
      }
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (editable) {
          if (e.shiftKey) collab.undo.redo();
          else collab.undo.undo();
        }
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        if (editable) collab.undo.redo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        copy();
        return;
      }
      if (mod && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        paste();
        return;
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        copy();
        paste();
        return;
      }
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelected(all.map((o) => o.id));
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        remove();
        return;
      }
      if (e.key === '?') {
        setHelp(true);
        return;
      }
      const found = tools.find((t) => t.key?.toLowerCase() === e.key.toLowerCase());
      if (found && !mod) {
        setTool(found.id);
        if (!['select', 'hand'].includes(found.id)) setSelected([]);
        setEditing(null);
      }
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpace(false);
    };
    const blur = () => setSpace(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [selected, all, editable]);
  const world = (): Point => {
    const p = stage.current?.getPointerPosition() ?? { x: 0, y: 0 };
    return { x: (p.x - view.x) / view.scale, y: (p.y - view.y) / view.scale };
  };
  const snap = (value: number) => (grid ? Math.round(value / 20) * 20 : value);
  function pointerDown(e: Konva.KonvaEventObject<PointerEvent>) {
    if (e.evt.button > 0 || tool === 'hand' || space || !editable) return;
    if (e.target !== e.target.getStage()) return;
    const p = world();
    setEditing(null);
    if (tool === 'select') {
      setSelected(e.evt.shiftKey ? selected : []);
      setMarquee({ start: p, end: p });
      return;
    }
    if (tool === 'connector' || tool === 'eraser') return;
    collab.undo.stopCapturing();
    const id = crypto.randomUUID();
    addObject(collab.doc, {
      id,
      type: tool as ObjectKind,
      x: snap(p.x),
      y: snap(p.y),
      w: ['text', 'sticky'].includes(tool) ? 220 : tool === 'pen' ? 1 : 0,
      h: tool === 'sticky' ? 200 : tool === 'text' ? 50 : tool === 'pen' ? 1 : 0,
      fill: tool === 'sticky' && !fillChosen ? '#fff0bd' : fill,
      textColor: tool === 'text' ? textColor : undefined,
      stroke,
      strokeWidth: tool === 'text' || tool === 'sticky' ? 0 : width,
      opacity,
      align: tool === 'text' || tool === 'sticky' ? 'left' : 'center',
      text: tool === 'sticky' ? 'Your next great idea…' : tool === 'text' ? 'Write something…' : '',
      points: tool === 'pen' ? [0, 0] : [],
    });
    setSelected([id]);
    if (tool === 'text' || tool === 'sticky') {
      setTool('select');
      setEditing(id);
    } else drawing.current = { id, start: p, type: tool };
  }
  function pointerMove() {
    const p = world();
    collab.awareness(p, selected);
    if (marquee) {
      setMarquee({ ...marquee, end: p });
      return;
    }
    const draw = drawing.current;
    if (!draw) return;
    if (draw.type === 'pen') {
      const o = objectsMap(collab.doc).get(draw.id);
      const points = (o?.get('points') ?? []) as number[];
      const x = p.x - draw.start.x,
        y = p.y - draw.start.y;
      if (Math.hypot(x - (points.at(-2) ?? 0), y - (points.at(-1) ?? 0)) > 1.5 / view.scale)
        patchObject(collab.doc, draw.id, { points: [...points, x, y] });
    } else if (draw.type === 'line')
      patchObject(collab.doc, draw.id, {
        w: snap(p.x - draw.start.x),
        h: snap(p.y - draw.start.y),
      });
    else
      patchObject(collab.doc, draw.id, {
        x: snap(Math.min(draw.start.x, p.x)),
        y: snap(Math.min(draw.start.y, p.y)),
        w: snap(Math.abs(p.x - draw.start.x)),
        h: snap(Math.abs(p.y - draw.start.y)),
      });
  }
  function pointerUp() {
    if (marquee) {
      const x = Math.min(marquee.start.x, marquee.end.x),
        y = Math.min(marquee.start.y, marquee.end.y),
        w = Math.abs(marquee.start.x - marquee.end.x),
        h = Math.abs(marquee.start.y - marquee.end.y);
      setSelected([
        ...new Set([
          ...selected,
          ...all
            .filter((o) => {
              const bounds = objectBounds(o, all);
              return (
                bounds.x >= x &&
                bounds.y >= y &&
                bounds.x + bounds.w <= x + w &&
                bounds.y + bounds.h <= y + h
              );
            })
            .map((o) => o.id),
        ]),
      ]);
      setMarquee(null);
    }
    const draw = drawing.current;
    if (!draw) return;
    const o = readObjects(collab.doc).find((v) => v.id === draw.id);
    if (o?.type === 'pen') {
      const points = simplify(o.points, 1 / view.scale);
      const xs = points.filter((_, i) => i % 2 === 0),
        ys = points.filter((_, i) => i % 2 === 1),
        minX = Math.min(...xs),
        minY = Math.min(...ys);
      patchObject(collab.doc, o.id, {
        x: o.x + minX,
        y: o.y + minY,
        w: Math.max(1, Math.max(...xs) - minX),
        h: Math.max(1, Math.max(...ys) - minY),
        points: points.map((v, i) => v - (i % 2 ? minY : minX)),
      });
    } else if (o && Math.abs(o.w) < 5 && Math.abs(o.h) < 5)
      patchObject(collab.doc, o.id, { w: 180, h: draw.type === 'ellipse' ? 120 : 100 });
    drawing.current = null;
    collab.undo.stopCapturing();
    if (draw.type !== 'pen') setTool('select');
  }
  function selectObject(o: CanvasObject, e: Konva.KonvaEventObject<PointerEvent>) {
    if (space || tool === 'hand') return;
    e.cancelBubble = true;
    if (tool === 'eraser' && editable) {
      deleteObjects(collab.doc, [o.id]);
      return;
    }
    if (tool === 'connector' && editable && !['connector', 'pen', 'line'].includes(o.type)) {
      if (!connecting) {
        setConnecting(o.id);
        setSelected([o.id]);
      } else if (connecting !== o.id) {
        const source = all.find((n) => n.id === connecting)!;
        const forward = o.x >= source.x;
        addObject(collab.doc, {
          id: crypto.randomUUID(),
          type: 'connector',
          x: source.x + source.w,
          y: source.y + source.h / 2,
          w: o.x - source.x - source.w,
          h: o.y + o.h / 2 - source.y - source.h / 2,
          fromId: source.id,
          toId: o.id,
          fromAnchor: forward ? 'right' : 'left',
          toAnchor: forward ? 'left' : 'right',
          routing: 'elbow',
          fill: '#ffffff',
          stroke,
          strokeWidth: width,
        });
        setConnecting(null);
        setTool('select');
      }
      return;
    }
    if (tool !== 'select') return;
    if (e.evt.shiftKey)
      setSelected(
        selected.includes(o.id) ? selected.filter((id) => id !== o.id) : [...selected, o.id],
      );
    else if (!selected.includes(o.id)) setSelected([o.id]);
  }
  function zoom(scale: number, center = { x: size.w / 2, y: size.h / 2 }) {
    scale = Math.max(0.1, Math.min(4, scale));
    setView({
      x: center.x - ((center.x - view.x) / view.scale) * scale,
      y: center.y - ((center.y - view.y) / view.scale) * scale,
      scale,
    });
  }
  function fit() {
    if (!all.length) {
      setView({ x: size.w / 2 - 200, y: size.h / 2 - 150, scale: 1 });
      return;
    }
    const bounds = boardBounds(all);
    const left = size.w < 600 ? 65 : 100,
      right = size.w < 600 ? 25 : 270;
    const top = 70,
      bottom = 80;
    const scale = Math.max(
      0.1,
      Math.min(
        1.5,
        (size.w - left - right) / Math.max(1, bounds.w),
        (size.h - top - bottom) / Math.max(1, bounds.h),
      ),
    );
    setView({
      x: left + (size.w - left - right) / 2 - (bounds.x + bounds.w / 2) * scale,
      y: top + (size.h - top - bottom) / 2 - (bounds.y + bounds.h / 2) * scale,
      scale,
    });
  }
  function patchSelected(patch: Partial<CanvasObject>) {
    if (!editable) return;
    collab.doc.transact(() => {
      selected.forEach((id) => patchObject(collab.doc, id, patch));
    }, LOCAL_ORIGIN);
  }
  function changeColor(color: string) {
    if (!editable) return;
    collab.undo.stopCapturing();
    const channels = new Set(
      selectedObjects.length ? selectedObjects.map((o) => colorChannel(o.type)) : [channel],
    );
    if (channels.has('fill')) {
      setFill(color);
      setFillChosen(true);
    }
    if (channels.has('stroke')) setStroke(color);
    if (channels.has('textColor')) setTextColor(color);
    collab.doc.transact(() => {
      selectedObjects.forEach((o) =>
        patchObject(collab.doc, o.id, { [colorChannel(o.type)]: color }),
      );
    }, LOCAL_ORIGIN);
    collab.undo.stopCapturing();
  }
  function reorder(front: boolean) {
    if (!editable) return;
    collab.doc.transact(() => {
      const order = collab.doc.getArray<string>('order');
      for (let i = order.length - 1; i >= 0; i--)
        if (selected.includes(order.get(i))) order.delete(i, 1);
      order.insert(front ? order.length : 0, selected);
    }, LOCAL_ORIGIN);
  }
  async function rename() {
    if (board?.role !== 'owner') return;
    const title = prompt('Canvas name', board.title);
    if (!title?.trim()) return;
    try {
      await api(`/boards/${boardId}`, { method: 'PATCH', body: JSON.stringify({ title }) });
      setBoard({ ...board, title });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function exportBoard(format: 'png' | 'svg' | 'json') {
    setExportOpen(false);
    const name = (board?.title ?? 'SyncTeam').replace(/[^a-z0-9 -]/gi, '');
    if (format === 'png') {
      if (!stage.current) return;
      const overlay = stage.current.find('.export-hide');
      overlay.forEach((node) => node.hide());
      const url = stage.current.toDataURL({ pixelRatio: 2 });
      overlay.forEach((node) => node.show());
      download(url, `${name}.png`);
    } else {
      const data =
        format === 'json'
          ? JSON.stringify({ format: 'syncteam', version: 1, objects: all }, null, 2)
          : exportSvg(all, measureLabel);
      const url = URL.createObjectURL(
        new Blob([data], { type: format === 'json' ? 'application/json' : 'image/svg+xml' }),
      );
      download(url, `${name}.${format}`);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }
  const editingObject = all.find((o) => o.id === editing);
  const editingLabel = editingObject ? labelConfig(editingObject, all) : undefined;
  const editingEdge = editingObject?.type === 'connector' || editingObject?.type === 'line';
  const uniquePeers = [...new Map(collab.peers.map((p) => [p.userId, p])).values()];
  const statusText =
    collab.status === 'synced'
      ? 'All changes synced'
      : collab.status === 'denied'
        ? 'Local copy retained'
        : collab.status === 'offline'
          ? 'Offline, changes saved on this device'
          : collab.status === 'connecting'
            ? 'Connecting…'
            : 'Syncing changes…';
  return (
    <div className="editor">
      <header className="editor-top">
        <div className="editor-breadcrumb">
          <button className="back-button" onClick={onBack} aria-label="Back to canvases">
            <ArrowLeft size={18} />
          </button>
          <div className="editor-brand">
            s<span>✦</span>
          </div>
          <span className="slash">/</span>
          <button className="title-button" onClick={rename}>
            <strong>{board?.title ?? 'Your canvas'}</strong>
            {board?.role === 'owner' && <ChevronDown size={14} />}
          </button>
          <span className="board-access">
            {board?.role === 'viewer' || board?.archived ? 'View only' : 'Team canvas'}
          </span>
        </div>
        <div className="editor-actions">
          <InvitationsButton />
          <div className={`sync-status status-${collab.status}`}>
            {collab.status === 'offline' ? (
              <WifiOff size={13} />
            ) : collab.status === 'synced' ? (
              <span className="status-dot" />
            ) : (
              <Loader2 size={13} className="spin" />
            )}
            <span>
              {statusText}
              {collab.pending > 0 ? ` · ${collab.pending}` : ''}
            </span>
          </div>
          <div className="presence-avatars">
            {(uniquePeers.length
              ? uniquePeers
              : [{ userId: user.id, name: user.displayName, color: user.avatarColor }]
            ).map((p) => (
              <span
                key={p.userId}
                className="avatar"
                style={{ background: p.color }}
                title={`${p.name}${p.userId === user.id ? ' (you)' : ''}`}
              >
                {p.name[0]}
              </span>
            ))}
          </div>
          <div className="export-wrap">
            <button
              className="icon-button export-button"
              onClick={() => setExportOpen(!exportOpen)}
              title="Export canvas"
              aria-label="Export canvas"
            >
              <Download size={18} />
            </button>
            {exportOpen && (
              <div className="dropdown export-menu">
                <button onClick={() => exportBoard('png')}>PNG · current view</button>
                <button onClick={() => exportBoard('svg')}>SVG · entire canvas</button>
                <button onClick={() => exportBoard('json')}>JSON · local backup</button>
              </div>
            )}
          </div>
          <button className="button primary share-button" onClick={() => setShare(true)}>
            <Share2 size={15} />
            Share canvas
          </button>
        </div>
      </header>
      <div
        className={`canvas-shell cursor-${space ? 'hand' : tool}`}
        ref={container}
        style={{
          backgroundSize: `${20 * view.scale}px ${20 * view.scale}px`,
          backgroundPosition: `${view.x}px ${view.y}px`,
        }}
      >
        <div className="canvas-label">YOUR IDEAS LOOK GOOD HERE</div>
        <Stage
          ref={stage}
          width={size.w}
          height={size.h}
          x={view.x}
          y={view.y}
          scaleX={view.scale}
          scaleY={view.scale}
          draggable={tool === 'hand' || space}
          onDragEnd={(e) => {
            if (e.target === stage.current) setView({ ...view, x: e.target.x(), y: e.target.y() });
          }}
          onPointerDown={pointerDown}
          onPointerMove={pointerMove}
          onPointerUp={pointerUp}
          onWheel={(e) => {
            e.evt.preventDefault();
            if (e.evt.ctrlKey || e.evt.metaKey || Math.abs(e.evt.deltaY) >= 50)
              zoom(
                view.scale * Math.exp(-e.evt.deltaY * 0.0025),
                stage.current!.getPointerPosition()!,
              );
            else setView({ ...view, x: view.x - e.evt.deltaX, y: view.y - e.evt.deltaY });
          }}
        >
          <Layer>
            {visible.map((o) => (
              <CanvasNode
                key={o.id}
                object={o}
                all={all}
                selected={selected.includes(o.id)}
                editing={editing === o.id}
                draggable={editable && tool === 'select' && !space && o.type !== 'connector'}
                onSelect={(e) => selectObject(o, e)}
                onEdit={() => {
                  if (editable && tool === 'select' && o.type !== 'pen') {
                    setEditing(o.id);
                    setSelected([o.id]);
                  }
                }}
                onDragStart={() => {
                  collab.undo.stopCapturing();
                  dragStarts.current = all.filter((n) => selected.includes(n.id) || n.id === o.id);
                }}
                onDrag={(node) => {
                  const x = snap(node.x() - o.w / 2),
                    y = snap(node.y() - o.h / 2);
                  const original = dragStarts.current.find((n) => n.id === o.id);
                  collab.doc.transact(() => {
                    patchObject(collab.doc, o.id, { x, y });
                    if (original)
                      for (const other of dragStarts.current)
                        if (other.id !== o.id)
                          patchObject(collab.doc, other.id, {
                            x: other.x + x - original.x,
                            y: other.y + y - original.y,
                          });
                  }, LOCAL_ORIGIN);
                }}
                onTransform={(node) => {
                  if (o.type === 'line') {
                    const matrix = node.getTransform();
                    const start = matrix.point({ x: 0, y: 0 }),
                      end = matrix.point({ x: o.w, y: o.h });
                    node.scaleX(1);
                    node.scaleY(1);
                    node.rotation(0);
                    patchObject(collab.doc, o.id, {
                      x: start.x,
                      y: start.y,
                      w: end.x - start.x,
                      h: end.y - start.y,
                      rotation: 0,
                    });
                    return;
                  }
                  const sx = node.scaleX(),
                    sy = node.scaleY();
                  const minimum = o.type === 'pen' ? 1 : 10;
                  const w = Math.max(minimum, o.w * node.scaleX()),
                    h = Math.max(minimum, o.h * node.scaleY());
                  node.scaleX(1);
                  node.scaleY(1);
                  patchObject(collab.doc, o.id, {
                    x: node.x() - w / 2,
                    y: node.y() - h / 2,
                    w,
                    h,
                    rotation: node.rotation(),
                    ...(o.type === 'pen'
                      ? { points: o.points.map((value, i) => value * (i % 2 ? sy : sx)) }
                      : {}),
                  });
                }}
              />
            ))}
          </Layer>
          <Layer name="export-hide">
            <Transformer
              ref={transformer}
              visible={editable && tool === 'select' && !editing}
              rotateEnabled
              onTransformStart={() => collab.undo.stopCapturing()}
              onTransformEnd={() => collab.undo.stopCapturing()}
              borderStroke="#8a70d6"
              anchorStroke="#8a70d6"
              anchorFill="#fff"
              anchorSize={8}
              anchorCornerRadius={2}
              borderStrokeWidth={1.5}
              flipEnabled={false}
              boundBoxFunc={(old, next) =>
                selectedObjects.length &&
                selectedObjects.every((o) => o.type === 'line' || o.type === 'pen')
                  ? Math.max(Math.abs(next.width), Math.abs(next.height)) < 10 ||
                    Math.min(Math.abs(next.width), Math.abs(next.height)) < 1
                    ? old
                    : next
                  : Math.abs(next.width) < 10 || Math.abs(next.height) < 10
                    ? old
                    : next
              }
            />
            {marquee && (
              <Rect
                x={Math.min(marquee.start.x, marquee.end.x)}
                y={Math.min(marquee.start.y, marquee.end.y)}
                width={Math.abs(marquee.end.x - marquee.start.x)}
                height={Math.abs(marquee.end.y - marquee.start.y)}
                fill="#8a70d620"
                stroke="#8a70d6"
                strokeWidth={1 / view.scale}
              />
            )}
            {collab.peers
              .filter((p) => p.userId !== user.id)
              .map((p) => (
                <Group key={p.clientId}>
                  {p.selection.map((id) => {
                    const o = all.find((n) => n.id === id);
                    const bounds = o ? objectBounds(o, all) : undefined;
                    return bounds ? (
                      <Rect
                        key={id}
                        x={bounds.x - 5}
                        y={bounds.y - 5}
                        width={bounds.w + 10}
                        height={bounds.h + 10}
                        stroke={p.color}
                        dash={[5, 3]}
                        strokeWidth={1.5 / view.scale}
                        listening={false}
                      />
                    ) : null;
                  })}
                  {p.cursor && (
                    <Group
                      x={p.cursor.x}
                      y={p.cursor.y}
                      scaleX={1 / view.scale}
                      scaleY={1 / view.scale}
                      listening={false}
                    >
                      <Line
                        points={[0, 0, 4, 19, 9, 12, 17, 10]}
                        closed
                        fill={p.color}
                        stroke="#fff"
                        strokeWidth={1.5}
                      />
                      <Rect
                        x={14}
                        y={16}
                        width={p.name.length * 7 + 16}
                        height={24}
                        fill={p.color}
                        cornerRadius={5}
                      />
                      <Text x={22} y={22} text={p.name} fontSize={12} fill="#fff" />
                    </Group>
                  )}
                </Group>
              ))}
          </Layer>
        </Stage>
        {editingObject && (
          <textarea
            ref={textEditor}
            className="canvas-text-editor"
            aria-label="Edit object text"
            style={{
              left: view.x + (editingEdge ? editingLabel!.x : editingObject.x) * view.scale,
              top: view.y + (editingEdge ? editingLabel!.y : editingObject.y) * view.scale,
              width: Math.max(
                100,
                (editingEdge ? editingLabel!.width : editingObject.w) * view.scale,
              ),
              height: Math.max(
                50,
                (editingEdge
                  ? editingObject.fontSize * 1.4 * editingObject.text.split('\n').length
                  : editingObject.h) * view.scale,
              ),
              fontSize: editingObject.fontSize * view.scale,
              textAlign: editingObject.align,
              fontWeight: editingObject.bold ? 'bold' : 'normal',
              fontStyle: editingObject.italic ? 'italic' : 'normal',
              color: textColorFor(editingObject),
              background: ['text', 'connector', 'line'].includes(editingObject.type)
                ? '#fffefa'
                : editingObject.fill,
              padding: (editingEdge ? 0 : 12) * view.scale,
              transform: `rotate(${editingEdge ? 0 : editingObject.rotation}deg)`,
            }}
            value={editingObject.text}
            onChange={(e) => editText(collab.doc, editingObject.id, e.target.value.slice(0, 20000))}
            onBlur={() => {
              setEditing(null);
              collab.undo.stopCapturing();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
                e.preventDefault();
                setEditing(null);
              }
            }}
          />
        )}
        <div className="toolbar floating-panel">
          {tools.map((t, i) => (
            <div key={t.id}>
              {i === 2 || i === 9 ? <div className="tool-divider" /> : null}
              <button
                className={`tool-button ${tool === t.id ? 'active' : ''}`}
                title={`${t.label} (${t.key})`}
                aria-label={t.label}
                disabled={!editable && !['select', 'hand'].includes(t.id)}
                onClick={() => {
                  setTool(t.id);
                  if (!['select', 'hand'].includes(t.id)) setSelected([]);
                  setEditing(null);
                  setConnecting(null);
                }}
              >
                <t.icon size={20} />
                <span className="tool-tooltip">
                  {t.label}
                  <kbd>{t.key}</kbd>
                </span>
              </button>
            </div>
          ))}
          <div className="tool-divider" />
          <button
            className={`tool-button ${library ? 'active' : ''}`}
            title="Flowchart shapes"
            aria-label="Flowchart shapes"
            onClick={() => setLibrary(!library)}
          >
            <Layers size={20} />
          </button>
        </div>
        {library && (
          <div className="shape-library floating-panel">
            <div className="panel-heading">
              BUILD A FLOW
              <button className="icon-button" onClick={() => setLibrary(false)}>
                <X size={14} />
              </button>
            </div>
            {(
              [
                { id: 'rectangle', icon: Square, label: 'Process' },
                { id: 'diamond', icon: Diamond, label: 'Decision' },
                { id: 'terminal', icon: Play, label: 'Start / end' },
                { id: 'input', icon: CornerDownRight, label: 'Input / output' },
                { id: 'database', icon: Database, label: 'Database' },
                { id: 'document', icon: FileText, label: 'Document' },
                { id: 'triangle', icon: Triangle, label: 'Triangle' },
                { id: 'rounded', icon: Square, label: 'Rounded' },
                { id: 'line', icon: MoveUpRight, label: 'Line' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                disabled={!editable}
                className={tool === t.id ? 'active' : ''}
                onClick={() => {
                  setTool(t.id);
                  setSelected([]);
                  setEditing(null);
                  setConnecting(null);
                }}
              >
                <t.icon size={18} />
                {t.label}
              </button>
            ))}
          </div>
        )}
        <button
          className="mobile-style-toggle floating-panel"
          aria-label="Canvas style"
          aria-expanded={propertiesOpen}
          onClick={() => setPropertiesOpen(!propertiesOpen)}
        >
          <Palette size={17} /> Style
        </button>
        <aside
          className={`properties floating-panel ${propertiesOpen ? 'properties-open' : ''}`}
          aria-label="Canvas properties"
        >
          <div className="panel-heading">
            {current
              ? current.type === 'connector'
                ? 'CONNECTION'
                : selected.length > 1
                  ? `${selected.length} OBJECTS SELECTED`
                  : 'MAKE IT YOURS'
              : 'YOUR TOOLKIT'}
            <span className="properties-dot" />
          </div>
          {!current && <p className="panel-description">A color, a shape, a little possibility.</p>}
          <label className="property-label">
            {colorLabel}
            <span>{mixedColors ? 'Mixed' : primaryColor}</span>
          </label>
          <div className="color-palette">
            {palette.map((color) => (
              <button
                key={color}
                style={{ background: color }}
                className={!mixedColors && primaryColor === color ? 'chosen' : ''}
                aria-label={`${colorLabel.replace(' color', '')} ${color}`}
                title={color}
                disabled={!editable}
                onClick={() => changeColor(color)}
              >
                {!mixedColors && primaryColor === color && (
                  <Check size={13} color={color === '#32323d' ? '#fff' : '#6d59a9'} />
                )}
              </button>
            ))}
          </div>
          <div className="property-row">
            <label htmlFor="object-color">Custom color</label>
            <label className="stroke-picker">
              <input
                id="object-color"
                type="color"
                aria-label={`Custom ${colorLabel.toLowerCase()}`}
                value={primaryColor}
                disabled={!editable}
                onChange={(e) => changeColor(e.target.value)}
              />
              <span>{mixedColors ? 'Mixed' : primaryColor}</span>
            </label>
          </div>
          <div className="property-row">
            <label htmlFor="stroke-color">Stroke</label>
            <label className="stroke-picker">
              <input
                type="color"
                id="stroke-color"
                aria-label="Stroke color"
                value={current?.stroke ?? stroke}
                disabled={!editable}
                onChange={(e) => {
                  setStroke(e.target.value);
                  collab.undo.stopCapturing();
                  patchSelected({ stroke: e.target.value });
                  collab.undo.stopCapturing();
                }}
              />
              <span>{current?.stroke ?? stroke}</span>
            </label>
          </div>
          <div className="property-row">
            <label htmlFor="stroke-width">Thickness</label>
            <select
              id="stroke-width"
              value={current?.strokeWidth ?? width}
              disabled={!editable}
              onChange={(e) => {
                setWidth(Number(e.target.value));
                patchSelected({ strokeWidth: Number(e.target.value) });
              }}
            >
              {[0, 1, 1.5, 2, 3, 4, 6, 8, 12].map((n) => (
                <option key={n} value={n}>
                  {n} px
                </option>
              ))}
            </select>
          </div>
          <label className="property-label">
            Opacity<span>{Math.round((current?.opacity ?? opacity) * 100)}%</span>
          </label>
          <input
            className="opacity-slider"
            type="range"
            aria-label="Opacity"
            min="0.1"
            max="1"
            step="0.05"
            value={current?.opacity ?? opacity}
            disabled={!editable}
            onChange={(e) => {
              setOpacity(Number(e.target.value));
              patchSelected({ opacity: Number(e.target.value) });
            }}
          />
          {current && current.type !== 'pen' && current.type !== 'line' && (
            <>
              <div className="property-divider" />
              {current.type !== 'text' && (
                <div className="property-row">
                  <label htmlFor="label-color">Text color</label>
                  <label className="stroke-picker">
                    <input
                      id="label-color"
                      type="color"
                      aria-label="Text color"
                      value={textColorFor(current)}
                      disabled={!editable}
                      onChange={(e) => {
                        collab.undo.stopCapturing();
                        collab.doc.transact(
                          () =>
                            selectedObjects
                              .filter((o) => o.type !== 'pen')
                              .forEach((o) =>
                                patchObject(collab.doc, o.id, { textColor: e.target.value }),
                              ),
                          LOCAL_ORIGIN,
                        );
                        collab.undo.stopCapturing();
                      }}
                    />
                    <span>{textColorFor(current)}</span>
                  </label>
                </div>
              )}
              <div className="property-row">
                <label>Text size</label>
                <input
                  className="number-input"
                  aria-label="Text size"
                  type="number"
                  min="10"
                  max="100"
                  value={current.fontSize}
                  disabled={!editable}
                  onChange={(e) =>
                    patchSelected({ fontSize: Math.max(10, Math.min(100, Number(e.target.value))) })
                  }
                />
              </div>
              <div className="format-buttons">
                {[
                  {
                    icon: Bold,
                    active: current.bold,
                    fn: () => patchSelected({ bold: !current.bold }),
                    label: 'Bold',
                  },
                  {
                    icon: Italic,
                    active: current.italic,
                    fn: () => patchSelected({ italic: !current.italic }),
                    label: 'Italic',
                  },
                  ...(['left', 'center', 'right'] as const).map((align, i) => ({
                    icon: [AlignLeft, AlignCenter, AlignRight][i],
                    active: current.align === align,
                    fn: () => patchSelected({ align }),
                    label: `Align ${align}`,
                  })),
                ].map((b) => (
                  <button
                    key={b.label}
                    className={b.active ? 'active' : ''}
                    disabled={!editable}
                    onClick={b.fn}
                    aria-label={b.label}
                  >
                    <b.icon size={16} />
                  </button>
                ))}
              </div>
            </>
          )}
          {current?.type === 'connector' && (
            <>
              <div className="property-row">
                <label>Routing</label>
                <select
                  value={current.routing ?? 'straight'}
                  onChange={(e) =>
                    patchSelected({ routing: e.target.value as CanvasObject['routing'] })
                  }
                >
                  <option value="straight">Straight</option>
                  <option value="elbow">Elbow</option>
                  <option value="curved">Curved</option>
                </select>
              </div>
              {(['fromAnchor', 'toAnchor'] as const).map((key) => (
                <div className="property-row" key={key}>
                  <label>{key === 'fromAnchor' ? 'From' : 'To'} anchor</label>
                  <select
                    value={current[key] ?? (key === 'fromAnchor' ? 'right' : 'left')}
                    onChange={(e) => patchSelected({ [key]: e.target.value })}
                  >
                    {['top', 'right', 'bottom', 'left'].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </div>
              ))}
            </>
          )}
          <div className="property-divider" />
          <button className={`grid-toggle ${grid ? 'enabled' : ''}`} onClick={() => setGrid(!grid)}>
            <span>Snap to grid</span>
            <i />
          </button>
          {selected.length > 0 && (
            <>
              <div className="property-divider" />
              <div className="object-actions">
                <button
                  title="Bring to front"
                  aria-label="Bring to front"
                  disabled={!editable}
                  onClick={() => reorder(true)}
                >
                  <ArrowUpToLine size={17} />
                </button>
                <button
                  title="Send to back"
                  aria-label="Send to back"
                  disabled={!editable}
                  onClick={() => reorder(false)}
                >
                  <ArrowDownToLine size={17} />
                </button>
                <button
                  title="Duplicate"
                  aria-label="Duplicate"
                  disabled={!editable}
                  onClick={() => {
                    copy();
                    paste();
                  }}
                >
                  <Copy size={17} />
                </button>
                <button
                  title="Delete"
                  aria-label="Delete selected"
                  disabled={!editable}
                  onClick={remove}
                >
                  <Trash2 size={17} />
                </button>
              </div>
            </>
          )}
          <div className="panel-tip">
            <span>✧</span>
            <p>
              {connecting
                ? 'Now click another shape to connect your ideas.'
                : 'Good things start with a little scribble.'}
            </p>
          </div>
        </aside>
        {!all.length && (
          <div className="empty-canvas">
            <span>✳</span>
            <h2>Every great idea starts somewhere.</h2>
            <p>
              Pick a tool. Make your first mark.
              <br />
              There’s room for everyone’s ideas.
            </p>
            <button onClick={() => setTool('sticky')}>
              Start with a sticky note{' '}
              <ArrowLeft size={14} style={{ transform: 'rotate(180deg)' }} />
            </button>
          </div>
        )}
        <div className="canvas-bottom-left floating-panel">
          <button
            className="icon-button"
            disabled={!editable || collab.undo.undoStack.length === 0}
            onClick={() => collab.undo.undo()}
            aria-label="Undo"
            title="Undo (Ctrl Z)"
          >
            <Undo2 size={18} />
          </button>
          <button
            className="icon-button"
            disabled={!editable || collab.undo.redoStack.length === 0}
            onClick={() => collab.undo.redo()}
            aria-label="Redo"
            title="Redo (Ctrl Shift Z)"
          >
            <Redo2 size={18} />
          </button>
          <span />
          <button
            className="icon-button"
            onClick={() => setHelp(true)}
            aria-label="Keyboard shortcuts"
          >
            <Keyboard size={18} />
          </button>
        </div>
        <div className="canvas-bottom-center">
          <span className="status-dot" />
          {connecting
            ? 'Click a second node to connect'
            : `${all.length} ${all.length === 1 ? 'object' : 'objects'} · ${uniquePeers.length || 1} ${(uniquePeers.length || 1) === 1 ? 'mind' : 'minds'} at work`}
        </div>
        <div className="zoom-controls floating-panel">
          <button onClick={() => zoom(view.scale / 1.2)} aria-label="Zoom out">
            <Minus size={17} />
          </button>
          <button className="zoom-number" onClick={() => zoom(1)}>
            {Math.round(view.scale * 100)}%
          </button>
          <button onClick={() => zoom(view.scale * 1.2)} aria-label="Zoom in">
            <Plus size={17} />
          </button>
          <span />
          <button onClick={fit} title="Fit to content" aria-label="Fit to content">
            <Maximize2 size={17} />
          </button>
        </div>
        {(error || (collab.error && collab.status === 'denied')) && (
          <div className="toast" role="alert">
            {error || collab.error}
            <button onClick={() => setError('')} aria-label="Dismiss error">
              <X size={16} />
            </button>
          </div>
        )}
      </div>
      {share && board && <ShareDialog board={board} user={user} onClose={() => setShare(false)} />}{' '}
      {help && (
        <Modal title="A few useful shortcuts" onClose={() => setHelp(false)}>
          <div className="shortcuts">
            {[
              ...tools.map((t) => [t.label, t.key!]),
              ['Pan canvas', 'Space + drag'],
              ['Undo', 'Ctrl / ⌘ + Z'],
              ['Redo', 'Ctrl / ⌘ + Shift + Z'],
              ['Copy / paste', 'Ctrl / ⌘ + C / V'],
              ['Duplicate', 'Ctrl / ⌘ + D'],
              ['Select all', 'Ctrl / ⌘ + A'],
              ['Delete objects', 'Delete'],
              ['Edit label', 'Double-click'],
              ['Finish editing', 'Ctrl / ⌘ + Enter'],
            ].map(([label, key]) => (
              <div key={label}>
                <span>{label}</span>
                <kbd>{key}</kbd>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}
function CanvasNode({
  object: o,
  all,
  selected: _selected,
  editing,
  draggable,
  onSelect,
  onEdit,
  onDragStart,
  onDrag,
  onTransform,
}: {
  object: CanvasObject;
  all: CanvasObject[];
  selected: boolean;
  editing: boolean;
  draggable: boolean;
  onSelect: (e: Konva.KonvaEventObject<PointerEvent>) => void;
  onEdit: () => void;
  onDragStart: () => void;
  onDrag: (node: Konva.Node) => void;
  onTransform: (node: Konva.Node) => void;
}) {
  const common = {
    fill: o.fill,
    stroke: o.stroke,
    strokeWidth: o.strokeWidth,
    strokeScaleEnabled: false,
  };
  if (o.type === 'connector') {
    const curved = o.routing === 'curved';
    const points = connectionPathPoints(o, all);
    return (
      <Group
        id={o.id}
        onPointerDown={onSelect}
        onDblClick={onEdit}
        onDblTap={onEdit}
        opacity={o.opacity}
      >
        <Arrow
          points={points}
          bezier={curved}
          stroke={o.stroke}
          fill={o.stroke}
          strokeWidth={o.strokeWidth}
          pointerLength={10}
          pointerWidth={8}
          hitStrokeWidth={15}
          lineCap="round"
          lineJoin="round"
        />
        {o.text && !editing && <Text {...labelConfig(o, all)} fill={textColorFor(o)} />}
      </Group>
    );
  }
  return (
    <Group
      id={o.id}
      x={o.x + o.w / 2}
      y={o.y + o.h / 2}
      offsetX={o.w / 2}
      offsetY={o.h / 2}
      rotation={o.rotation}
      opacity={o.opacity}
      draggable={draggable}
      onPointerDown={onSelect}
      onDblClick={onEdit}
      onDblTap={onEdit}
      onDragStart={onDragStart}
      onDragMove={(e) => onDrag(e.target)}
      onDragEnd={(e) => onDrag(e.target)}
      onTransformEnd={(e) => onTransform(e.target)}
    >
      {o.type === 'line' ? (
        <Line
          points={[0, 0, o.w, o.h]}
          stroke={o.stroke}
          strokeWidth={o.strokeWidth}
          strokeScaleEnabled={false}
          hitStrokeWidth={15}
          lineCap="round"
        />
      ) : o.type === 'pen' ? (
        <Line
          points={o.points}
          stroke={o.stroke}
          strokeWidth={o.strokeWidth}
          strokeScaleEnabled={false}
          lineCap="round"
          lineJoin="round"
          tension={0.35}
          hitStrokeWidth={12}
        />
      ) : o.type === 'ellipse' ? (
        <Ellipse x={o.w / 2} y={o.h / 2} radiusX={o.w / 2} radiusY={o.h / 2} {...common} />
      ) : o.type === 'diamond' ? (
        <Line
          points={[o.w / 2, 0, o.w, o.h / 2, o.w / 2, o.h, 0, o.h / 2]}
          closed
          {...common}
          lineJoin="round"
        />
      ) : o.type === 'triangle' ? (
        <Line points={[o.w / 2, 0, o.w, o.h, 0, o.h]} closed {...common} />
      ) : shapePath(o) ? (
        <>
          <Path data={shapePath(o)} {...common} />
          {shapeDetailPath(o) && (
            <Path
              data={shapeDetailPath(o)}
              stroke={o.stroke}
              strokeWidth={o.strokeWidth}
              strokeScaleEnabled={false}
            />
          )}
        </>
      ) : (
        <Rect
          width={o.w}
          height={o.h}
          {...common}
          fill={o.type === 'text' ? undefined : o.fill}
          stroke={o.type === 'text' ? undefined : o.stroke}
          cornerRadius={
            o.type === 'terminal' ? o.h / 2 : ['rounded', 'sticky'].includes(o.type) ? 8 : 2
          }
          shadowColor={o.type === 'sticky' ? '#a29870' : undefined}
          shadowOpacity={0.12}
          shadowBlur={12}
          shadowOffsetY={4}
        />
      )}
      {!editing && o.type !== 'pen' && o.text && (
        <Text
          {...labelConfig(o, all)}
          {...(o.type === 'line' ? { x: o.w / 2 - 70, y: o.h / 2 - 24 } : {})}
          fill={textColorFor(o)}
          listening={false}
        />
      )}
    </Group>
  );
}
function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <button className="icon-button" onClick={onClose} aria-label="Close dialog">
            <X size={19} />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}
function ShareDialog({ board, user, onClose }: { board: Board; user: User; onClose: () => void }) {
  const [members, setMembers] = useState<any[]>([]),
    [pendingInvitations, setPendingInvitations] = useState<
      { id: string; recipientEmail: string; role: string }[]
    >([]),
    [message, setMessage] = useState(''),
    [role, setRole] = useState('editor'),
    [link, setLink] = useState(''),
    [copied, setCopied] = useState(false),
    [error, setError] = useState('');
  const load = async () => {
    try {
      const [people, pending] = await Promise.all([
        api(`/boards/${board.id}/members`),
        board.role === 'owner'
          ? api(`/boards/${board.id}/invitations`)
          : Promise.resolve({ invitations: [] }),
      ]);
      setMembers(people.members);
      setPendingInvitations(pending.invitations);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  useEffect(() => {
    void load();
    const timer = setInterval(() => {
      void load();
    }, 5000);
    return () => clearInterval(timer);
  }, []);
  async function invite(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const email = new FormData(form).get('email');
    setError('');
    setMessage('');
    try {
      const result = await api(`/boards/${board.id}/invitations`, {
        method: 'POST',
        body: JSON.stringify({ email, role }),
      });
      form.reset();
      setMessage(result.message);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function copyLink() {
    try {
      let url = link;
      if (!url) {
        const data = await api(`/boards/${board.id}/invites`, {
          method: 'POST',
          body: JSON.stringify({ role }),
        });
        url = data.url;
        setLink(url);
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <Modal title="Good ideas are better shared." onClose={onClose}>
      <p className="modal-description">
        Invite your people to <strong>{board.title}</strong>. Up to 4 editors can work together at
        once.
      </p>
      {board.role === 'owner' && (
        <>
          <form className="invite-form" onSubmit={invite}>
            <input
              name="email"
              type="email"
              required
              placeholder="Teammate’s email address"
              aria-label="Teammate email"
            />
            <select
              value={role}
              onChange={(e) => {
                setRole(e.target.value);
                setLink('');
              }}
              aria-label="Invite role"
            >
              <option value="editor">Can edit</option>
              <option value="viewer">Can view</option>
            </select>
            <button className="button primary">Invite</button>
          </form>
          <p className="invite-hint">
            They’ll see your invitation in the top-right Invitations menu when they sign in or sign
            up with this email. Access starts when they accept.
          </p>
        </>
      )}
      {message && (
        <p className="invite-success" role="status">
          <Check size={14} />
          {message}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="member-list">
        {members.map((m) => (
          <div key={m.id}>
            <span className="avatar" style={{ background: m.avatarColor }}>
              {m.displayName[0]}
            </span>
            <span>
              <strong>
                {m.displayName}
                {m.id === user.id ? ' (you)' : ''}
              </strong>
              <small>{m.email}</small>
            </span>
            <span className="member-role">{m.role}</span>
            {board.role === 'owner' && m.role !== 'owner' && (
              <button
                className="icon-button"
                title="Remove access"
                aria-label={`Remove ${m.displayName}`}
                onClick={async () => {
                  try {
                    await api(`/boards/${board.id}/members/${m.id}`, { method: 'DELETE' });
                    await load();
                  } catch (e) {
                    setError((e as Error).message);
                  }
                }}
              >
                <X size={15} />
              </button>
            )}
          </div>
        ))}
      </div>
      {board.role === 'owner' && pendingInvitations.length > 0 && (
        <section className="pending-invitations" aria-label="Pending invitations">
          <h3>Waiting for a little company · {pendingInvitations.length}</h3>
          {pendingInvitations.map((item) => (
            <div className="pending-invitation" key={item.id}>
              <span className="pending-invitation-icon">
                <Share2 size={13} />
              </span>
              <div>
                <strong>{item.recipientEmail}</strong>
                <small>Invitation pending</small>
              </div>
              <span>{item.role === 'editor' ? 'Can edit' : 'Can view'}</span>
              <button
                className="icon-button"
                aria-label={`Cancel invitation to ${item.recipientEmail}`}
                onClick={async () => {
                  try {
                    await api(`/boards/${board.id}/invitations/${item.id}`, { method: 'DELETE' });
                    setMessage('Invitation cancelled.');
                    await load();
                  } catch (e) {
                    setError((e as Error).message);
                  }
                }}
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </section>
      )}
      {board.role === 'owner' && (
        <div className="share-link">
          <span>
            <Link size={17} />
            Invite link · expires in 7 days
          </span>
          <button className="button secondary" onClick={copyLink}>
            {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? 'Copied!' : 'Copy link'}
          </button>
        </div>
      )}
      {link && (
        <input
          className="share-link-input"
          readOnly
          value={link}
          aria-label="Shareable invite link"
          onFocus={(e) => e.target.select()}
        />
      )}
    </Modal>
  );
}
function download(url: string, name: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
}
function seedTemplate(collab: Collaboration, template: string) {
  collab.doc.transact(() => {
    addObject(collab.doc, {
      id: crypto.randomUUID(),
      type: 'text',
      x: 10,
      y: -55,
      w: 680,
      h: 55,
      text:
        template === 'flow'
          ? 'Every great thing starts with a what-if.'
          : 'A few wild ideas. One great direction.',
      fontSize: 28,
      bold: true,
      align: 'left',
    });
    if (template === 'brainstorm') {
      [
        ['What are we\ntrying to solve?', '#fff0bd', 0, 50],
        ['What if we\ntried something new?', '#ede9fe', 260, 80],
        ['Small steps.\nBig possibilities.', '#dff1eb', 520, 40],
      ].forEach(([text, fill, x, y]) =>
        addObject(collab.doc, {
          id: crypto.randomUUID(),
          type: 'sticky',
          x: x as number,
          y: y as number,
          w: 220,
          h: 210,
          text: text as string,
          fill: fill as string,
          strokeWidth: 0,
          fontSize: 23,
          align: 'left',
        }),
      );
    } else {
      const a = crypto.randomUUID(),
        b = crypto.randomUUID(),
        c = crypto.randomUUID(),
        d = crypto.randomUUID();
      addObject(collab.doc, {
        id: a,
        type: 'terminal',
        x: 0,
        y: 110,
        w: 170,
        h: 80,
        text: 'A spark of an idea',
        fill: '#dff1eb',
        stroke: '#6da58c',
        fontSize: 16,
      });
      addObject(collab.doc, {
        id: b,
        type: 'rounded',
        x: 270,
        y: 100,
        w: 210,
        h: 100,
        text: 'Explore the possibilities',
        fill: '#ede9fe',
        fontSize: 17,
      });
      addObject(collab.doc, {
        id: c,
        type: 'diamond',
        x: 580,
        y: 80,
        w: 160,
        h: 140,
        text: 'Worth\na try?',
        fill: '#fff0bd',
        stroke: '#c6a75b',
        fontSize: 17,
      });
      addObject(collab.doc, {
        id: d,
        type: 'rounded',
        x: 830,
        y: 100,
        w: 180,
        h: 100,
        text: 'Make it happen ✦',
        fill: '#fce1db',
        stroke: '#c68a80',
        fontSize: 17,
      });
      for (const [fromId, toId, x, w] of [
        [a, b, 170, 100],
        [b, c, 480, 100],
        [c, d, 740, 90],
      ] as [string, string, number, number][])
        addObject(collab.doc, {
          id: crypto.randomUUID(),
          type: 'connector',
          x,
          y: 150,
          w,
          h: 0,
          fromId,
          toId,
          fromAnchor: 'right',
          toAnchor: 'left',
          routing: 'elbow',
          stroke: '#9b94ae',
        });
      addObject(collab.doc, {
        id: crypto.randomUUID(),
        type: 'sticky',
        x: 300,
        y: 300,
        w: 230,
        h: 170,
        text: 'There’s no wrong place\nto start.\n\nWhat’s our first move?',
        fill: '#fff0bd',
        strokeWidth: 0,
        fontSize: 18,
        align: 'left',
        rotation: -4,
      });
    }
  }, LOCAL_ORIGIN);
  collab.undo.clear();
}
