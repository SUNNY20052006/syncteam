import { PrivateDrawing, type PrivateDrawingHandle } from './PrivateDrawing';
import { CanvasNodeView } from './CanvasObjectView';
import { eraseSweep } from '@syncteam/shared';
import { toolCursor } from './tool-cursors';
import { ErrorNotice } from './form-controls';
import { useDialogs } from './Dialogs';
import { useModal } from './use-modal';
import { creditedArtwork, relevantCredits } from './creation-credits';
import {
  usePlayful,
  PlayPanel,
  StickerPanel,
  ReactionPicker,
  ReactionBadges,
  RoundBar,
  PlayfulCredits,
} from './Playful';
import {
  gameAreaWritable,
  gameCanvasLocked,
  overlapsGame,
  type ReactionKind,
} from '@syncteam/shared';
import { Gamepad2, Smile, Sticker } from 'lucide-react';
import { Logo } from './Logo';
import { CanvasToolkit, CanvasToolMenu } from './CanvasChrome';
import { useCamera } from './canvas-camera';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  memo,
  useRef,
  useState,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal, flushSync } from 'react-dom';
import * as Y from 'yjs';
import { Stage, Layer, Group, Rect, Circle, Line, Arrow, Text, Transformer } from 'react-konva';
import type Konva from 'konva';
import {
  ArrowLeft,
  ChevronDown,
  MousePointer2,
  Hand,
  Pencil,
  Type,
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
  Shapes,
  Group as GroupIcon,
  Ungroup,
  Trash2,
  ArrowUp,
  ArrowDown,
  WifiOff,
  Loader2,
  Keyboard,
  Bold,
  Italic,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Palette,
  History,
  ImagePlus,
  Highlighter,
  Pointer,
  Map as MapIcon,
  MessageSquarePlus,
  Network,
  Ellipsis,
  type LucideIcon,
} from 'lucide-react';
import {
  addObject,
  readObjects,
  patchObject,
  materializeObject,
  objectsMap,
  deleteObjects,
  editText,
  formatText,
  appendPenPoints,
  connectionPathPoints,
  routedPoints,
  anchorPoint,
  isEdge,
  setEdgeEndpoints,
  setObjectGroup,
  restoreCanvasObjects,
  moveObjectsOneLayer,
  objectBounds,
  pointBounds,
  boardBounds,
  fieldConflicts,
  simplify,
  LOCAL_ORIGIN,
  type CanvasObject,
  type ObjectKind,
  type Anchor,
  type EdgeEndpoint,
  type Presence,
  BRUSH_KINDS,
  type BrushKind,
} from '@syncteam/shared';
import { Collaboration } from './collaboration';
import { RemotePreviewLayer } from './RemotePreviewLayer';
import { BrushPicker } from './BrushPicker';
import { api, isUnavailable, readCache, type Board, type User } from './api';
import {
  anchoredZoom,
  distance,
  GRID_SIZE,
  intersectsViewport,
  midpoint,
  snapCoordinate,
  snapResize,
  type View,
} from './canvas-viewport';
import { InvitationsButton } from './Invitations';
import { colorChannel, primaryColorFor, textColorFor } from './colors';
import { labelConfig } from './canvas-presentation';
import { exportSvg } from './svg';
import { measureLabel } from './text-layout';
import { ShapeIcon, type ShapeIconKind } from './ShapeIcon';
import {
  alignDrag,
  arrangeSelection,
  groupSelection,
  layeredLayout,
  selectionBounds,
  type ArrangeAction,
} from './canvas-selection';
import {
  boardImageUrls,
  getCanvasImage,
  normalizeImage,
  uploadCanvasImage,
  useCanvasImages,
  type CanvasImageAsset,
} from './canvas-images';
import {
  appendCanvasBackup,
  canvasPdf,
  canvasPng,
  importCanvasBackup,
  parseClipboardObjects,
} from './canvas-transfer';
import { CanvasMinimap } from './CanvasMinimap';
import { useOfflineActions } from './offline-actions';
import { CanvasCommentPanel, useCanvasComments } from './CanvasComments';
type Tool =
  | 'select'
  | 'hand'
  | 'pen'
  | 'text'
  | 'rectangle'
  | 'ellipse'
  | 'diamond'
  | 'sticky'
  | 'image'
  | 'highlighter'
  | 'laser'
  | 'comment'
  | 'eraser'
  | 'rounded'
  | 'terminal'
  | 'database'
  | 'document'
  | 'input'
  | 'triangle'
  | 'line'
  | 'arrow';
type Point = { x: number; y: number };
type EdgeTool = 'line' | 'arrow';
type EdgeDraft = { type: EdgeTool; start: Point; source?: CanvasObject };
type EdgePreview = {
  id?: string;
  type: EdgeTool;
  start: EdgeEndpoint;
  end: EdgeEndpoint;
  routing?: CanvasObject['routing'];
};
const anchorSides = ['top', 'right', 'bottom', 'left'] as const;
const attached = (o: CanvasObject) => isEdge(o.type) && !!(o.fromId || o.toId);
const palette = ['#7edcb5', '#ffdc58', '#f5a1d0', '#a4ccef', '#def2e9', '#faf7ef', '#171715'];
const fieldLabels: Record<string, string> = {
  x: 'Horizontal position',
  y: 'Vertical position',
  w: 'Width',
  h: 'Height',
  rotation: 'Rotation',
  fontSize: 'Text size',
  strokeWidth: 'Stroke thickness',
  opacity: 'Opacity',
  fill: 'Fill color',
  stroke: 'Stroke color',
  textColor: 'Text color',
  bold: 'Bold',
  italic: 'Italic',
  align: 'Text alignment',
  fromAnchor: 'Start anchor',
  toAnchor: 'End anchor',
  routing: 'Connector routing',
};
type ToolbarTool = { id: Tool; label: string; key: string } & (
  { icon: LucideIcon } | { shape: ShapeIconKind }
);
const tools: ToolbarTool[] = [
  { id: 'select', icon: MousePointer2, label: 'Select', key: 'V' },
  { id: 'hand', icon: Hand, label: 'Pan', key: 'H' },
  { id: 'pen', icon: Pencil, label: 'Pen', key: 'P' },
  { id: 'text', icon: Type, label: 'Text', key: 'T' },
  { id: 'rectangle', shape: 'rectangle', label: 'Rectangle', key: 'R' },
  { id: 'ellipse', shape: 'ellipse', label: 'Ellipse', key: 'O' },
  { id: 'diamond', shape: 'diamond', label: 'Decision', key: 'D' },
  { id: 'sticky', shape: 'sticky', label: 'Sticky note', key: 'S' },
  { id: 'image', icon: ImagePlus, label: 'Image', key: 'I' },
  { id: 'arrow', shape: 'arrow', label: 'Arrow', key: 'A' },
  { id: 'line', shape: 'line', label: 'Line', key: 'L' },
  { id: 'eraser', icon: Eraser, label: 'Eraser', key: 'E' },
];
const extraTools: ToolbarTool[] = [
  { id: 'highlighter', icon: Highlighter, label: 'Highlighter', key: 'M' },
  { id: 'laser', icon: Pointer, label: 'Laser pointer', key: 'K' },
  { id: 'comment', icon: MessageSquarePlus, label: 'Pin comment', key: 'N' },
];
const shapeTools: { id: ShapeIconKind; label: string }[] = [
  { id: 'rectangle', label: 'Process' },
  { id: 'diamond', label: 'Decision' },
  { id: 'terminal', label: 'Start / end' },
  { id: 'input', label: 'Input / output' },
  { id: 'database', label: 'Database' },
  { id: 'document', label: 'Document' },
  { id: 'triangle', label: 'Triangle' },
  { id: 'rounded', label: 'Rounded' },
  { id: 'line', label: 'Line' },
  { id: 'arrow', label: 'Arrow' },
];
type EditorProps = {
  boardId: string;
  user: User;
  onBack: () => void;
  query?: string;
  onNavigate?: (url: string, replace?: boolean) => void;
};
export function Editor(props: EditorProps) {
  const [generation, setGeneration] = useState(0);
  return (
    <EditorSession key={generation} {...props} onRoundReset={() => setGeneration((n) => n + 1)} />
  );
}
function EditorSession({
  boardId,
  user,
  onBack,
  query = '',
  onNavigate,
  onRoundReset,
}: EditorProps & { onRoundReset: () => void }) {
  const [collab] = useState(() => new Collaboration(boardId, user.id, onRoundReset));
  const dialogs = useDialogs();
  const [, refresh] = useState(0);
  const [board, setBoard] = useState<Board | null>(null),
    [error, setError] = useState(''),
    [tool, setTool] = useState<Tool>('select');
  const [selection, setSelected] = useState<string[]>([]),
    [editing, setEditing] = useState<string | null>(null),
    [share, setShare] = useState(false),
    [help, setHelp] = useState(false),
    [library, setLibrary] = useState(false),
    [historyOpen, setHistoryOpen] = useState(false),
    [exportOpen, setExportOpen] = useState(false);
  const [propertiesOpen, setPropertiesOpen] = useState(false);
  const queryParams = new URLSearchParams(query),
    panel = queryParams.get('panel') ?? '';
  const stickerEditing = queryParams.has('editSticker'),
    stickerReturn = queryParams.get('returnBoard');
  const reactionControl = useRef<HTMLButtonElement>(null);
  const playful = usePlayful(boardId, collab, !!board);
  const [reaction, setReaction] = useState<ReactionKind>();
  const privateGame =
    playful.game?.mode === 'secret-reveal' &&
    playful.game.phase === 'running' &&
    playful.game.participants.includes(user.id) &&
    board?.role !== 'viewer'
      ? playful.game
      : undefined;
  const privateRound = !!privateGame;
  const privateDrawing = useRef<PrivateDrawingHandle>(null);
  const [privateHistory, setPrivateHistory] = useState({ undo: false, redo: false });
  const privateTools: string[] = [...tools, ...extraTools, ...shapeTools]
    .map((t) => t.id)
    .filter((id) => id !== 'image');
  const [privateSelection, setPrivateSelection] = useState<CanvasObject>();
  const [privateObjects, setPrivateObjects] = useState<CanvasObject[]>([]);
  const erasing = useRef<Point>();
  const playControl = useRef<HTMLButtonElement>(null);
  const [eraserPosition, setEraserPosition] = useState<Point>();
  const navigate = (url: string, replace = false) => {
    if (onNavigate) onNavigate(url, replace);
    else if (replace) location.replace(url);
    else location.assign(url);
  };
  function openPanel(name: string) {
    navigate(
      `/board/${boardId}?panel=${name}${name === 'play' && playful.game ? `&session=${playful.game.id}` : ''}`,
    );
  }
  function closePanel() {
    if (history.state?.canvasPanel) history.back();
    else navigate(`/board/${boardId}`, true);
  }
  function back() {
    if (stickerEditing && stickerReturn) {
      if (collab.pending || collab.status !== 'synced') {
        setError('Wait for the sticker to finish saving before returning to the drawer.');
        return;
      }
      navigate('/board/' + stickerReturn + '?panel=stickers', true);
      return;
    }
    if (panel) closePanel();
    else onBack();
  }
  function locateRound() {
    const area = playful.game?.area;
    if (area) {
      const scale = Math.max(
        0.1,
        Math.min(1, (size.w - (size.w > 900 ? 600 : 120)) / area.w, (size.h - 240) / area.h),
      );
      setView({
        scale,
        x: size.w / 2 - (area.x + area.w / 2) * scale,
        y: size.h / 2 - (area.y + area.h / 2) * scale,
      });
    }
  }
  useEffect(() => {
    if (panel === 'brushes') {
      setBrushPickerOpen(true);
      setTool('pen');
    }
    if (panel === 'share') setShare(true);
  }, [panel]);
  const [brushPickerOpen, setBrushPickerOpen] = useState(false);
  const [brush, setBrush] = useState<BrushKind>(() => {
    const saved = readCache<BrushKind>(`syncteam-brush:${user.id}`);
    return saved && BRUSH_KINDS.includes(saved) ? saved : 'normal';
  });
  useEffect(() => {
    localStorage.setItem(`syncteam-brush:${user.id}`, JSON.stringify(brush));
  }, [brush, user.id]);
  const [extraOpen, setExtraOpen] = useState(false);
  const [minimap, setMinimap] = useState(false);
  const [following, setFollowing] = useState('');
  const [localMark, setLocalMark] = useState<Presence['mark']>();
  const markPath = useRef<number[]>([]);
  const marking = useRef(false);
  const importInput = useRef<HTMLInputElement>(null);
  const [commentPin, setCommentPin] = useState<string | Point>();
  const commentStore = useCanvasComments(boardId, !!board, user, collab);
  const offlineActions = useOfflineActions(user.id, boardId);
  const comment =
    typeof commentPin === 'string'
      ? commentStore.comments.find((item) => item.id === commentPin)
      : undefined;
  const [edgeRouting, setEdgeRouting] = useState<CanvasObject['routing']>('straight');
  const [pendingImage, setPendingImage] = useState<CanvasImageAsset | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const imageInput = useRef<HTMLInputElement>(null);
  const [manipulating, setManipulating] = useState(false);
  const [wheelGesture, setWheelGesture] = useState(false);
  const [cacheVersion, setCacheVersion] = useState(0);
  const wheelGestureTimer = useRef<ReturnType<typeof setTimeout>>();
  const contentGroup = useRef<Konva.Group>(null);
  const [smartSnap, setSmartSnap] = useState(false);
  const [guides, setGuides] = useState<{ x?: number; y?: number }>({});
  const [size, setSize] = useState({ w: innerWidth, h: innerHeight - 76 });
  const [fill, setFill] = useState('#7edcb5'),
    [fillChosen, setFillChosen] = useState(false),
    [textColor, setTextColor] = useState('#171715'),
    [stroke, setStroke] = useState('#171715'),
    [width, setWidth] = useState(2),
    [opacity, setOpacity] = useState(1),
    [showGrid, setShowGrid] = useState(false),
    [snapToGrid, setSnapToGrid] = useState(false),
    [space, setSpace] = useState(false);
  const [marquee, setMarquee] = useState<{ start: Point; end: Point } | null>(null);
  const container = useRef<HTMLDivElement>(null),
    textEditor = useRef<HTMLTextAreaElement>(null),
    stage = useRef<Konva.Stage>(null),
    transformer = useRef<Konva.Transformer>(null);
  const resizeAnchor = useRef<string | null>(null);
  const {
    view,
    live: liveView,
    setView,
    preview: previewView,
    finish: finishCamera,
  } = useCamera(stage, container);
  useEffect(() => {
    locateRound();
  }, [
    playful.game?.id,
    playful.game?.round,
    playful.game?.phase,
    playful.game?.activeUserId,
    size.w,
    size.h,
  ]);
  const activePhase = useRef({ key: '', playing: false, joined: false });
  useEffect(() => {
    const g = playful.game,
      key = g
        ? g.id +
          ':' +
          g.round +
          ':' +
          g.phase +
          ':' +
          g.participants.includes(user.id) +
          ':' +
          (g.activeUserId ?? '')
        : '';
    if (g?.phase === 'running' && activePhase.current.key !== key) {
      setSelected([]);
      setEditing(null);
      setTool(
        g.participants.includes(user.id) &&
          (g.mode !== 'pass-the-doodle' || g.activeUserId === user.id)
          ? 'pen'
          : 'select',
      );
      setBrushPickerOpen(false);
      locateRound();
      if (
        panel === 'play' &&
        g.participants.includes(user.id) &&
        (!activePhase.current.playing || !activePhase.current.joined || g.activeUserId === user.id)
      )
        closePanel();
    }
    activePhase.current = {
      key,
      playing: g?.phase === 'running',
      joined: !!g?.participants.includes(user.id),
    };
  }, [
    playful.game?.id,
    playful.game?.round,
    playful.game?.phase,
    playful.game?.participants,
    playful.game?.activeUserId,
  ]);
  const resultTransition = useRef<{ key: string; phase: string }>();
  useEffect(() => {
    const g = playful.game;
    if (!g) return;
    const key = g.id + ':' + g.round,
      previous = resultTransition.current;
    if (
      previous?.key === key &&
      ['running', 'paused'].includes(previous.phase) &&
      ['ended', 'revealed'].includes(g.phase) &&
      (g.mode !== 'secret-reveal' || g.participants.includes(user.id))
    )
      navigate('/board/' + boardId + '?panel=play&session=' + g.id + '&resultRound=' + g.round);
    resultTransition.current = { key, phase: g.phase };
  }, [playful.game?.id, playful.game?.round, playful.game?.phase]);
  const textRange = useRef<{ id: string; start: number; end: number }>();
  const relativeRange = useRef<{
    id: string;
    start: Y.RelativePosition;
    end: Y.RelativePosition;
  }>();
  const editingControls = useRef(false);
  const [textSelection, setTextSelection] = useState<{ id: string; start: number; end: number }>();
  const drawing = useRef<{ id: string; start: Point; type: Tool } | null>(null),
    objectsRef = useRef<CanvasObject[]>([]),
    dragStarts = useRef<CanvasObject[]>([]);
  const finishGesture = useRef(() => {});
  const [sealedTurn, setSealedTurn] = useState('');
  const game = playful.game;
  const activeDoodle =
    game?.mode === 'pass-the-doodle' && game.phase === 'running' && game.activeUserId === user.id;
  const turnKey = activeDoodle ? `${game.id}:${game.round}:${game.turn}:${game.endAt}` : '';
  const turnSealed = !!turnKey && sealedTurn === turnKey;
  const sealed = useRef(false);
  sealed.current = turnSealed;
  useEffect(() => {
    if (!activeDoodle || !game) return;
    // Reserve measured durable-save time using an absolute local deadline.
    // The server cutoff is unchanged; late writes receive no extra authority.
    const timer = setTimeout(
      () => {
        finishGesture.current();
        sealed.current = true;
        setSealedTurn(turnKey);
      },
      Math.max(0, (playful.deadlineAt ?? Date.now()) - Date.now() - collab.turnDrainMs),
    );
    return () => clearTimeout(timer);
  }, [turnKey, playful.deadlineAt, collab.turnDrainMs]);
  const edgeDraft = useRef<EdgeDraft | null>(null);
  const [edgePreview, setEdgePreview] = useState<EdgePreview | null>(null);
  const touchPoints = useRef(new Map<number, Point>());
  const pinch = useRef<{ view: View; center: Point; distance: number } | null>(null);
  const suppressTouch = useRef(false);
  const pendingTouch = useRef<{ point: Point; shift: boolean; action?: () => void } | null>(null);
  const all = useMemo(() => collab.readPresentation(), [collab, collab.documentVersion]);
  const images = useCanvasImages(boardId, user.id, all);
  const minimapObjects = useMemo(
    () =>
      !minimap || !privateGame
        ? all
        : [
            ...all,
            ...privateObjects.map((o) => ({
              ...o,
              x: privateGame.area.x + (o.x * privateGame.area.w) / 600,
              y: privateGame.area.y + (o.y * privateGame.area.h) / 440,
              w: (o.w * privateGame.area.w) / 600,
              h: (o.h * privateGame.area.h) / 440,
              strokeWidth: (o.strokeWidth * privateGame.area.w) / 600,
              fontSize: (o.fontSize * privateGame.area.w) / 600,
              points: o.points.map(
                (v, i) => v * (i % 2 ? privateGame.area.h / 440 : privateGame.area.w / 600),
              ),
              textRuns: o.textRuns?.map((r) => ({
                ...r,
                ...(r.fontSize ? { fontSize: (r.fontSize * privateGame.area.w) / 600 } : {}),
              })),
            })),
          ],
    [all, privateObjects, minimap, privateGame?.area],
  );
  const selected = useMemo(() => groupSelection(all, selection), [all, selection]);
  const selectedIds = useMemo(() => new Set(selected), [selected]);
  const lookup = useMemo(() => new Map(all.map((o) => [o.id, o])), [all]);
  const bounds = useMemo(
    () => new Map(all.map((o) => [o.id, objectBounds(o, all, lookup)])),
    [all, lookup],
  );
  const dragBounds = useRef<ReturnType<typeof selectionBounds>>();
  const activeObjectDrag = useRef<string>();
  objectsRef.current = all;
  const current = privateRound ? privateSelection : lookup.get(editing ?? selected[0]);
  let inlineStyle: Partial<import('@syncteam/shared').TextStyle> = {};
  if (
    current &&
    editing === current.id &&
    textSelection?.id === current.id &&
    textSelection.end > textSelection.start
  ) {
    let offset = 0;
    for (const run of current.textRuns ?? []) {
      if (textSelection.start < offset + run.text.length) {
        inlineStyle = run;
        break;
      }
      offset += run.text.length;
    }
  }
  if (current && !editing && current.textRuns?.length) {
    for (const key of ['bold', 'italic', 'fontSize', 'color'] as const) {
      const fallback = key === 'color' ? textColorFor(current) : current[key];
      const values = current.textRuns.map((run) => run[key] ?? fallback);
      if (values.every((v) => v === values[0])) Object.assign(inlineStyle, { [key]: values[0] });
    }
  }
  const conflictObjects = useMemo(
    () =>
      all.flatMap((o) => {
        const fields = fieldConflicts(collab.doc, o.id);
        return fields.length ? [{ object: o, fields }] : [];
      }),
    [all, collab],
  );
  const conflicts = conflictObjects.find(({ object }) => object.id === current?.id)?.fields ?? [];
  const selectedObjects = useMemo(
    () => (selectedIds.size ? all.filter((o) => selectedIds.has(o.id)) : []),
    [all, selectedIds],
  );
  function objectWritable(o: CanvasObject) {
    const game = playful.game;
    return (
      !game ||
      (!gameCanvasLocked(game, user.id, game.serverNow) &&
        (gameAreaWritable(game, user.id, game.serverNow) ||
          !overlapsGame(objectBounds(o, all), game.area)))
    );
  }
  const channel = colorChannel(current?.type ?? tool);
  const primaryColor = current
    ? ((current.type === 'text' ? inlineStyle.color : undefined) ?? primaryColorFor(current))
    : channel === 'stroke'
      ? stroke
      : channel === 'textColor'
        ? textColor
        : tool === 'sticky' && !fillChosen
          ? '#ffdc58'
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
    !!board &&
    (collab.access?.writable ?? (board.role !== 'viewer' && !board.archived)) &&
    !collab.accessChanging &&
    !collab.roundBlocked &&
    !turnSealed &&
    collab.status !== 'denied' &&
    !(playful.game && gameCanvasLocked(playful.game, user.id, playful.game.serverNow));
  useEffect(() => {
    if (editable) return;
    setEditing(null);
  }, [editable]);
  useLayoutEffect(() => {
    if (editable) return;
    if (drawing.current?.type === 'pen') collab.cancelInk();
    drawing.current = null;
    edgeDraft.current = null;
    pendingTouch.current = null;
    erasing.current = undefined;
    setEdgePreview(null);
    setMarquee(null);
  }, [editable, collab]);
  useEffect(() => {
    if (!board || !collab.access) return;
    const role = collab.access.role;
    const archived = role !== 'viewer' && !collab.access.writable;
    if (board.role !== role || (role !== 'viewer' && board.archived !== archived)) {
      const next = { ...board, role, archived: role === 'viewer' ? board.archived : archived };
      setBoard(next);
      localStorage.setItem(`syncteam-board:${user.id}:${boardId}`, JSON.stringify(next));
    }
  }, [board, collab.access]);
  useEffect(() => {
    if (!editing) return;
    const timer = setTimeout(() => {
      if (document.activeElement !== textEditor.current) {
        textEditor.current?.focus();
        textEditor.current?.select();
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [editing]);
  const cameraActive = space || tool === 'hand' || wheelGesture || !!pinch.current || !!following;
  const idleDetail = useRef(view.scale);
  if (!cameraActive) idleDetail.current = Math.pow(2, Math.round(Math.log2(view.scale) * 4) / 4);
  const detailScale = idleDetail.current;
  useLayoutEffect(() => {
    if (!cameraActive) finishCamera();
    else if (activeObjectDrag.current) {
      stage.current?.findOne(`#${activeObjectDrag.current}`)?.stopDrag();
      activeObjectDrag.current = undefined;
    }
  }, [cameraActive, finishCamera]);
  const overscan = cameraActive && all.length > 250 ? 512 : 0;
  const cullView = { ...view, x: view.x + overscan, y: view.y + overscan };
  const cullSize = { w: size.w + overscan * 2, h: size.h + overscan * 2 };
  const nextVisible = all.filter((o) => intersectsViewport(bounds.get(o.id)!, cullView, cullSize));
  const retainedVisible = useRef<CanvasObject[]>([]);
  if (
    nextVisible.length !== retainedVisible.current.length ||
    nextVisible.some((object, i) => object !== retainedVisible.current[i])
  )
    retainedVisible.current = nextVisible;
  const visible = retainedVisible.current;
  const cacheScale = useRef(view.scale);
  cacheScale.current = view.scale;
  const cachedRasterScale = useRef(view.scale);
  const idleRasterScale = cameraActive ? null : view.scale;
  useEffect(() => () => clearTimeout(wheelGestureTimer.current), []);
  const cachedInputs = useRef<unknown[]>([]);
  useLayoutEffect(() => {
    const group = contentGroup.current;
    if (!group) return;
    const inputs = [
      all,
      visible,
      images,
      editing,
      edgePreview?.id,
      cacheVersion,
      detailScale,
      selectedIds,
    ];
    if (
      inputs.some((input, i) => input !== cachedInputs.current[i]) ||
      (!cameraActive && manipulating) ||
      (!cameraActive && Math.abs(cachedRasterScale.current - view.scale) > 1e-5)
    )
      group.clearCache();
    cachedInputs.current = inputs;
    if (cameraActive && all.length > 250 && !group.isCached()) {
      const box = group.getClientRect({ skipTransform: true });
      const ratio = cacheScale.current * Math.min(2, devicePixelRatio || 1);
      // Camera-only caching is bounded even for sparse or extreme-coordinate boards.
      // Data/visibility/image changes invalidate it; overlays use a separate layer.
      if (
        box.width > 0 &&
        box.height > 0 &&
        box.width * ratio <= 4096 &&
        box.height * ratio <= 4096 &&
        box.width * box.height * ratio * ratio <= 4_000_000
      ) {
        const listening = group.listening();
        group.listening(true);
        try {
          group.cache({
            x: box.x - 4 / ratio,
            y: box.y - 4 / ratio,
            width: box.width + 8 / ratio,
            height: box.height + 8 / ratio,
            pixelRatio: ratio,
            hitCanvasPixelRatio: ratio,
            imageSmoothingEnabled: true,
          });
          cachedRasterScale.current = view.scale;
        } finally {
          group.listening(listening);
        }
      }
    }
    group.getLayer()?.batchDraw();
  }, [
    cameraActive,
    all,
    visible,
    images,
    editing,
    edgePreview?.id,
    cacheVersion,
    detailScale,
    manipulating,
    selectedIds,
    idleRasterScale,
  ]);
  const visibleIds = new Set(visible.map((o) => o.id));
  const visibleSelection = JSON.stringify(
    selected.filter((id) => {
      const object = lookup.get(id);
      return object && visibleIds.has(id) && object.type !== 'connector' && !attached(object);
    }),
  );
  const followable = collab.peers.filter((peer) => peer.userId !== user.id && peer.viewport);
  const target = followable.find((peer) => peer.clientId === following)?.viewport;
  useEffect(() => {
    collab.awareness({
      viewport: following
        ? undefined
        : {
            x: (size.w / 2 - view.x) / view.scale,
            y: (size.h / 2 - view.y) / view.scale,
            scale: view.scale,
          },
    });
  }, [collab, following, view, size]);
  useEffect(() => {
    if (!following) return;
    if (!target) {
      setFollowing('');
      return;
    }
    setView({
      x: size.w / 2 - target.x * target.scale,
      y: size.h / 2 - target.y * target.scale,
      scale: target.scale,
    });
  }, [following, target?.x, target?.y, target?.scale, size]);
  useEffect(() => {
    if (!localMark) return;
    const timer = setTimeout(
      () => {
        setLocalMark(undefined);
        collab.awareness({ mark: undefined });
      },
      Math.max(1, localMark.until - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [collab, localMark]);
  const handleEdge =
    selected.length === 1 &&
    current &&
    visibleIds.has(current.id) &&
    (current.type === 'line' || current.type === 'arrow') &&
    (attached(current) || Math.min(Math.abs(current.w), Math.abs(current.h)) < 1)
      ? current
      : undefined;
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
        const cached = readCache<Board>(`syncteam-board:${user.id}:${boardId}`);
        if (cached && isUnavailable(e)) setBoard(cached);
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
      (JSON.parse(visibleSelection) as string[])
        .map((id) => stage.current!.findOne(`#${id}`))
        .filter(Boolean) as Konva.Node[],
    );
    tr.getLayer()?.batchDraw();
  }, [visibleSelection, tool]);
  const awarenessSelection = JSON.stringify(selected.slice(0, 100));
  useEffect(() => {
    collab.awareness({
      selection: JSON.parse(awarenessSelection) as string[],
      editing: editing ?? undefined,
    });
  }, [collab, awarenessSelection, editing]);
  function changeGroup(ungroup: boolean) {
    if (
      !editable ||
      selectedObjects.some((o) => !objectWritable(o)) ||
      (!ungroup && selectedObjects.length < 2)
    )
      return;
    collab.undo.stopCapturing();
    setObjectGroup(collab.doc, selected, ungroup ? undefined : crypto.randomUUID());
    collab.undo.stopCapturing();
  }
  function remove() {
    if (privateRound) {
      privateDrawing.current?.remove();
      return;
    }
    if (!editable || selectedObjects.some((o) => !objectWritable(o))) return;
    collab.undo.stopCapturing();
    deleteObjects(collab.doc, selected);
    setSelected([]);
    setEditing(null);
  }
  function copy() {
    const encoded = JSON.stringify({
      format: 'syncteam-clipboard',
      version: 1,
      boardId,
      objects: all
        .filter((o) => selectedIds.has(o.id))
        .map((o) => {
          if (!attached(o)) return o;
          const p = connectionPathPoints(o, all, lookup);
          return {
            ...o,
            x: p[0],
            y: p[1],
            w: p.at(-2)! - p[0],
            h: p.at(-1)! - p[1],
            rotation: 0,
          };
        }),
    });
    try {
      sessionStorage.setItem(`syncteam-clipboard:${user.id}`, encoded);
      localStorage.setItem(`syncteam-clipboard:${user.id}`, encoded);
    } catch {
      /* The native clipboard still works when browser storage is full. */
    }
    return encoded;
  }
  async function paste(value?: string, file?: File) {
    if (!editable) return;
    try {
      if (file) {
        const png = await normalizeImage(file);
        const asset = await uploadCanvasImage(boardId, user.id, png);
        const id = crypto.randomUUID();
        collab.undo.stopCapturing();
        addObject(collab.doc, {
          id,
          type: 'image',
          x: (size.w / 2 - view.x) / view.scale - asset.width / 2,
          y: (size.h / 2 - view.y) / view.scale - asset.height / 2,
          w: asset.width,
          h: asset.height,
          imageId: asset.imageId,
        });
        collab.undo.stopCapturing();
        setSelected([id]);
        return;
      }
      let encoded = value ?? '';
      if (value === undefined)
        try {
          encoded =
            localStorage.getItem(`syncteam-clipboard:${user.id}`) ??
            sessionStorage.getItem(`syncteam-clipboard:${user.id}`) ??
            '';
        } catch {
          /* Explicit native paste remains available without browser storage. */
        }
      const parsed = encoded ? parseClipboardObjects(encoded) : undefined;
      if (value && !parsed) {
        const id = crypto.randomUUID();
        collab.undo.stopCapturing();
        addObject(collab.doc, {
          id,
          type: 'text',
          x: (size.w / 2 - view.x) / view.scale - 160,
          y: (size.h / 2 - view.y) / view.scale - 60,
          w: 320,
          h: 120,
          text: value.slice(0, 20000),
          textColor,
          fill: '#ffffff',
          align: 'center',
        });
        collab.undo.stopCapturing();
        setSelected([id]);
        return;
      }
      const data = parsed?.objects ?? [];
      const source = parsed?.source;
      const copies = new Map<string, string>();
      if (source && source !== boardId) {
        for (const o of data)
          if (o.type === 'image' && o.imageId && !copies.has(o.imageId)) {
            const png = await getCanvasImage(source, user.id, o.imageId);
            copies.set(o.imageId, (await uploadCanvasImage(boardId, user.id, png)).imageId);
          }
      }
      if (!container.current || collab.access?.writable === false) return;
      const ids = new Map(data.map((o) => [o.id, crypto.randomUUID()]));
      const groups = new Map<string, string>();
      for (const o of data)
        if (o.groupId && !groups.has(o.groupId)) groups.set(o.groupId, crypto.randomUUID());
      collab.undo.stopCapturing();
      appendCanvasBackup(
        collab.doc,
        data.map((o) => ({
          ...o,
          id: ids.get(o.id)!,
          x: o.x + 30,
          y: o.y + 30,
          fromId: ids.get(o.fromId ?? ''),
          toId: ids.get(o.toId ?? ''),
          groupId: o.groupId ? groups.get(o.groupId) : undefined,
          imageId: o.imageId ? (copies.get(o.imageId) ?? o.imageId) : undefined,
        })),
      );
      collab.undo.stopCapturing();
      setSelected([...ids.values()]);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not paste these objects.');
    }
  }
  function arrange(action: ArrangeAction) {
    if (!editable) return;
    const patches = arrangeSelection(all, selected, action);
    if (!patches.size) {
      setError(
        ['horizontal', 'vertical'].includes(action)
          ? 'Choose at least three separate shapes or groups to distribute.'
          : 'Choose at least two separate shapes or groups to align.',
      );
      return;
    }
    collab.undo.stopCapturing();
    collab.doc.transact(() => {
      for (const [id, patch] of patches) patchObject(collab.doc, id, patch);
    }, LOCAL_ORIGIN);
    collab.undo.stopCapturing();
  }
  useEffect(() => {
    const inField = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
    const copying = (event: ClipboardEvent) => {
      if (privateRound || inField(event.target) || !selected.length || historyOpen) return;
      const encoded = copy();
      event.clipboardData?.setData('text/plain', encoded);
      event.preventDefault();
    };
    const pasting = (event: ClipboardEvent) => {
      if (privateRound || inField(event.target) || !editable || historyOpen) return;
      const file = [...(event.clipboardData?.files ?? [])].find((f) =>
        ['image/png', 'image/jpeg', 'image/webp'].includes(f.type),
      );
      const value = event.clipboardData?.getData('text/plain');
      event.preventDefault();
      void paste(value || undefined, file);
    };
    window.addEventListener('copy', copying);
    window.addEventListener('paste', pasting);
    return () => {
      window.removeEventListener('copy', copying);
      window.removeEventListener('paste', pasting);
    };
  }, [all, selected, editable, historyOpen, view, size, privateRound]);
  useEffect(() => {
    function down(e: KeyboardEvent) {
      if (historyOpen) {
        if (e.key === 'Escape') setHistoryOpen(false);
        return;
      }
      const target = e.target as HTMLElement;
      if (
        target.closest('[role="dialog"]') ||
        (!privateRound && target.closest('.private-drawing'))
      )
        return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)
        return;
      const mod = e.ctrlKey || e.metaKey;
      if (privateRound) {
        if (mod && ['z', 'y'].includes(e.key.toLowerCase())) {
          e.preventDefault();
          if (e.shiftKey || e.key.toLowerCase() === 'y') privateDrawing.current?.redo();
          else privateDrawing.current?.undo();
        } else if (['Delete', 'Backspace'].includes(e.key)) {
          e.preventDefault();
          privateDrawing.current?.remove();
        } else if (!mod) {
          const found = [...tools, ...extraTools].find(
            (t) => t.key.toLowerCase() === e.key.toLowerCase() && privateTools.includes(t.id),
          );
          if (found) activateTool(found.id);
          if (e.key === 'Escape') setBrushPickerOpen(false);
        }
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setSpace(true);
        return;
      }
      if (e.key === 'Escape') {
        setSelected([]);
        setEditing(null);
        setPendingImage(null);
        edgeDraft.current = null;
        setEdgePreview(null);
        setTool('select');
        setShare(false);
        setHelp(false);
        setLibrary(false);
        setExtraOpen(false);
        setBrushPickerOpen(false);
        setReaction(undefined);
        setCommentPin(undefined);
        setFollowing('');
        clearMark();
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
        return;
      }
      if (mod && e.key.toLowerCase() === 'v') {
        return;
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        void paste(copy());
        return;
      }
      if (mod && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        changeGroup(e.shiftKey);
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
      const found = [...tools, ...extraTools].find(
        (t) => t.key.toLowerCase() === e.key.toLowerCase(),
      );
      if (found && !mod) {
        if (editable || found.id === 'select' || found.id === 'hand') activateTool(found.id);
      }
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpace(false);
    };
    const blur = () => {
      marking.current = false;
      setSpace(false);
      setManipulating(false);
      setGuides({});
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [selected, all, editable, historyOpen, privateRound]);
  const world = (): Point => {
    const p = stage.current?.getPointerPosition() ?? { x: 0, y: 0 };
    const current = liveView.current;
    return { x: (p.x - current.x) / current.scale, y: (p.y - current.y) / current.scale };
  };
  const snap = (value: number) => (snapToGrid ? snapCoordinate(value) : value);
  function activateTool(next: Tool) {
    if (
      next === 'image' &&
      playful.game &&
      ['lobby', 'running', 'paused'].includes(playful.game.phase)
    )
      return;
    if (privateRound && !privateTools.includes(next)) return;
    if (next === 'eraser' && width < 1) setWidth(1);
    setExtraOpen(false);
    clearMark();
    if (next === 'image') {
      imageInput.current?.click();
      return;
    }
    setTool(next);
    setPendingImage(null);
    if (next !== 'select' && next !== 'hand') setSelected([]);
    setEditing(null);
    edgeDraft.current = null;
    setEdgePreview(null);
  }
  function clearMark() {
    marking.current = false;
    markPath.current = [];
    setLocalMark(undefined);
    collab.awareness({ mark: undefined });
  }
  function markAt(kind: 'highlighter' | 'laser', p: Point) {
    const points = kind === 'laser' ? [p.x, p.y] : [...markPath.current, p.x, p.y].slice(-192);
    markPath.current = points;
    setLocalMark({ kind, points, until: Date.now() + 1400 });
    collab.awareness({ mark: { kind, points } });
  }
  function recenter(point: Point) {
    setFollowing('');
    setView((v) => ({
      ...v,
      x: size.w / 2 - point.x * v.scale,
      y: size.h / 2 - point.y * v.scale,
    }));
  }
  async function selectImage(file: File) {
    setUploadingImage(true);
    try {
      const asset = await uploadCanvasImage(boardId, user.id, await normalizeImage(file));
      if (!container.current || collab.access?.writable === false) return;
      setPendingImage(asset);
      setSelected([]);
      setEditing(null);
      setLibrary(false);
      setTool('image');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not upload image.');
    } finally {
      setUploadingImage(false);
    }
  }
  function nodeAt(p: Point) {
    const layer = stage.current?.getLayers()[0];
    if (!layer) return;
    const currentView = liveView.current;
    const screen = {
      x: currentView.x + p.x * currentView.scale,
      y: currentView.y + p.y * currentView.scale,
    };
    const hit = layer.getIntersection(screen)?.findAncestor('.canvas-object');
    const object = hit && lookup.get(hit.id());
    if (object && !isEdge(object.type) && object.type !== 'pen') return object;
    for (let i = visible.length - 1; i >= 0; i--) {
      const o = visible[i];
      if (isEdge(o.type) || o.type === 'pen') continue;
      const b = bounds.get(o.id)!;
      if (p.x < b.x || p.x > b.x + b.w || p.y < b.y || p.y > b.y + b.h) continue;
      const group = layer.findOne<Konva.Group>(`#${o.id}`);
      const shape = group?.getChildren()[0] as Konva.Shape | undefined;
      if (shape?.intersects(screen)) return o;
    }
  }
  function snapEdgeEnd(
    p: Point,
    toward: Point,
    preferred = nodeAt(p),
    exclude?: string,
  ): EdgeEndpoint {
    const radius = 16 / view.scale;
    let closest = radius;
    let match: EdgeEndpoint | undefined;
    if (preferred?.id === exclude) preferred = undefined;
    for (const o of preferred ? [preferred] : visible) {
      if (o.id === exclude || isEdge(o.type) || o.type === 'pen') continue;
      const b = bounds.get(o.id)!;
      if (
        p.x < b.x - radius ||
        p.x > b.x + b.w + radius ||
        p.y < b.y - radius ||
        p.y > b.y + b.h + radius
      )
        continue;
      for (const anchor of anchorSides) {
        const point = anchorPoint(o, anchor);
        const d = distance(p, point);
        if (d >= closest) continue;
        closest = d;
        match = { ...point, target: { id: o.id, anchor } };
      }
    }
    if (match) return match;
    if (preferred) {
      const angle = (preferred.rotation * Math.PI) / 180;
      const dx = toward.x - preferred.x - preferred.w / 2;
      const dy = toward.y - preferred.y - preferred.h / 2;
      const x = dx * Math.cos(angle) + dy * Math.sin(angle);
      const y = dy * Math.cos(angle) - dx * Math.sin(angle);
      const anchor: Anchor =
        Math.abs(x) * preferred.h >= Math.abs(y) * preferred.w
          ? x >= 0
            ? 'right'
            : 'left'
          : y >= 0
            ? 'bottom'
            : 'top';
      return { ...anchorPoint(preferred, anchor), target: { id: preferred.id, anchor } };
    }
    return { x: snap(p.x), y: snap(p.y) };
  }
  function previewEdge(draft: EdgeDraft, point: Point): EdgePreview {
    const start = snapEdgeEnd(draft.start, point, draft.source && lookup.get(draft.source.id));
    const end = snapEdgeEnd(point, draft.start, nodeAt(point), start.target?.id);
    return { type: draft.type, start, end, routing: edgeRouting };
  }
  function movedEndpoint(o: CanvasObject, moveStart: boolean, point: Point): EdgePreview {
    const p = connectionPathPoints(o, all, lookup);
    const start: EdgeEndpoint = {
      x: p[0],
      y: p[1],
      target: o.fromId ? { id: o.fromId, anchor: o.fromAnchor ?? 'right' } : undefined,
    };
    const end: EdgeEndpoint = {
      x: p.at(-2)!,
      y: p.at(-1)!,
      target: o.toId ? { id: o.toId, anchor: o.toAnchor ?? 'left' } : undefined,
    };
    const other = moveStart ? end : start;
    const next = snapEdgeEnd(point, other, nodeAt(point), other.target?.id);
    return {
      id: o.id,
      type: o.type as EdgeTool,
      start: moveStart ? next : start,
      end: moveStart ? end : next,
      routing: o.routing,
    };
  }
  function pointerDown(e: Konva.KonvaEventObject<PointerEvent>) {
    if (privateRound) return;
    if (e.evt.button > 0 || tool === 'hand' || space || !editable || suppressTouch.current) return;
    if (tool === 'select' && e.target !== e.target.getStage()) return;
    const p = world();
    if (e.evt.pointerType === 'touch' && tool !== 'select') {
      pendingTouch.current = { point: p, shift: false };
      return;
    }
    if (tool === 'text' || tool === 'sticky') e.evt.preventDefault();
    beginDrawing(p, e.evt.shiftKey);
  }
  function eraseAt(a: Point, b: Point) {
    try {
      eraseSweep(collab.doc, readObjects(collab.doc), a, b, width, objectWritable);
    } catch (e) {
      erasing.current = undefined;
      setError((e as Error).message);
    }
  }
  function beginDrawing(p: Point, shift: boolean) {
    if (!editable || sealed.current) return;
    if (reaction) return;
    const game = playful.game;
    if (
      game &&
      !gameAreaWritable(game, user.id) &&
      overlapsGame({ x: p.x, y: p.y, w: 0, h: 0 }, game.area)
    ) {
      setError('This round area is reserved for its current player. You can draw elsewhere.');
      return;
    }
    setBrushPickerOpen(false);
    if (panel === 'brushes') closePanel();
    setEditing(null);
    if (tool === 'select') {
      setSelected(shift ? selected : []);
      setMarquee({ start: p, end: p });
      return;
    }
    if (tool === 'eraser') {
      collab.undo.stopCapturing();
      erasing.current = p;
      eraseAt(p, p);
      return;
    }
    if (tool === 'comment') {
      setCommentPin(p);
      setTool('select');
      return;
    }
    if (tool === 'highlighter' || tool === 'laser') {
      markPath.current = [];
      marking.current = tool === 'highlighter';
      markAt(tool, p);
      return;
    }
    if (tool === 'image') {
      if (!pendingImage) return;
      const scale = Math.min(1, 320 / Math.max(pendingImage.width, pendingImage.height));
      const w = pendingImage.width * scale,
        h = pendingImage.height * scale;
      const id = crypto.randomUUID();
      collab.undo.stopCapturing();
      addObject(collab.doc, {
        id,
        type: 'image',
        imageId: pendingImage.imageId,
        x: snap(p.x) - w / 2,
        y: snap(p.y) - h / 2,
        w,
        h,
        fill: '#00000000',
        strokeWidth: 0,
      });
      collab.undo.stopCapturing();
      setPendingImage(null);
      setSelected([id]);
      setTool('select');
      return;
    }
    if (tool === 'line' || tool === 'arrow') {
      edgeDraft.current = { type: tool, start: p, source: nodeAt(p) };
      return;
    }
    collab.undo.stopCapturing();
    const id = crypto.randomUUID();
    const textTarget = tool === 'text' ? nodeAt(p) : undefined;
    setBrushPickerOpen(false);
    const origin = textTarget
      ? { x: textTarget.x + textTarget.w / 2, y: textTarget.y + textTarget.h / 2 }
      : tool === 'pen'
        ? p
        : { x: snap(p.x), y: snap(p.y) };
    const w = ['text', 'sticky'].includes(tool) ? 220 : tool === 'pen' ? 1 : 0;
    const h = tool === 'sticky' ? 200 : tool === 'text' ? 50 : tool === 'pen' ? 1 : 0;
    if (tool === 'pen')
      collab.beginInk(
        { id, stroke, strokeWidth: width, opacity, brush },
        origin.x,
        origin.y,
        activeDoodle,
      );
    addObject(collab.doc, {
      id,
      type: tool as ObjectKind,
      x: origin.x - (tool === 'text' ? w / 2 : 0),
      y: origin.y - (tool === 'text' ? h / 2 : 0),
      w,
      h,
      fill: tool === 'sticky' && !fillChosen ? '#ffdc58' : fill,
      textColor: tool === 'text' ? textColor : undefined,
      stroke,
      strokeWidth: tool === 'text' || tool === 'sticky' ? 0 : width,
      opacity,
      align: tool === 'sticky' ? 'left' : 'center',
      text: tool === 'sticky' ? 'Your next great idea…' : tool === 'text' ? 'Write something…' : '',
      points: tool === 'pen' ? [0, 0] : [],
      ...(tool === 'pen' && brush !== 'normal' ? { brush: { v: 1 as const, kind: brush } } : {}),
    });
    if (tool === 'text' || tool === 'sticky') {
      flushSync(() => {
        setSelected([id]);
        setTool('select');
        setEditing(id);
      });
      textEditor.current?.focus();
      textEditor.current?.select();
    } else {
      setSelected([id]);
      drawing.current = { id, start: p, type: tool };
    }
  }
  function pointerMove(event: Konva.KonvaEventObject<PointerEvent>) {
    if (suppressTouch.current) return;
    const p = world();
    collab.awareness({ cursor: p });
    if (erasing.current && editable) {
      if (distance(erasing.current, p) >= Math.max(0.5, width / 8)) {
        eraseAt(erasing.current, p);
        if (erasing.current) erasing.current = p;
      }
      return;
    }
    if (pendingTouch.current && !pendingTouch.current.action) {
      const pending = pendingTouch.current;
      if (
        distance(p, pending.point) * view.scale < 4 ||
        ['text', 'sticky', 'image', 'comment', 'eraser'].includes(tool)
      )
        return;
      pendingTouch.current = null;
      beginDrawing(pending.point, pending.shift);
    }
    if (editable && tool === 'laser') {
      markAt('laser', p);
      return;
    }
    if (editable && tool === 'highlighter' && marking.current) {
      markAt('highlighter', p);
      return;
    }
    if (marquee) {
      setMarquee({ ...marquee, end: p });
      return;
    }
    if (edgeDraft.current) {
      setEdgePreview(previewEdge(edgeDraft.current, p));
      return;
    }
    const draw = drawing.current;
    if (!editable || sealed.current) {
      drawing.current = null;
      return;
    }
    if (!draw) return;
    if (draw.type === 'pen') {
      const o = objectsMap(collab.doc).get(draw.id);
      const points = (o?.get('points') ?? []) as number[] | Y.Array<number>;
      let lastX = (points instanceof Y.Array ? points.get(points.length - 2) : points.at(-2)) ?? 0;
      let lastY = (points instanceof Y.Array ? points.get(points.length - 1) : points.at(-1)) ?? 0;
      const moved: number[] = [];
      const capture = (x: number, y: number) => {
        x -= draw.start.x;
        y -= draw.start.y;
        if (Math.hypot(x - lastX, y - lastY) > 1.5 / view.scale) {
          moved.push(x, y);
          lastX = x;
          lastY = y;
        }
      };
      const samples = event.evt.getCoalescedEvents?.();
      const content = stage.current?.content;
      if (content && samples && samples.length > 1) {
        const box = content.getBoundingClientRect(),
          current = liveView.current;
        const scaleX = box.width / content.clientWidth || 1;
        const scaleY = box.height / content.clientHeight || 1;
        for (const point of samples)
          capture(
            ((point.clientX - box.left) / scaleX - current.x) / current.scale,
            ((point.clientY - box.top) / scaleY - current.y) / current.scale,
          );
      }
      capture(p.x, p.y);
      if (moved.length) {
        appendPenPoints(collab.doc, draw.id, moved);
        for (let i = 0; i < moved.length; i += 2)
          collab.preview.pointInk(moved[i] + draw.start.x, moved[i + 1] + draw.start.y);
      }
    } else {
      const x = snap(Math.min(draw.start.x, p.x));
      const y = snap(Math.min(draw.start.y, p.y));
      patchObject(collab.doc, draw.id, {
        x,
        y,
        w: snap(Math.max(draw.start.x, p.x)) - x,
        h: snap(Math.max(draw.start.y, p.y)) - y,
      });
    }
  }
  function pointerUp() {
    if (!editable || sealed.current) {
      drawing.current = null;
      edgeDraft.current = null;
      pendingTouch.current = null;
      erasing.current = undefined;
      marking.current = false;
      return;
    }
    if (suppressTouch.current) return;
    if (erasing.current) {
      eraseAt(erasing.current, world());
      erasing.current = undefined;
      collab.undo.stopCapturing();
      return;
    }
    const pending = pendingTouch.current;
    pendingTouch.current = null;
    if (pending) {
      if (pending.action) pending.action();
      else beginDrawing(pending.point, pending.shift);
    }
    marking.current = false;
    const draft = edgeDraft.current;
    if (draft) {
      edgeDraft.current = null;
      setEdgePreview(null);
      const p = world();
      const endPoint =
        distance(draft.start, p) * view.scale < 4
          ? { x: draft.start.x + 180, y: draft.start.y }
          : p;
      const { start, end, routing } = previewEdge(draft, endPoint);
      const id = crypto.randomUUID();
      collab.undo.stopCapturing();
      addObject(collab.doc, {
        id,
        type: draft.type,
        x: start.x,
        y: start.y,
        w: end.x - start.x,
        h: end.y - start.y,
        fromId: start.target?.id,
        fromAnchor: start.target?.anchor,
        toId: end.target?.id,
        toAnchor: end.target?.anchor,
        routing: routing === 'straight' ? undefined : routing,
        stroke,
        strokeWidth: width,
        opacity,
      });
      collab.undo.stopCapturing();
      setSelected([id]);
      setTool('select');
      return;
    }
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
    const item = objectsMap(collab.doc).get(draw.id);
    const o = item ? materializeObject(item, draw.id) : undefined;
    if (o?.type === 'pen') {
      const points = simplify(o.points, 1 / view.scale);
      const box = pointBounds(points);
      patchObject(collab.doc, o.id, {
        x: o.x + box.x,
        y: o.y + box.y,
        w: Math.max(1, box.w),
        h: Math.max(1, box.h),
        points: points.map((v, i) => v - (i % 2 ? box.y : box.x)),
      });
      collab.finishInk();
    } else if (o && Math.abs(o.w) < 5 && Math.abs(o.h) < 5)
      patchObject(collab.doc, o.id, { w: 180, h: draw.type === 'ellipse' ? 120 : 100 });
    else if (o && snapToGrid && (o.w === 0 || o.h === 0))
      patchObject(collab.doc, o.id, { w: o.w || GRID_SIZE, h: o.h || GRID_SIZE });
    drawing.current = null;
    collab.undo.stopCapturing();
    if (draw.type !== 'pen') setTool('select');
  }
  finishGesture.current = () => {
    pointerUp();
    textEditor.current?.blur();
    if (activeObjectDrag.current)
      stage.current?.findOne('#' + activeObjectDrag.current)?.stopDrag();
    transformer.current?.stopTransform();
    collab.undo.stopCapturing();
  };
  function selectObject(
    o: CanvasObject,
    e: Konva.KonvaEventObject<PointerEvent>,
    released = false,
  ) {
    if (reaction) {
      e.cancelBubble = true;
      const b = objectBounds(o, all),
        p = world(),
        emoji = reaction;
      setReaction(undefined);
      void api(`/boards/${boardId}/objects/${o.id}/reactions/${emoji}`, {
        method: 'PUT',
        body: JSON.stringify({
          x: Math.max(0, Math.min(1, (p.x - b.x) / Math.max(1, b.w))),
          y: Math.max(0, Math.min(1, (p.y - b.y) / Math.max(1, b.h))),
        }),
      })
        .then(() => playful.refresh())
        .catch((err) => setError(err.message));
      return;
    }
    if (space || suppressTouch.current || (tool !== 'select' && tool !== 'eraser')) return;
    e.cancelBubble = true;
    if (!released && e.evt.pointerType === 'touch' && tool === 'eraser') {
      pendingTouch.current = {
        point: world(),
        shift: false,
        action: () => selectObject(o, e, true),
      };
      return;
    }
    if (tool === 'eraser' && editable && objectWritable(o)) {
      beginDrawing(world(), false);
      return;
    }
    if (tool !== 'select') return;
    const members = groupSelection(all, [o.id]);
    if (e.evt.shiftKey)
      setSelected(
        selectedIds.has(o.id)
          ? selected.filter((id) => !members.includes(id))
          : [...selected, ...members],
      );
    else if (!selectedIds.has(o.id)) setSelected([o.id]);
  }
  function zoom(scale: number, center = { x: size.w / 2, y: size.h / 2 }) {
    setFollowing('');
    setView(anchoredZoom(view, center, center, scale));
  }
  function touchPoint(e: ReactPointerEvent) {
    const rect = container.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }
  function touchStart(e: ReactPointerEvent) {
    if (
      e.pointerType !== 'touch' ||
      !(e.target instanceof Element) ||
      !e.target.closest('.konvajs-content')
    )
      return;
    touchPoints.current.set(e.pointerId, touchPoint(e));
    if (touchPoints.current.size < 2) return;
    e.stopPropagation();
    if (touchPoints.current.size > 2) return;
    pendingTouch.current = null;
    edgeDraft.current = null;
    setEdgePreview(null);
    // A single-finger stroke already drawn before the second touch is committed.
    if (drawing.current) pointerUp();
    setMarquee(null);
    suppressTouch.current = true;
    transformer.current?.stopTransform();
    stage.current?.stopDrag();
    stage.current?.find('.canvas-object, .edge-handle').forEach((node) => node.stopDrag());
    const [a, b] = touchPoints.current.values();
    pinch.current = {
      view: { ...view, x: stage.current?.x() ?? view.x, y: stage.current?.y() ?? view.y },
      center: midpoint(a, b),
      distance: Math.max(1, distance(a, b)),
    };
  }
  function touchMove(e: ReactPointerEvent) {
    if (!touchPoints.current.has(e.pointerId)) return;
    touchPoints.current.set(e.pointerId, touchPoint(e));
    if (!suppressTouch.current) return;
    e.stopPropagation();
    if (!pinch.current || touchPoints.current.size < 2) return;
    const [a, b] = touchPoints.current.values(),
      start = pinch.current;
    setView(
      anchoredZoom(
        start.view,
        start.center,
        midpoint(a, b),
        (start.view.scale * distance(a, b)) / start.distance,
      ),
    );
  }
  function touchEnd(e: ReactPointerEvent) {
    if (!touchPoints.current.delete(e.pointerId)) return;
    if (suppressTouch.current) {
      e.stopPropagation();
      pinch.current = null;
      if (!touchPoints.current.size) suppressTouch.current = false;
    } else if (e.type === 'pointercancel') {
      pendingTouch.current = null;
      edgeDraft.current = null;
      setEdgePreview(null);
      if (drawing.current) pointerUp();
      setMarquee(null);
    }
  }
  function fit() {
    setFollowing('');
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
    if (privateRound) {
      privateDrawing.current?.patch(patch);
      return;
    }
    if (!editable || selectedObjects.some((o) => !objectWritable(o))) return;
    const range = textRange.current;
    if (range && relativeRange.current?.id === editing) {
      const start = Y.createAbsolutePositionFromRelativePosition(
          relativeRange.current.start,
          collab.doc,
        ),
        end = Y.createAbsolutePositionFromRelativePosition(relativeRange.current.end, collab.doc);
      if (start && end) {
        range.start = start.index;
        range.end = end.index;
      }
    }
    if (editing && range?.id === editing && range.end > range.start) {
      const style = {
        ...(patch.bold === undefined ? {} : { bold: patch.bold }),
        ...(patch.italic === undefined ? {} : { italic: patch.italic }),
        ...(patch.fontSize === undefined ? {} : { fontSize: patch.fontSize }),
        ...(patch.textColor === undefined ? {} : { color: patch.textColor }),
      };
      if (Object.keys(style).length) {
        collab.undo.stopCapturing();
        formatText(collab.doc, editing, range.start, range.end - range.start, style);
        collab.undo.stopCapturing();
        return;
      }
    }
    collab.doc.transact(() => {
      (editing ? [editing] : selected).forEach((id) => patchObject(collab.doc, id, patch));
    }, LOCAL_ORIGIN);
  }
  function layoutSelection() {
    if (!editable) return;
    const positions = layeredLayout(all, selected);
    if (positions.length < 2) return;
    collab.undo.stopCapturing();
    collab.doc.transact(() => {
      for (const { id, x, y } of positions) patchObject(collab.doc, id, { x, y });
    }, LOCAL_ORIGIN);
    collab.undo.stopCapturing();
  }
  function changeColor(color: string) {
    if (!editable) return;
    if (
      editing &&
      current?.type === 'text' &&
      textRange.current?.id === editing &&
      textRange.current.end > textRange.current.start
    ) {
      patchSelected({ textColor: color });
      return;
    }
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
  function reorder(forward: boolean) {
    if (!editable) return;
    collab.undo.stopCapturing();
    moveObjectsOneLayer(collab.doc, selectedIds, forward);
    collab.undo.stopCapturing();
  }
  async function rename() {
    if (board?.role !== 'owner') return;
    const title = await dialogs.prompt({
      title: 'Rename canvas',
      label: 'Canvas name',
      initialValue: board.title,
      confirmLabel: 'Save name',
      maxLength: 120,
      returnFocus: document.querySelector<HTMLElement>('.title-button'),
    });
    if (!title?.trim()) return;
    try {
      await api(`/boards/${boardId}`, { method: 'PATCH', body: JSON.stringify({ title }) });
      setBoard({ ...board, title });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function loadBackup(file: File) {
    setError('');
    try {
      const imported = await importCanvasBackup(file, boardId, user.id, all.length);
      if (!container.current || collab.access?.writable === false) return;
      collab.undo.stopCapturing();
      appendCanvasBackup(collab.doc, imported);
      collab.undo.stopCapturing();
      setEditing(null);
      setSelected(imported.map((o) => o.id));
      setTool('select');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not import this canvas.');
    }
  }
  async function exportBoard(format: 'png' | 'png-all' | 'svg' | 'json' | 'pdf') {
    setExportOpen(false);
    const name = (board?.title ?? 'SyncTeam').replace(/[^a-z0-9 -]/gi, '');
    const credited = creditedArtwork(all, playful.data.credits);
    if (format === 'pdf' || format === 'png-all') {
      try {
        const url = URL.createObjectURL(
          await (format === 'pdf'
            ? canvasPdf(credited, boardId, user.id)
            : canvasPng(credited, boardId, user.id)),
        );
        download(url, `${name}.${format === 'pdf' ? 'pdf' : 'png'}`);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch (error) {
        setError(error instanceof Error ? error.message : 'Could not export this canvas.');
      }
      return;
    }
    if (format === 'png') {
      if (!stage.current) return;
      const resumePreview = collab.preview.capture?.();
      const overlay = stage.current.find('.export-hide');
      overlay.forEach((node) => node.hide());
      try {
        contentGroup.current?.clearCache();
        download(stage.current.toDataURL({ pixelRatio: 2 }), `${name}.png`);
      } finally {
        overlay.forEach((node) => node.show());
        resumePreview?.();
        setCacheVersion((value) => value + 1);
      }
    } else {
      const imageUrls = await boardImageUrls(boardId, user.id, all);
      const data =
        format === 'json'
          ? JSON.stringify(
              {
                format: 'syncteam',
                version: 1,
                objects: all,
                credits: relevantCredits(all, playful.data.credits),
                ...(imageUrls.size ? { images: Object.fromEntries(imageUrls) } : {}),
                ...(conflictObjects.length
                  ? {
                      conflicts: conflictObjects.map(({ object, fields }) => ({
                        objectId: object.id,
                        fields,
                      })),
                    }
                  : {}),
              },
              null,
              2,
            )
          : exportSvg(credited, measureLabel, imageUrls);
      const url = URL.createObjectURL(
        new Blob([data], { type: format === 'json' ? 'application/json' : 'image/svg+xml' }),
      );
      download(url, `${name}.${format}`);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }
  const editingObject = editing ? lookup.get(editing) : undefined;
  const editingLabel = editingObject ? labelConfig(editingObject, all) : undefined;
  const editingEdge = !!editingObject && isEdge(editingObject.type);
  const standaloneText = editingObject?.type === 'text';
  const textTopPadding =
    standaloneText && editingLabel
      ? Math.max(
          0,
          (editingObject.h -
            measureLabel({ ...editingLabel, height: undefined }).lines.length *
              editingLabel.fontSize *
              editingLabel.lineHeight) /
            2,
        ) * view.scale
      : 0;
  const handlePoints = handleEdge ? connectionPathPoints(handleEdge, all, lookup) : [];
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
  const selectEvent = useRef(selectObject);
  selectEvent.current = selectObject;
  const editMode = useRef({ editable, tool });
  editMode.current = { editable, tool };
  const selectionDragEnabled = editable && (tool === 'select' || tool === 'hand');
  const previewTransform = (ended = false) => {
    const ids = selectedObjects.map((o) => o.id);
    queueMicrotask(() => {
      if (collab.doc.isDestroyed) return;
      const poses = ids.flatMap((id) => {
        const value = objectsMap(collab.doc).get(id),
          node = stage.current?.findOne(`#${id}`);
        if (!value || !node) return [];
        const o = materializeObject(value, id),
          w = ended ? o.w : o.w * node.scaleX(),
          h = ended ? o.h : o.h * node.scaleY();
        return [
          {
            id,
            x: ended ? o.x : node.x() - w / 2,
            y: ended ? o.y : node.y() - h / 2,
            w,
            h,
            rotation: ended ? o.rotation : node.rotation(),
          },
        ];
      });
      collab.preview.publish(poses, ended);
    });
  };
  const objectNodes = useMemo(
    () =>
      visible.map((o) => (
        <CanvasNode
          key={o.id}
          object={o}
          all={all}
          lookup={lookup}
          image={o.imageId ? images.get(o.imageId) : undefined}
          editing={editing === o.id}
          detail={
            o.type === 'text' ||
            selectedIds.has(o.id) ||
            o.fontSize * detailScale >= 8 ||
            o.textRuns?.some((run) => (run.fontSize ?? o.fontSize) * detailScale >= 8) === true
          }
          hidden={edgePreview?.id === o.id}
          draggable={
            selectionDragEnabled &&
            !reaction &&
            objectWritable(o) &&
            o.type !== 'connector' &&
            !attached(o)
          }
          onSelect={(e) => {
            e.currentTarget.draggable(
              editMode.current.editable &&
                !reaction &&
                objectWritable(o) &&
                editMode.current.tool === 'select' &&
                o.type !== 'connector' &&
                !attached(o),
            );
            selectEvent.current(o, e);
          }}
          onEdit={() => {
            if (
              editMode.current.editable &&
              objectWritable(o) &&
              editMode.current.tool === 'select' &&
              o.type !== 'pen' &&
              o.type !== 'image'
            ) {
              setEditing(o.id);
              setSelected([o.id]);
            }
          }}
          onDragStart={() => {
            collab.preview.begin('translate');
            activeObjectDrag.current = o.id;
            collab.undo.stopCapturing();
            dragStarts.current = all.filter(
              (n) => !attached(n) && (selectedIds.has(n.id) || n.id === o.id),
            );
            dragBounds.current = selectionBounds(dragStarts.current.map((n) => bounds.get(n.id)!));
          }}
          onDrag={(node, ended) => {
            if (!editMode.current.editable || sealed.current) return;
            let x = snap(node.x() - o.w / 2),
              y = snap(node.y() - o.h / 2);
            const original = dragStarts.current.find((n) => n.id === o.id);
            if (smartSnap && !snapToGrid && dragBounds.current && original) {
              const excluded = new Set(dragStarts.current.map((n) => n.id));
              const targets = visible.filter((n) => !excluded.has(n.id) && !isEdge(n.type));
              const aligned = alignDrag(
                dragBounds.current,
                { x: x - original.x, y: y - original.y },
                targets.map((n) => bounds.get(n.id)!),
                6 / cacheScale.current,
              );
              x = original.x + aligned.x;
              y = original.y + aligned.y;
              setGuides(aligned.guides);
            }
            if (snapToGrid || smartSnap) node.position({ x: x + o.w / 2, y: y + o.h / 2 });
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
            const moving = dragStarts.current.map((original) =>
              materializeObject(objectsMap(collab.doc).get(original.id)!, original.id),
            );
            collab.preview.publish(
              moving.map(({ id, x, y, w, h, rotation }) => ({ id, x, y, w, h, rotation })),
              ended,
            );
          }}
          onTransformMove={() => {
            previewTransform();
          }}
          onTransform={(node) => {
            if (!editMode.current.editable || sealed.current) return;
            if (o.type === 'line' || o.type === 'arrow') {
              const matrix = node.getTransform();
              const start = matrix.point({ x: 0, y: 0 }),
                end = matrix.point({ x: o.w, y: o.h });
              node.scaleX(1);
              node.scaleY(1);
              node.rotation(0);
              const first = snapEdgeEnd(start, end);
              const last = snapEdgeEnd(end, start, nodeAt(end), first.target?.id);
              node.position(midpoint(first, last));
              setEdgeEndpoints(collab.doc, o.id, first, last);
              previewTransform(true);
              return;
            }
            const sx = node.scaleX(),
              sy = node.scaleY();
            const minimum = o.type === 'pen' ? 1 : 10;
            const w = Math.max(minimum, o.w * sx),
              h = Math.max(minimum, o.h * sy);
            const rotation = node.rotation();
            const next = { x: node.x() - w / 2, y: node.y() - h / 2, w, h };
            const anchor = resizeAnchor.current;
            const box =
              snapToGrid &&
              anchor &&
              anchor !== 'rotater' &&
              selectedObjects.length === 1 &&
              o.type !== 'pen' &&
              Math.abs(rotation % 360) < 1e-6
                ? snapResize(o, next, anchor)
                : next;
            node.scaleX(1);
            node.scaleY(1);
            if (box !== next) node.position({ x: box.x + box.w / 2, y: box.y + box.h / 2 });
            patchObject(collab.doc, o.id, {
              ...box,
              rotation,
              ...(o.type === 'pen'
                ? { points: o.points.map((value, i) => value * (i % 2 ? sy : sx)) }
                : {}),
            });
            previewTransform(true);
          }}
        />
      )),
    [
      visible,
      all,
      images,
      editing,
      edgePreview?.id,
      editable,
      selectionDragEnabled,
      reaction,
      playful.game?.revision,
      selected,
      selectedIds,
      lookup,
      bounds,
      snapToGrid,
      smartSnap,
      collab,
      detailScale,
    ],
  );
  return (
    <div className={'editor' + (stickerEditing ? ' sticker-editor' : '')}>
      <header className="editor-top">
        <div className="editor-breadcrumb">
          <button
            className="back-button"
            onClick={back}
            aria-label={stickerEditing ? 'Back to sticker drawer' : 'Back to canvases'}
          >
            <ArrowLeft size={18} />
          </button>
          <button
            className="editor-brand"
            onClick={back}
            aria-label={stickerEditing ? 'Back to sticker drawer' : 'Back to dashboard'}
          >
            <Logo markOnly />
          </button>
          <span className="slash">/</span>
          <button className="title-button" onClick={rename} disabled={stickerEditing}>
            <strong>{board?.title ?? 'Your canvas'}</strong>
            {board?.role === 'owner' && !stickerEditing && <ChevronDown size={14} />}
          </button>
          <span className="board-access">
            {stickerEditing ? 'Editing sticker' : board && !editable ? 'View only' : 'Team canvas'}
          </span>
        </div>
        <div className="editor-connection">
          <div className={`sync-status status-${collab.status}`} role="status">
            {collab.status === 'offline' || collab.status === 'denied' ? (
              <WifiOff size={13} />
            ) : collab.status === 'synced' ? (
              <span className="status-dot" />
            ) : (
              <Loader2 size={13} className="spin" />
            )}
            <span>
              {privateRound ? 'Private round · only you can see your drawing' : statusText}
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
          {!user.guestBoardId && (
            <button
              ref={playControl}
              className={`play-control${playful.game && ['ended', 'revealed'].includes(playful.game.phase) ? ' completed-round' : playful.game && ['running', 'paused'].includes(playful.game.phase) ? ' playing' : ''}`}
              onClick={() => openPanel('play')}
            >
              <Gamepad2 size={16} />{' '}
              {playful.game && ['running', 'paused'].includes(playful.game.phase)
                ? 'Playing'
                : 'Play'}
            </button>
          )}
        </div>
        <div className="editor-actions">
          {!user.guestBoardId && <InvitationsButton iconOnly />}
          <button
            className="icon-button"
            ref={reactionControl}
            title="Reactions"
            aria-label="React to a drawing"
            disabled={privateRound}
            onClick={() => openPanel('reactions')}
          >
            <Smile size={18} />
          </button>
          {!user.guestBoardId && (
            <button
              className="icon-button"
              title="Stickers"
              aria-label="Your stickers"
              disabled={privateRound}
              onClick={() => openPanel('stickers')}
            >
              <Sticker size={18} />
            </button>
          )}
          <button
            className="icon-button"
            title="Version history"
            aria-label="Version history"
            disabled={privateRound}
            onClick={() => setHistoryOpen(true)}
          >
            <History size={18} />
          </button>
          <div className="export-wrap">
            <button
              className="icon-button export-button"
              onClick={() => setExportOpen(!exportOpen)}
              title="Export canvas"
              aria-label="Export canvas"
              disabled={privateRound}
            >
              <Download size={18} />
            </button>
            {exportOpen && (
              <div className="dropdown export-menu">
                <button onClick={() => exportBoard('png')}>PNG · current view</button>
                <button onClick={() => exportBoard('png-all')}>PNG · entire canvas</button>
                <button onClick={() => exportBoard('svg')}>SVG · entire canvas</button>
                <button onClick={() => exportBoard('pdf')}>PDF · entire canvas</button>
                <button onClick={() => exportBoard('json')}>JSON · local backup</button>
                <button
                  disabled={!editable}
                  onClick={() => {
                    setExportOpen(false);
                    importInput.current?.click();
                  }}
                >
                  Import JSON backup
                </button>
              </div>
            )}
          </div>
          {!user.guestBoardId && (
            <button className="button primary share-button" onClick={() => openPanel('share')}>
              <Share2 size={15} />
              Share canvas
            </button>
          )}
        </div>
        {stickerEditing && (
          <button
            className="button primary sticker-edit-done"
            disabled={!!collab.pending || collab.status !== 'synced'}
            onClick={back}
          >
            <Check size={17} />
            Done editing
          </button>
        )}
      </header>
      <div
        className={`canvas-shell cursor-${space ? 'hand' : tool}${showGrid ? ' canvas-grid-visible' : ''}${manipulating ? ' canvas-manipulating' : ''}`}
        role="main"
        aria-label="Canvas workspace"
        data-object-count={all.length}
        data-participant-count={uniquePeers.length || 1}
        ref={container}
        onPointerDownCapture={(e) => {
          if (e.target instanceof Element && e.target.closest('.konvajs-content')) {
            setLibrary(false);
            setExtraOpen(false);
            setBrushPickerOpen(false);
            setFollowing('');
          }
          touchStart(e);
        }}
        onPointerMoveCapture={(e) => {
          touchMove(e);
          if (tool === 'eraser') {
            const r = container.current!.getBoundingClientRect();
            setEraserPosition(
              e.target instanceof Element && e.target.closest('.konvajs-content')
                ? { x: e.clientX - r.left, y: e.clientY - r.top }
                : undefined,
            );
          }
        }}
        onPointerLeave={() => setEraserPosition(undefined)}
        onPointerUpCapture={touchEnd}
        onPointerCancelCapture={(e) => {
          marking.current = false;
          setManipulating(false);
          setGuides({});
          touchEnd(e);
        }}
        onTouchStartCapture={(e) => {
          if (suppressTouch.current) e.stopPropagation();
        }}
        onTouchMoveCapture={(e) => {
          if (suppressTouch.current) e.stopPropagation();
        }}
        style={{
          cursor:
            tool === 'eraser' && eraserPosition
              ? 'none'
              : toolCursor(space ? 'hand' : tool, width * view.scale),
          backgroundSize: `${GRID_SIZE * liveView.current.scale}px ${GRID_SIZE * liveView.current.scale}px`,
          backgroundPosition: `${liveView.current.x}px ${liveView.current.y}px`,
        }}
        data-camera-active={cameraActive}
      >
        {tool === 'eraser' && eraserPosition && (
          <div
            className="eraser-outline"
            aria-hidden="true"
            style={{
              left: eraserPosition.x,
              top: eraserPosition.y,
              width: width * view.scale,
              height: width * view.scale,
            }}
          />
        )}
        {playful.game && !['ended', 'revealed'].includes(playful.game.phase) && (
          <>
            <RoundBar
              game={playful.game}
              user={user}
              onOpen={() => openPanel('play')}
              expanded={panel === 'play'}
              canPlay={board?.role !== 'viewer' && !board?.archived}
              finishing={turnSealed}
            />
            <div
              className="game-area-label"
              style={{
                left: view.x + playful.game.area.x * view.scale,
                top: view.y + playful.game.area.y * view.scale,
                width: playful.game.area.w * view.scale,
                height: playful.game.area.h * view.scale,
              }}
            >
              {playful.game.prompt}
            </div>
          </>
        )}
        {playful.game && ['ended', 'revealed'].includes(playful.game.phase) && (
          <div
            key={playful.game.id + playful.game.round}
            className="round-completion-fold"
            style={
              {
                '--round-fold-x':
                  (playControl.current?.getBoundingClientRect().x ?? 160) +
                  (playControl.current?.offsetWidth ?? 0) / 2 -
                  (container.current?.getBoundingClientRect().x ?? 0) -
                  size.w / 2 +
                  'px',
                '--round-fold-y':
                  (playControl.current?.getBoundingClientRect().y ?? 0) +
                  (playControl.current?.offsetHeight ?? 0) / 2 -
                  (container.current?.getBoundingClientRect().y ?? 0) -
                  34 +
                  'px',
              } as React.CSSProperties
            }
            aria-hidden="true"
          >
            <Gamepad2 size={17} />
            Round complete
          </div>
        )}
        {privateGame && (
          <div className="private-round-shield">
            <PrivateDrawing
              key={privateGame.id + ':' + privateGame.round}
              ref={privateDrawing}
              game={privateGame}
              user={user}
              brush={brush}
              color={stroke}
              fill={fill}
              textColor={textColor}
              onTool={(t) => setTool(t as Tool)}
              onSelection={setPrivateSelection}
              onObjects={minimap ? setPrivateObjects : undefined}
              onPan={(dx, dy) => setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }))}
              width={width}
              opacity={opacity}
              tool={tool}
              onHistory={setPrivateHistory}
              bounds={{
                left: view.x + privateGame.area.x * view.scale,
                top: view.y + privateGame.area.y * view.scale,
                width: privateGame.area.w * view.scale,
                height: privateGame.area.h * view.scale,
              }}
              onReady={async () => {
                const ready = (revision: number) =>
                  api(`/game-sessions/${privateGame.id}/actions`, {
                    method: 'POST',
                    body: JSON.stringify({
                      action: 'ready',
                      revision,
                      requestId: crypto.randomUUID(),
                    }),
                  });
                let result;
                try {
                  result = await ready(privateGame.revision);
                } catch (e) {
                  if ((e as { code?: string }).code !== 'ROUND_REVISION') throw e;
                  const fresh = await api(`/game-sessions/${privateGame.id}`);
                  if (fresh.session.ready.includes(user.id)) result = fresh;
                  else result = await ready(fresh.session.revision);
                }
                const { session } = result;
                playful.setGame(session);
              }}
            />
          </div>
        )}
        {reaction && (
          <div className="reaction-armed">
            Click a drawing to add a {reaction}
            <button onClick={() => setReaction(undefined)}>Cancel</button>
          </div>
        )}
        <ReactionBadges
          data={playful.data.reactions}
          objects={all}
          user={user}
          view={view}
          onWithdraw={(r) => {
            void api(`/boards/${boardId}/objects/${r.objectId}/reactions/${r.emoji}`, {
              method: 'DELETE',
            })
              .then(() => playful.refresh())
              .catch((e) => setError(e.message));
          }}
        />
        <PlayfulCredits credits={relevantCredits(all, playful.data.credits)} />
        <Stage
          ref={stage}
          width={size.w}
          height={size.h}
          x={liveView.current.x}
          y={liveView.current.y}
          scaleX={liveView.current.scale}
          scaleY={liveView.current.scale}
          draggable={tool === 'hand' || space}
          onDragStart={() => setManipulating(true)}
          onDragMove={(e) => {
            if (!suppressTouch.current && e.target === stage.current)
              previewView((v) => ({ ...v, x: e.target.x(), y: e.target.y() }), all.length > 250);
          }}
          onDragEnd={(e) => {
            activeObjectDrag.current = undefined;
            setManipulating(false);
            setGuides({});
            if (e.target === stage.current)
              setView((v) => ({ ...v, x: e.target.x(), y: e.target.y() }));
          }}
          onPointerDown={pointerDown}
          onPointerMove={pointerMove}
          onPointerUp={pointerUp}
          onWheel={(e) => {
            setWheelGesture(true);
            clearTimeout(wheelGestureTimer.current);
            wheelGestureTimer.current = setTimeout(() => {
              finishCamera();
              setWheelGesture(false);
            }, 250);
            setLibrary(false);
            setExtraOpen(false);
            setFollowing('');
            e.evt.preventDefault();
            if (e.evt.ctrlKey || e.evt.metaKey || Math.abs(e.evt.deltaY) >= 50) {
              const point = stage.current!.getPointerPosition()!;
              const factor = Math.exp(-e.evt.deltaY * 0.0025);
              previewView(
                (current) => anchoredZoom(current, point, point, current.scale * factor),
                all.length > 250,
              );
            } else {
              const { deltaX, deltaY } = e.evt;
              previewView(
                (current) => ({
                  ...current,
                  x: current.x - deltaX,
                  y: current.y - deltaY,
                }),
                all.length > 250,
              );
            }
          }}
        >
          <Layer>
            <Group ref={contentGroup} name="canvas-content" listening={!cameraActive}>
              {objectNodes}
            </Group>
          </Layer>
          <RemotePreviewLayer
            channel={collab.preview}
            objects={all}
            excluded={edgePreview?.id ?? editing ?? undefined}
            hiddenId={edgePreview?.id}
            render={(object, composed) => (
              <CanvasNode
                key={object.id}
                object={object}
                idPrefix="preview-"
                all={composed}
                lookup={new Map(composed.map((o) => [o.id, o]))}
                image={object.imageId ? images.get(object.imageId) : undefined}
                editing={false}
                detail
                hidden={false}
                draggable={false}
                onSelect={() => {}}
                onEdit={() => {}}
                onDragStart={() => {}}
                onDrag={() => {}}
                onTransform={() => {}}
              />
            )}
          />
          <Layer name="export-hide">
            {[...collab.arrivals.keys()].map((id) => {
              const box = bounds.get(id);
              return (
                box &&
                visibleIds.has(id) && (
                  <Rect
                    key={id}
                    name="reconnect-arrival"
                    listening={false}
                    x={box.x - 5}
                    y={box.y - 5}
                    width={box.w + 10}
                    height={box.h + 10}
                    stroke="#38846c"
                    strokeWidth={2 / view.scale}
                    fill="#51c39b25"
                  />
                )
              );
            })}
            {localMark && <MarkOverlay mark={localMark} scale={view.scale} />}
            {collab.peers
              .filter((peer) => peer.userId !== user.id && peer.mark)
              .map((peer) => (
                <MarkOverlay key={peer.clientId} mark={peer.mark!} scale={view.scale} />
              ))}
            <Transformer
              ref={transformer}
              visible={
                editable &&
                selectedObjects.every(objectWritable) &&
                tool === 'select' &&
                !editing &&
                !handleEdge
              }
              rotateEnabled
              onTransformStart={() => {
                collab.preview.begin('transform');
                resizeAnchor.current = transformer.current?.getActiveAnchor() ?? null;
                setManipulating(true);
                collab.undo.stopCapturing();
              }}
              onTransformEnd={() => {
                setManipulating(false);
                collab.undo.stopCapturing();
              }}
              borderStroke="#245f4d"
              anchorStroke="#245f4d"
              anchorFill="#fff"
              anchorSize={8}
              anchorCornerRadius={2}
              borderStrokeWidth={1.5}
              flipEnabled={false}
              boundBoxFunc={(old, next) =>
                selectedObjects.length &&
                selectedObjects.every(
                  (o) => o.type === 'line' || o.type === 'arrow' || o.type === 'pen',
                )
                  ? Math.max(Math.abs(next.width), Math.abs(next.height)) < 10 ||
                    Math.min(Math.abs(next.width), Math.abs(next.height)) < 1
                    ? old
                    : next
                  : Math.abs(next.width) < 10 || Math.abs(next.height) < 10
                    ? old
                    : next
              }
            />
            {edgePreview && (
              <Group listening={false}>
                <Arrow
                  points={routedPoints(edgePreview.start, edgePreview.end, edgePreview.routing)}
                  bezier={edgePreview.routing === 'curved'}
                  pointerAtEnding={edgePreview.type === 'arrow'}
                  pointerLength={10}
                  pointerWidth={8}
                  stroke={handleEdge?.stroke ?? stroke}
                  fill={handleEdge?.stroke ?? stroke}
                  strokeWidth={handleEdge?.strokeWidth ?? width}
                  opacity={handleEdge?.opacity ?? opacity}
                  lineCap="round"
                />
                {[edgePreview.start, edgePreview.end].map(
                  (p, i) =>
                    p.target && (
                      <Circle
                        key={i}
                        x={p.x}
                        y={p.y}
                        radius={6 / view.scale}
                        stroke="#245f4d"
                        strokeWidth={2 / view.scale}
                      />
                    ),
                )}
              </Group>
            )}
            {editable &&
              handleEdge &&
              tool === 'select' &&
              !space &&
              !editing &&
              ([true, false] as const).map((start) => (
                <Circle
                  key={`${handleEdge.id}-${start}`}
                  name={`edge-handle ${start ? 'edge-start-handle' : 'edge-end-handle'}`}
                  x={start ? handlePoints[0] : handlePoints.at(-2)!}
                  y={start ? handlePoints[1] : handlePoints.at(-1)!}
                  radius={5 / view.scale}
                  stroke="#245f4d"
                  fill="#fff"
                  strokeWidth={1.5 / view.scale}
                  hitStrokeWidth={12 / view.scale}
                  draggable
                  onPointerDown={(e) => {
                    e.cancelBubble = true;
                  }}
                  onDragMove={(e) =>
                    setEdgePreview(movedEndpoint(handleEdge, start, e.target.position()))
                  }
                  onDragEnd={(e) => {
                    setEdgePreview(null);
                    if (suppressTouch.current || !editable) {
                      e.target.position({
                        x: start ? handlePoints[0] : handlePoints.at(-2)!,
                        y: start ? handlePoints[1] : handlePoints.at(-1)!,
                      });
                      return;
                    }
                    const next = movedEndpoint(handleEdge, start, e.target.position());
                    const p = start ? next.start : next.end;
                    e.target.position({ x: p.x, y: p.y });
                    collab.undo.stopCapturing();
                    setEdgeEndpoints(collab.doc, handleEdge.id, next.start, next.end);
                    collab.undo.stopCapturing();
                  }}
                />
              ))}
            {marquee && (
              <Rect
                x={Math.min(marquee.start.x, marquee.end.x)}
                y={Math.min(marquee.start.y, marquee.end.y)}
                width={Math.abs(marquee.end.x - marquee.start.x)}
                height={Math.abs(marquee.end.y - marquee.start.y)}
                fill="#245f4d20"
                stroke="#245f4d"
                strokeWidth={1 / view.scale}
              />
            )}
            {guides.x !== undefined && (
              <Line
                name="alignment-guide"
                listening={false}
                stroke="#b14499"
                strokeWidth={1 / view.scale}
                dash={[5 / view.scale, 3 / view.scale]}
                points={[guides.x, -view.y / view.scale, guides.x, (size.h - view.y) / view.scale]}
              />
            )}
            {guides.y !== undefined && (
              <Line
                name="alignment-guide"
                listening={false}
                stroke="#b14499"
                strokeWidth={1 / view.scale}
                dash={[5 / view.scale, 3 / view.scale]}
                points={[-view.x / view.scale, guides.y, (size.w - view.x) / view.scale, guides.y]}
              />
            )}
            {collab.peers
              .filter((p) => p.userId !== user.id)
              .map((p) => (
                <Group key={p.clientId}>
                  {[...new Set([...p.selection, ...(p.editing ? [p.editing] : [])])].map((id) => {
                    const b = bounds.get(id);
                    return b && visibleIds.has(id) ? (
                      <Group key={id} listening={false}>
                        <Rect
                          x={b.x - 5}
                          y={b.y - 5}
                          width={b.w + 10}
                          height={b.h + 10}
                          stroke={p.color}
                          dash={p.editing === id ? [] : [5, 3]}
                          strokeWidth={1.5 / view.scale}
                          listening={false}
                        />
                        {p.editing === id && (
                          <Text
                            name="peer-editing-label"
                            x={b.x}
                            y={b.y - 25 / view.scale}
                            text={`${p.name} is editing`}
                            fontSize={12 / view.scale}
                            fill={p.color}
                          />
                        )}
                      </Group>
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
            {commentStore.comments.map(
              (pin, index) =>
                intersectsViewport({ ...pin, w: 0, h: 0 }, view, size) && (
                  <Group
                    key={pin.id}
                    name="canvas-comment-pin"
                    id={`comment-${pin.id}`}
                    x={pin.x}
                    y={pin.y}
                    scaleX={1 / view.scale}
                    scaleY={1 / view.scale}
                    listening={tool === 'select'}
                    onPointerDown={(event) => {
                      event.cancelBubble = true;
                      setCommentPin(pin.id);
                    }}
                  >
                    <Circle radius={12} fill="#245f4d" stroke="#faf7ef" strokeWidth={2} />
                    <Text
                      x={-11}
                      y={-11}
                      width={22}
                      height={22}
                      text={String(index + 1)}
                      align="center"
                      verticalAlign="middle"
                      fill="#fff"
                      listening={false}
                      fontSize={11}
                    />
                  </Group>
                ),
            )}
          </Layer>
        </Stage>
        <input
          ref={importInput}
          hidden
          type="file"
          accept=".json,application/json"
          aria-label="Choose JSON backup"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file && editable) void loadBackup(file);
          }}
        />
        {commentPin && (
          <CanvasCommentPanel
            key={typeof commentPin === 'string' ? commentPin : 'draft'}
            comment={comment}
            draft={typeof commentPin !== 'string' ? commentPin : undefined}
            canDelete={editable && (board?.role === 'owner' || comment?.userId === user.id)}
            add={async (point, text) => {
              const created = await commentStore.add(point, text);
              setCommentPin(created.id);
            }}
            remove={async (id) => {
              await commentStore.remove(id);
              setCommentPin(undefined);
            }}
            close={() => setCommentPin(undefined)}
          />
        )}
        {editingObject && (
          <textarea
            ref={textEditor}
            className={`canvas-text-editor${standaloneText ? ' standalone-text-editor' : ''}`}
            aria-label="Edit object text"
            style={{
              left: view.x + (editingEdge ? editingLabel!.x : editingObject.x) * view.scale,
              top: view.y + (editingEdge ? editingLabel!.y : editingObject.y) * view.scale,
              width: Math.max(
                standaloneText ? 1 : 100,
                (editingEdge ? editingLabel!.width : editingObject.w) * view.scale,
              ),
              height: Math.max(
                standaloneText ? 1 : 50,
                (editingEdge
                  ? editingObject.fontSize * 1.4 * editingObject.text.split('\n').length
                  : editingObject.h) * view.scale,
              ),
              fontSize: editingObject.fontSize * view.scale,
              textAlign: editingObject.align,
              fontWeight: editingObject.bold ? 'bold' : 'normal',
              fontStyle: editingObject.italic ? 'italic' : 'normal',
              color: textColorFor(editingObject),
              background:
                editingObject.type === 'text'
                  ? 'transparent'
                  : editingEdge
                    ? '#faf7ef'
                    : editingObject.fill,
              padding: standaloneText
                ? `${textTopPadding}px 0 0`
                : (editingEdge ? 0 : 12) * view.scale,
              transform: `rotate(${editingEdge ? 0 : editingObject.rotation}deg)`,
            }}
            value={editingObject.text}
            onChange={(e) => editText(collab.doc, editingObject.id, e.target.value.slice(0, 20000))}
            onSelect={(e) => {
              const range = {
                id: editingObject.id,
                start: e.currentTarget.selectionStart,
                end: e.currentTarget.selectionEnd,
              };
              textRange.current = range;
              setTextSelection(range);
              const text = objectsMap(collab.doc).get(editingObject.id)?.get('text') as Y.Text;
              relativeRange.current = {
                id: editingObject.id,
                start: Y.createRelativePositionFromTypeIndex(text, range.start),
                end: Y.createRelativePositionFromTypeIndex(text, range.end, -1),
              };
            }}
            onBlur={(event) => {
              if (
                editingControls.current ||
                (event.relatedTarget instanceof Element &&
                  event.relatedTarget.closest('.properties'))
              ) {
                editingControls.current = false;
                return;
              }
              setEditing(null);
              collab.undo.stopCapturing();
            }}
            onKeyDown={(e) => {
              if (
                !e.nativeEvent.isComposing &&
                (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey))
              ) {
                e.preventDefault();
                setEditing(null);
                collab.undo.stopCapturing();
              }
            }}
          />
        )}
        <input
          ref={imageInput}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          aria-label="Upload canvas image"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file && editable && !uploadingImage) void selectImage(file);
          }}
        />
        <div className="toolbar floating-panel">
          {tools.map((t, i) => (
            <div key={t.id}>
              {i === 2 || t.id === 'arrow' ? <div className="tool-divider" /> : null}
              <button
                className={`tool-button ${tool === t.id ? 'active' : ''}`}
                title={`${t.label} (${t.key})`}
                aria-label={t.label}
                aria-pressed={tool === t.id}
                disabled={
                  (privateRound && !privateTools.includes(t.id)) ||
                  (!editable && !['select', 'hand'].includes(t.id)) ||
                  (t.id === 'image' &&
                    (uploadingImage ||
                      (!!playful.game &&
                        ['lobby', 'running', 'paused'].includes(playful.game.phase))))
                }
                onClick={() => {
                  activateTool(t.id);
                  setBrushPickerOpen(t.id === 'pen' && !brushPickerOpen);
                }}
              >
                {'icon' in t ? (
                  <t.icon size={20} aria-hidden="true" />
                ) : (
                  <ShapeIcon type={t.shape} />
                )}
                <span className="tool-tooltip">
                  {t.label}
                  <kbd>{t.key}</kbd>
                </span>
                {t.id === 'pen' && (
                  <ChevronDown size={9} className="pen-picker-caret" aria-hidden="true" />
                )}
              </button>
            </div>
          ))}
          <div className="tool-divider" />
          <button
            className={`tool-button ${library ? 'active' : ''}`}
            title="Flowchart shapes"
            aria-label="Flowchart shapes"
            disabled={!editable}
            aria-expanded={library}
            onClick={() => {
              setExtraOpen(false);
              setLibrary(!library);
            }}
          >
            <Shapes size={20} aria-hidden="true" />
          </button>
          <button
            className={`tool-button ${extraOpen ? 'active' : ''}`}
            aria-label="More canvas tools"
            disabled={!editable}
            aria-expanded={extraOpen}
            title="More canvas tools"
            onClick={() => {
              setLibrary(false);
              setExtraOpen(!extraOpen);
            }}
          >
            <Ellipsis size={20} />
          </button>
        </div>
        {brushPickerOpen && (
          <CanvasToolMenu
            anchor="Pen"
            className="brush-menu floating-panel"
            aria-label="Choose a brush"
          >
            <BrushPicker value={brush} color={stroke} onChange={setBrush} />
          </CanvasToolMenu>
        )}
        {extraOpen && (
          <CanvasToolMenu
            anchor="More canvas tools"
            className="shape-library floating-panel"
            aria-label="More canvas tools menu"
          >
            <div className="panel-heading">MORE TOOLS</div>
            {extraTools.map(
              (item) =>
                'icon' in item && (
                  <button key={item.id} disabled={!editable} onClick={() => activateTool(item.id)}>
                    <item.icon size={18} />
                    {item.label}
                  </button>
                ),
            )}
          </CanvasToolMenu>
        )}
        {library && (
          <CanvasToolMenu
            anchor="Flowchart shapes"
            className="shape-library floating-panel"
            aria-label="Flowchart shapes menu"
          >
            <div className="panel-heading">
              BUILD A FLOW
              <button
                className="icon-button"
                aria-label="Close flowchart shapes"
                onClick={() => setLibrary(false)}
              >
                <X size={14} />
              </button>
            </div>
            {shapeTools.map((t) => (
              <button
                key={t.id}
                disabled={!editable}
                className={tool === t.id ? 'active' : ''}
                aria-pressed={tool === t.id}
                onClick={() => {
                  activateTool(t.id);
                  setLibrary(false);
                }}
              >
                <ShapeIcon type={t.id} size={18} />
                {t.label}
              </button>
            ))}
          </CanvasToolMenu>
        )}
        <button
          className="mobile-style-toggle floating-panel"
          aria-label="Canvas style"
          aria-expanded={propertiesOpen}
          onClick={() => setPropertiesOpen(!propertiesOpen)}
        >
          <Palette size={17} /> Style
        </button>
        <CanvasToolkit
          className={`properties floating-panel ${propertiesOpen ? 'properties-open' : ''}`}
          onPointerDown={() => {
            if (editing) editingControls.current = true;
          }}
          onPointerUp={() => {
            editingControls.current = false;
          }}
          aria-label="Canvas properties"
        >
          {!!conflicts.length && (
            <section className="field-conflicts" aria-label="Conflicting edits">
              <strong>Conflicting edits</strong>
              {conflicts.map(({ field, values }) => (
                <div key={field}>
                  <span>
                    {fieldLabels[field] ?? field} · showing{' '}
                    {String(current?.[field as keyof CanvasObject])}
                  </span>
                  {values.map((value) => (
                    <button
                      key={String(value)}
                      disabled={!editable}
                      onClick={() => {
                        collab.undo.stopCapturing();
                        patchObject(collab.doc, current!.id, { [field]: value });
                        collab.undo.stopCapturing();
                      }}
                    >
                      Use {String(value)}
                    </button>
                  ))}
                </div>
              ))}
            </section>
          )}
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
          <div className="toolkit-group">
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
                    <Check size={13} color={color === '#171715' ? '#fff' : '#171715'} />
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
          </div>
          <div className="toolkit-group">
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
            <label className="property-label" htmlFor="stroke-width">
              Thickness<span>{tool === 'eraser' ? width : (current?.strokeWidth ?? width)} px</span>
            </label>
            <div
              className="opacity-control"
              style={
                {
                  '--opacity-fill':
                    (tool === 'eraser' ? width : (current?.strokeWidth ?? width)) + '%',
                } as React.CSSProperties
              }
            >
              <span className="opacity-track" aria-hidden="true">
                <span />
              </span>
              <input
                id="stroke-width"
                className="opacity-slider"
                type="range"
                aria-label="Thickness"
                min={tool === 'eraser' ? 1 : 0}
                max="100"
                step="1"
                value={tool === 'eraser' ? width : (current?.strokeWidth ?? width)}
                disabled={!editable}
                onPointerDown={() => collab.undo.stopCapturing()}
                onPointerUp={() => collab.undo.stopCapturing()}
                onChange={(e) => {
                  setWidth(Number(e.target.value));
                  if (tool !== 'eraser') patchSelected({ strokeWidth: Number(e.target.value) });
                }}
              />
            </div>
            <label className="property-label">
              Opacity<span>{Math.round((current?.opacity ?? opacity) * 100)}%</span>
            </label>
            <div
              className="opacity-control"
              style={
                {
                  '--opacity-fill': `${(((current?.opacity ?? opacity) - 0.1) / 0.9) * 100}%`,
                } as React.CSSProperties
              }
            >
              <span className="opacity-track" aria-hidden="true">
                <span />
              </span>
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
            </div>
          </div>
          {current && current.type !== 'pen' && current.type !== 'image' && (
            <div className="toolkit-group">
              <div className="property-divider" />
              {current.type !== 'text' && (
                <div className="property-row">
                  <label htmlFor="label-color">Text color</label>
                  <label className="stroke-picker">
                    <input
                      id="label-color"
                      type="color"
                      aria-label="Text color"
                      value={inlineStyle.color ?? textColorFor(current)}
                      disabled={!editable}
                      onChange={(e) => {
                        collab.undo.stopCapturing();
                        patchSelected({ textColor: e.target.value });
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
                  value={inlineStyle.fontSize ?? current.fontSize}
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
                    active: inlineStyle.bold ?? current.bold,
                    fn: () => patchSelected({ bold: !(inlineStyle.bold ?? current.bold) }),
                    label: 'Bold',
                  },
                  {
                    icon: Italic,
                    active: inlineStyle.italic ?? current.italic,
                    fn: () => patchSelected({ italic: !(inlineStyle.italic ?? current.italic) }),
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
                    onMouseDown={(e) => {
                      if (editing) e.preventDefault();
                    }}
                    onClick={b.fn}
                    aria-label={b.label}
                  >
                    <b.icon size={16} />
                  </button>
                ))}
              </div>
              {editing === current.id && current.textRuns && (
                <div className="rich-text-preview" aria-label="Formatted text preview">
                  {current.textRuns.map((run, index) => (
                    <span
                      key={index}
                      style={{
                        fontWeight: (run.bold ?? current.bold) ? 'bold' : 'normal',
                        fontStyle: (run.italic ?? current.italic) ? 'italic' : 'normal',
                        fontSize: Math.min(32, run.fontSize ?? current.fontSize),
                        color: run.color ?? textColorFor(current),
                      }}
                    >
                      {run.text}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
          {((current && isEdge(current.type)) || tool === 'arrow' || tool === 'line') && (
            <div className="property-row toolkit-group">
              <label htmlFor="edge-routing">Routing</label>
              <select
                id="edge-routing"
                disabled={!editable}
                value={
                  current && isEdge(current.type) ? (current.routing ?? 'straight') : edgeRouting
                }
                onChange={(e) => {
                  const routing = e.target.value as CanvasObject['routing'];
                  if (!current || !isEdge(current.type)) setEdgeRouting(routing);
                  else {
                    collab.undo.stopCapturing();
                    collab.doc.transact(() => {
                      for (const o of selectedObjects)
                        if (isEdge(o.type)) patchObject(collab.doc, o.id, { routing });
                    }, LOCAL_ORIGIN);
                    collab.undo.stopCapturing();
                  }
                }}
              >
                <option value="straight">Straight</option>
                <option value="elbow">Elbow</option>
                <option value="curved">Curved</option>
              </select>
            </div>
          )}
          {current &&
            isEdge(current.type) &&
            (current.type === 'connector' || attached(current)) && (
              <div className="toolkit-group">
                {(['fromAnchor', 'toAnchor'] as const).map((key) => (
                  <div className="property-row" key={key}>
                    <label htmlFor={`edge-${key}`}>
                      {key === 'fromAnchor' ? 'From' : 'To'} anchor
                    </label>
                    <select
                      id={`edge-${key}`}
                      disabled={
                        !editable ||
                        (current.type !== 'connector' &&
                          !(key === 'fromAnchor' ? current.fromId : current.toId))
                      }
                      value={current[key] ?? (key === 'fromAnchor' ? 'right' : 'left')}
                      onChange={(e) => patchSelected({ [key]: e.target.value })}
                    >
                      {['top', 'right', 'bottom', 'left'].map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            )}
          <div className="toolkit-group">
            <div className="property-divider" />
            <button
              className={`grid-toggle ${showGrid ? 'enabled' : ''}`}
              aria-pressed={showGrid}
              onClick={() => setShowGrid(!showGrid)}
            >
              <span>Show grid</span>
              <i />
            </button>
            <button
              className={`grid-toggle ${snapToGrid ? 'enabled' : ''}`}
              aria-pressed={snapToGrid}
              onClick={() => setSnapToGrid(!snapToGrid)}
            >
              <span>Snap to grid</span>
              <i />
            </button>
            <button
              className={`grid-toggle ${smartSnap ? 'enabled' : ''}`}
              aria-pressed={smartSnap}
              onClick={() => setSmartSnap(!smartSnap)}
            >
              <span>Smart alignment guides</span>
              <i />
            </button>
          </div>
          {(selected.length > 0 || (privateRound && !!privateSelection)) && (
            <div className="toolkit-group">
              <div className="property-divider" />
              <div className="object-actions">
                {selectedObjects.length > 1 && (
                  <select
                    aria-label="Arrange selected objects"
                    value=""
                    disabled={!editable}
                    onChange={(e) => arrange(e.target.value as ArrangeAction)}
                  >
                    <option value="" disabled>
                      Arrange selection
                    </option>
                    {(
                      [
                        'left',
                        'center',
                        'right',
                        'top',
                        'middle',
                        'bottom',
                        'horizontal',
                        'vertical',
                      ] as const
                    ).map((action) => (
                      <option key={action} value={action}>
                        {action === 'horizontal'
                          ? 'Distribute horizontally'
                          : action === 'vertical'
                            ? 'Distribute vertically'
                            : `Align ${action}`}
                      </option>
                    ))}
                  </select>
                )}
                {selectedObjects.length > 1 && (
                  <button
                    title="Group selected"
                    aria-label="Group selected"
                    disabled={!editable}
                    onClick={() => changeGroup(false)}
                  >
                    <GroupIcon size={17} />
                  </button>
                )}
                {selectedObjects.some((o) => o.groupId) && (
                  <button
                    title="Ungroup selected"
                    aria-label="Ungroup selected"
                    disabled={!editable}
                    onClick={() => changeGroup(true)}
                  >
                    <Ungroup size={17} />
                  </button>
                )}
                <button
                  title="Bring forward one layer"
                  aria-label="Bring forward"
                  disabled={!editable}
                  onClick={() =>
                    privateRound ? privateDrawing.current?.layer(true) : reorder(true)
                  }
                >
                  <ArrowUp size={17} />
                </button>
                <button
                  title="Send backward one layer"
                  aria-label="Send backward"
                  disabled={!editable}
                  onClick={() =>
                    privateRound ? privateDrawing.current?.layer(false) : reorder(false)
                  }
                >
                  <ArrowDown size={17} />
                </button>
                <button
                  title="Duplicate"
                  aria-label="Duplicate"
                  disabled={!editable}
                  onClick={() => {
                    if (privateRound) privateDrawing.current?.duplicate();
                    else void paste(copy());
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
              {!user.guestBoardId && (
                <div className="selection-play-actions">
                  <button
                    title="Make sticker"
                    aria-label="Make sticker"
                    disabled={!editable || privateRound}
                    onClick={() => openPanel('stickers')}
                  >
                    <Sticker size={17} />
                    <Plus size={11} />
                  </button>
                </div>
              )}
            </div>
          )}
          {selectedObjects.filter((item) => !isEdge(item.type) && item.type !== 'pen').length >
            1 && (
            <button
              className="button secondary p2-layout"
              disabled={!editable}
              onClick={layoutSelection}
            >
              <Network size={15} /> Auto-layout selected
            </button>
          )}
        </CanvasToolkit>
        {!!conflictObjects.length && (
          <button
            type="button"
            className="conflict-notice floating-panel"
            onClick={() => {
              const index = conflictObjects.findIndex(({ object }) => object.id === current?.id);
              const { object } = conflictObjects[(index + 1) % conflictObjects.length];
              const b = bounds.get(object.id)!;
              setView((v) => ({
                ...v,
                x: size.w / 2 - (b.x + b.w / 2) * v.scale,
                y: size.h / 2 - (b.y + b.h / 2) * v.scale,
              }));
              setSelected([object.id]);
              setTool('select');
              setPropertiesOpen(true);
            }}
          >
            Review conflicts ({conflictObjects.length})
          </button>
        )}
        {!all.length && !playful.game && (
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
            disabled={
              !editable ||
              (privateRound ? !privateHistory.undo : collab.undo.undoStack.length === 0)
            }
            onClick={() => (privateRound ? privateDrawing.current?.undo() : collab.undo.undo())}
            aria-label="Undo"
            title="Undo (Ctrl Z)"
          >
            <Undo2 size={18} />
          </button>
          <button
            className="icon-button"
            disabled={
              !editable ||
              (privateRound ? !privateHistory.redo : collab.undo.redoStack.length === 0)
            }
            onClick={() => (privateRound ? privateDrawing.current?.redo() : collab.undo.redo())}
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
        {(uploadingImage || pendingImage) && (
          <div className="canvas-image-hint floating-panel" role="status">
            {uploadingImage ? 'Uploading image…' : 'Click or tap the canvas to place the image'}
          </div>
        )}
        {(tool === 'arrow' || tool === 'line') && (
          <div className="canvas-edge-hint">Drag between shapes to connect them</div>
        )}
        {offlineActions.actions.length > 0 && (
          <div className="canvas-image-hint floating-panel" role="status">
            {offlineActions.actions.length} upload/comment{' '}
            {offlineActions.actions.length === 1 ? 'change' : 'changes'} saved on this device.
            {offlineActions.actions.some((a) => a.error) && (
              <>
                <span>{offlineActions.actions.find((a) => a.error)?.error}</span>
                <button className="button secondary" onClick={() => void offlineActions.retry()}>
                  Retry pending changes
                </button>
              </>
            )}
          </div>
        )}
        <div className="zoom-controls floating-panel">
          <button
            aria-label="Show minimap"
            title="Show minimap"
            aria-pressed={minimap}
            onClick={() => setMinimap(!minimap)}
          >
            <MapIcon size={16} />
          </button>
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
        {minimap && (
          <CanvasMinimap
            objects={minimapObjects}
            images={images}
            view={view}
            size={size}
            recenter={recenter}
          />
        )}
        {!!followable.length && (
          <select
            className="viewport-follow floating-panel"
            aria-label="Follow teammate"
            value={following}
            onChange={(event) => setFollowing(event.target.value)}
          >
            <option value="">{following ? 'Stop following' : 'Follow teammate'}</option>
            {followable.map((peer) => (
              <option key={peer.clientId} value={peer.clientId}>
                {peer.name}
              </option>
            ))}
          </select>
        )}
        {(error || (collab.error && collab.status === 'denied')) && (
          <div className="toast" role="alert">
            {error || collab.error}
            {collab.roundBlocked && (
              <button onClick={() => void collab.recoverRound().catch((e) => setError(e.message))}>
                Keep local recovery and rejoin
              </button>
            )}
            <button onClick={() => setError('')} aria-label="Dismiss error">
              <X size={16} />
            </button>
          </div>
        )}
      </div>
      {board && panel === 'play' && (
        <PlayPanel
          board={board}
          user={user}
          game={playful.game}
          onGame={(g) => {
            playful.setGame(g);
            void playful.refresh();
          }}
          onChoose={openPanel}
          onNavigate={navigate}
          onClose={closePanel}
          requestedResultRound={Number(queryParams.get('resultRound')) || undefined}
          beforeEnd={async () => {
            if (!privateRound) finishGesture.current();
            if (privateRound) await privateDrawing.current?.flush();
            else if (collab.pending || collab.status !== 'synced')
              await new Promise<void>((resolve, reject) => {
                const timer = setTimeout(() => {
                  unsubscribe();
                  reject(
                    new Error(
                      'Wait for the latest drawing to finish saving before ending the round.',
                    ),
                  );
                }, 10000);
                const unsubscribe = collab.subscribe(() => {
                  if (!collab.pending && collab.status === 'synced') {
                    clearTimeout(timer);
                    unsubscribe();
                    resolve();
                  }
                });
              });
          }}
          requestedSession={queryParams.get('session') ?? undefined}
          initialFeature={queryParams.get('feature') ?? undefined}
        />
      )}
      {board && panel === 'stickers' && !user.guestBoardId && (
        <StickerPanel
          board={board}
          user={user}
          onNavigate={navigate}
          selected={selected}
          center={{ x: (size.w / 2 - view.x) / view.scale, y: (size.h / 2 - view.y) / view.scale }}
          onClose={closePanel}
          insert={(objects) => {
            if (!editable) {
              setError('Only the current player can edit this canvas during a turn.');
              return;
            }
            collab.undo.stopCapturing();
            collab.doc.transact(
              () => objects.forEach((o) => addObject(collab.doc, o)),
              LOCAL_ORIGIN,
            );
            collab.undo.stopCapturing();
            setSelected(objects.map((o) => o.id));
            void playful.refresh();
          }}
        />
      )}
      {board && panel === 'reactions' && (
        <ReactionPicker
          anchor={reactionControl.current}
          onClose={closePanel}
          allowed={board.role !== 'viewer' || playful.data.allowViewerReactions}
          onChoose={(r) => {
            setTool('select');
            setReaction(r);
          }}
        />
      )}
      {share && board && (
        <ShareDialog
          board={board}
          user={user}
          game={playful.game}
          onExport={() => void exportBoard('png-all')}
          onClose={() => {
            setShare(false);
            if (panel === 'share') closePanel();
          }}
        />
      )}{' '}
      {historyOpen && (
        <HistoryDialog
          boardId={boardId}
          userId={user.id}
          onClose={() => setHistoryOpen(false)}
          canRestore={editable && collab.status === 'synced' && collab.pending === 0}
          onRestore={(objects) => {
            if (
              !editable ||
              collab.access?.writable === false ||
              collab.status !== 'synced' ||
              collab.pending !== 0
            )
              return;
            collab.undo.stopCapturing();
            restoreCanvasObjects(collab.doc, objects);
            collab.undo.stopCapturing();
            setEditing(null);
            setSelected([]);
            setHistoryOpen(false);
          }}
        />
      )}
      {help && (
        <Modal title="A few useful shortcuts" onClose={() => setHelp(false)}>
          <div className="shortcuts">
            {[
              ...[...tools, ...extraTools].map((t) => [t.label, t.key]),
              ['Pan canvas', 'Space + drag'],
              ['Undo', 'Ctrl / ⌘ + Z'],
              ['Redo', 'Ctrl / ⌘ + Shift + Z'],
              ['Copy / paste', 'Ctrl / ⌘ + C / V'],
              ['Duplicate', 'Ctrl / ⌘ + D'],
              ['Group selected objects', 'Ctrl / ⌘ + G'],
              ['Ungroup selected objects', 'Ctrl / ⌘ + Shift + G'],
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
function MarkOverlay({ mark, scale }: { mark: NonNullable<Presence['mark']>; scale: number }) {
  if (mark.kind === 'laser' || mark.points.length === 2) {
    return (
      <Circle
        name="ephemeral-mark"
        x={mark.points[0]}
        y={mark.points[1]}
        radius={(mark.kind === 'laser' ? 6 : 9) / scale}
        listening={false}
        fill={mark.kind === 'laser' ? '#f23d53' : '#ffc944'}
        opacity={mark.kind === 'laser' ? 1 : 0.42}
      />
    );
  }
  return (
    <Line
      name="ephemeral-mark"
      points={mark.points}
      stroke="#ffc944"
      strokeWidth={18 / scale}
      opacity={0.42}
      lineCap="round"
      lineJoin="round"
      listening={false}
    />
  );
}
const MemoCanvasNode = memo(CanvasNodeView);
const noDependencies: CanvasObject[] = [];
function CanvasNode({
  lookup,
  ...props
}: Parameters<typeof CanvasNodeView>[0] & { lookup: ReadonlyMap<string, CanvasObject> }) {
  const latest = useRef(props);
  latest.current = props;
  const callbacks = useMemo(
    () => ({
      onSelect: (event: Konva.KonvaEventObject<PointerEvent>) => latest.current.onSelect(event),
      onEdit: () => latest.current.onEdit(),
      onDragStart: () => latest.current.onDragStart(),
      onDrag: (node: Konva.Node, ended?: boolean) => latest.current.onDrag(node, ended),
      onTransformMove: (node: Konva.Node) => latest.current.onTransformMove?.(node),
      onTransform: (node: Konva.Node) => latest.current.onTransform(node),
    }),
    [],
  );
  const from = props.object.fromId ? lookup.get(props.object.fromId) : undefined;
  const to = props.object.toId ? lookup.get(props.object.toId) : undefined;
  // Only the edge's endpoints can change its route. Unrelated edits must not
  // invalidate every edge and label on the board.
  const dependencies = useMemo(() => [from, to].filter((o): o is CanvasObject => !!o), [from, to]);
  return (
    <MemoCanvasNode
      {...props}
      all={isEdge(props.object.type) ? dependencies : noDependencies}
      {...callbacks}
    />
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
  const panel = useRef<HTMLElement>(null);
  useModal(panel, onClose);
  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={panel}
        tabIndex={-1}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <header>
          <h2>{title}</h2>
          <button className="icon-button" onClick={onClose} aria-label="Close dialog">
            <X size={19} />
          </button>
        </header>
        <div className="modal-scroll">{children}</div>
      </section>
    </div>,
    document.body,
  );
}
function HistoryDialog({
  boardId,
  userId,
  canRestore,
  onRestore,
  onClose,
}: {
  boardId: string;
  userId: string;
  canRestore: boolean;
  onRestore: (objects: CanvasObject[]) => void;
  onClose: () => void;
}) {
  const dialogs = useDialogs();
  type Version = { _id: string; createdAt: string; label?: string };
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [version, setVersion] = useState('');
  const [preview, setPreview] = useState<{
    id: string;
    objects: CanvasObject[];
    url: string;
  } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api<{ versions: Version[] }>(`/boards/${boardId}/versions`)
      .then(({ versions }) => {
        if (!active) return;
        setVersions(versions);
        setVersion(versions[0]?._id ?? '');
      })
      .catch((error) => {
        if (active) setError(error.message);
      });
    return () => {
      active = false;
    };
  }, [boardId]);
  useEffect(() => {
    if (!version) return;
    let active = true;
    let url: string | undefined;
    setError('');
    api<{ objects: CanvasObject[] }>(`/boards/${boardId}/versions/${version}`)
      .then(async ({ objects }) => {
        const images = await boardImageUrls(boardId, userId, objects);
        if (!active) return;
        url = URL.createObjectURL(
          new Blob([exportSvg(objects, measureLabel, images)], { type: 'image/svg+xml' }),
        );
        setPreview({ id: version, objects, url });
      })
      .catch((error) => {
        if (active) setError(error.message);
      });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [boardId, userId, version]);
  const current = preview?.id === version ? preview : null;
  return (
    <Modal title="Version history" onClose={onClose}>
      <div className="version-history">
        <ErrorNotice>{error}</ErrorNotice>
        {!versions && !error && <p role="status">Loading checkpoints…</p>}
        {versions?.length === 0 && <p>No automatic checkpoints yet.</p>}
        {!!versions?.length && (
          <>
            <label>
              Checkpoint
              <select value={version} onChange={(event) => setVersion(event.target.value)}>
                {versions.map((v) => (
                  <option key={v._id} value={v._id}>
                    {new Date(v.createdAt).toLocaleString()} · {v.label ?? 'Checkpoint'}
                  </option>
                ))}
              </select>
            </label>
            {current ? (
              <img src={current.url} alt="Preview of the selected canvas checkpoint" />
            ) : (
              !error && <p role="status">Loading preview…</p>
            )}
            <p>
              Restoring replaces the current canvas with this checkpoint for everyone. Editors can
              restore while all local changes are synced.
            </p>
            <button
              className="button primary"
              disabled={!current || !canRestore}
              onClick={async (event) => {
                if (
                  current &&
                  (await dialogs.confirm({
                    title: 'Restore checkpoint?',
                    description:
                      'This replaces the current canvas for everyone. You can undo the restore after it finishes.',
                    confirmLabel: 'Restore checkpoint',
                    danger: true,
                    returnFocus: event.currentTarget,
                  }))
                )
                  onRestore(current.objects);
              }}
            >
              Restore checkpoint
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}
function ShareDialog({
  board,
  user,
  game,
  onExport,
  onClose,
}: {
  board: Board;
  user: User;
  game?: import('@syncteam/shared').GameSession;
  onExport: () => void;
  onClose: () => void;
}) {
  const [changingRole, setChangingRole] = useState(false);
  const [members, setMembers] = useState<any[]>([]),
    [pendingInvitations, setPendingInvitations] = useState<
      { id: string; recipientEmail: string; role: string }[]
    >([]),
    [message, setMessage] = useState(''),
    [role, setRole] = useState('editor'),
    [link, setLink] = useState(''),
    [copied, setCopied] = useState(false),
    [error, setError] = useState('');
  const [guestLink, setGuestLink] = useState('');
  const [gameLink, setGameLink] = useState('');
  const [permissions, setPermissions] = useState({
    allowRemix: false,
    allowViewerReactions: false,
  });
  const [permissionsLoaded, setPermissionsLoaded] = useState(false),
    [permissionsBusy, setPermissionsBusy] = useState(false);
  useEffect(() => {
    api(`/boards/${board.id}/playful`)
      .then((data) =>
        setPermissions({
          allowRemix: data.allowRemix,
          allowViewerReactions: data.allowViewerReactions,
        }),
      )
      .then(() => setPermissionsLoaded(true))
      .catch((e) => setError(e.message));
  }, [board.id]);
  async function changeCreationPermission(
    key: 'allowRemix' | 'allowViewerReactions',
    value: boolean,
  ) {
    const previous = permissions[key];
    setPermissions((p) => ({ ...p, [key]: value }));
    setPermissionsBusy(true);
    try {
      await api(`/boards/${board.id}`, { method: 'PATCH', body: JSON.stringify({ [key]: value }) });
    } catch (e) {
      setPermissions((p) => ({ ...p, [key]: previous }));
      setError((e as Error).message);
    } finally {
      setPermissionsBusy(false);
    }
  }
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
  async function createGuestLink() {
    try {
      const url =
        guestLink ||
        (await api<{ url: string }>(`/boards/${board.id}/guest-links`, { method: 'POST' })).url;
      setGuestLink(url);
      await navigator.clipboard.writeText(url).catch(() => {});
    } catch (error) {
      setError((error as Error).message);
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
            They’ll see the invitation when they sign in with this email. If email delivery is
            configured, they’ll also get an email. Access starts when they accept.
          </p>
        </>
      )}
      {message && (
        <p className="invite-success" role="status">
          <Check size={14} />
          {message}
        </p>
      )}
      <ErrorNotice>{error}</ErrorNotice>
      <section className="game-setup" aria-label="Share a creation">
        <h3>Share a creation</h3>
        <button className="button secondary" onClick={onExport}>
          Export canvas image
        </button>
        {game && board.role === 'owner' && (
          <>
            <h3>Invite to the current game</h3>
            <p>
              {game.prompt} · {game.phase}
            </p>
            <button
              onClick={async () => {
                try {
                  const result = await api(`/boards/${board.id}/game-invitations`, {
                    method: 'POST',
                    body: JSON.stringify({ sessionId: game.id, role: 'editor' }),
                  });
                  setGameLink(result.url);
                  await navigator.clipboard.writeText(result.url);
                  setMessage(
                    'Game invitation copied. New members receive editing access after acceptance.',
                  );
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              Copy game invitation
            </button>
            {gameLink && <input aria-label="Game invitation link" value={gameLink} readOnly />}
          </>
        )}
      </section>
      {board.role === 'owner' && (
        <section className="game-setup" aria-label="Creation sharing">
          <h3>Creation sharing</h3>
          <label className="check-label">
            <input
              type="checkbox"
              checked={permissions.allowRemix}
              disabled={!permissionsLoaded || permissionsBusy}
              onChange={(e) => void changeCreationPermission('allowRemix', e.target.checked)}
            />{' '}
            Allow members to save sticker copies with creator credit.
          </label>
          <label className="check-label">
            <input
              type="checkbox"
              checked={permissions.allowViewerReactions}
              disabled={!permissionsLoaded || permissionsBusy}
              onChange={(e) =>
                void changeCreationPermission('allowViewerReactions', e.target.checked)
              }
            />{' '}
            Allow viewers to leave reactions.
          </label>
        </section>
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
            {board.role === 'owner' && m.role !== 'owner' ? (
              <select
                aria-label={`Role for ${m.displayName}`}
                className="member-role"
                value={m.role}
                disabled={changingRole}
                onChange={async (e) => {
                  const role = e.target.value;
                  setChangingRole(true);
                  setError('');
                  setMessage('');
                  try {
                    await api(`/boards/${board.id}/members/${m.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ role }),
                    });
                    setMembers((list) =>
                      list.map((person) => (person.id === m.id ? { ...person, role } : person)),
                    );
                    setMessage(
                      `${m.displayName} can now ${role === 'editor' ? 'edit' : 'view'} this canvas.`,
                    );
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    setChangingRole(false);
                  }
                }}
              >
                <option value="editor">Can edit</option>
                <option value="viewer">Can view</option>
              </select>
            ) : (
              <span className="member-role">{m.role}</span>
            )}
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
      {board.role === 'owner' && (
        <div className="share-link">
          <span>Guest viewer link · display name only</span>
          <button className="button secondary" onClick={() => void createGuestLink()}>
            Copy guest link
          </button>
        </div>
      )}
      {guestLink && (
        <input
          className="share-link-input"
          readOnly
          value={guestLink}
          aria-label="Shareable guest link"
          onFocus={(event) => event.target.select()}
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
          : template === 'sprint'
            ? 'A little plan. A lot of momentum.'
            : 'A few wild ideas. One great direction.',
      fontSize: 28,
      bold: true,
      align: 'left',
    });
    if (template === 'brainstorm') {
      [
        ['What are we\ntrying to solve?', '#ffdc58', 0, 50],
        ['What if we\ntried something new?', '#f5a1d0', 260, 80],
        ['Small steps.\nBig possibilities.', '#7edcb5', 520, 40],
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
    } else if (template === 'sprint') {
      const columns = [
        ['To do', '#f5a1d0', 'Define the goal', 'Pick a first step'],
        ['Doing', '#ffdc58', 'Build a small version', 'Ask for feedback'],
        ['Done', '#7edcb5', 'Share the result', 'Celebrate the win'],
      ];
      columns.forEach(([title, fill, first, second], index) => {
        const x = index * 270,
          groupId = crypto.randomUUID();
        addObject(collab.doc, {
          id: crypto.randomUUID(),
          type: 'rounded',
          x,
          y: 50,
          w: 240,
          h: 410,
          fill: '#faf7ef',
          stroke: '#171715',
          strokeWidth: 2,
          groupId,
        });
        addObject(collab.doc, {
          id: crypto.randomUUID(),
          type: 'text',
          x: x + 20,
          y: 70,
          w: 200,
          h: 40,
          text: title,
          fontSize: 22,
          bold: true,
          groupId,
        });
        [first, second].forEach((text, row) =>
          addObject(collab.doc, {
            id: crypto.randomUUID(),
            type: 'sticky',
            x: x + 20,
            y: 140 + row * 130,
            w: 200,
            h: 95,
            text,
            fill,
            fontSize: 18,
            strokeWidth: 0,
          }),
        );
      });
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
        fill: '#7edcb5',
        stroke: '#171715',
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
        fill: '#def2e9',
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
        fill: '#ffdc58',
        stroke: '#171715',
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
        fill: '#f5a1d0',
        stroke: '#171715',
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
          stroke: '#171715',
        });
      addObject(collab.doc, {
        id: crypto.randomUUID(),
        type: 'sticky',
        x: 300,
        y: 300,
        w: 230,
        h: 170,
        text: 'There’s no wrong place\nto start.\n\nWhat’s our first move?',
        fill: '#ffdc58',
        strokeWidth: 0,
        fontSize: 18,
        align: 'left',
        rotation: -4,
      });
    }
  }, LOCAL_ORIGIN);
  collab.undo.clear();
}
