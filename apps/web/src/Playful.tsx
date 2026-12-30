import { SmallPopover } from './SmallPopover';
import { ReactionArt } from './ReactionArt';
import { ResultsGallery, RoundResultView, type ResultSelection } from './GameResults';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowUpRight,
  Gamepad2,
  X,
  ChevronDown,
  Plus,
  Pencil,
  Share2,
  Trash2,
  Play,
  RotateCcw,
  UserPlus,
  Pause,
  Square,
  SkipForward,
  Eye,
  Shuffle,
  Check,
} from 'lucide-react';
import {
  GAME_FEATURES,
  GAME_MODES,
  randomGamePrompt,
  REACTION_KINDS,
  REACTION_SYMBOLS,
  objectBounds,
  boardBounds,
  type CanvasObject,
  type CreationCredit,
  type GameFeature,
  type GameMode,
  type GameSession,
  type ReactionKind,
} from '@syncteam/shared';
import { api, apiBlob, readCache, ApiError, type Board, type User } from './api';
import { imageDataUrl } from './canvas-images';
import { downloadRoundRecovery } from './round-recovery';
import { useModal } from './use-modal';
import { GameArtwork } from './GameArtwork';
import { exportSvg } from './svg';
import { measureLabel } from './text-layout';
import type { Collaboration } from './collaboration';
import './playful.css';

type Reaction = {
  id: string;
  objectId: string;
  emoji: ReactionKind;
  userId: string;
  name: string;
  x: number;
  y: number;
};
export type PlayfulData = {
  reactions: Reaction[];
  credits: CreationCredit[];
  allowRemix: boolean;
  allowViewerReactions: boolean;
  sessionId?: string;
};
export function usePlayful(boardId: string, collab: Collaboration, enabled: boolean) {
  const [data, setData] = useState<PlayfulData>({
      reactions: [],
      credits: [],
      allowRemix: false,
      allowViewerReactions: false,
    }),
    [gameState, setGameState] = useState<{ game: GameSession; received: number }>(),
    [clock, setClock] = useState(Date.now),
    [error, setError] = useState('');
  const game = gameState?.game;
  const wantedGame = useRef<string>();
  const metadataRequest = useRef<{ board: string; again: boolean; promise: Promise<void> }>();
  const gameRequest = useRef<{ id: string; again: boolean; promise: Promise<void> }>();
  const gameLive = collab.status === 'synced' || collab.status === 'syncing';
  useEffect(() => {
    if (data.sessionId) wantedGame.current = data.sessionId;
  }, [data.sessionId]);
  const acceptGame = useCallback((session: GameSession) => {
    wantedGame.current = session.id;
    setGameState((previous) =>
      previous?.game.id === session.id &&
      (previous.game.revision > session.revision ||
        (previous.game.revision === session.revision &&
          previous.game.serverNow > session.serverNow))
        ? previous
        : { game: session, received: Date.now() },
    );
  }, []);
  const refresh = useCallback(async () => {
    if (metadataRequest.current?.board === boardId) {
      metadataRequest.current.again = true;
      return metadataRequest.current.promise;
    }
    const request = { board: boardId, again: false, promise: Promise.resolve() };
    metadataRequest.current = request;
    request.promise = (async () => {
      try {
        do {
          request.again = false;
          try {
            const result = await api<PlayfulData>(`/boards/${boardId}/playful`);
            if (metadataRequest.current !== request) return;
            setData(result);
            setError('');
          } catch (e) {
            if (metadataRequest.current === request) setError((e as Error).message);
          }
        } while (request.again && metadataRequest.current === request);
      } finally {
        if (metadataRequest.current === request) metadataRequest.current = undefined;
      }
    })();
    return request.promise;
  }, [boardId]);
  useEffect(() => {
    if (enabled) void refresh();
  }, [enabled, collab.playfulVersion, refresh]);
  const refreshGame = useCallback(async () => {
    if (!data.sessionId) return;
    if (gameRequest.current?.id === data.sessionId) {
      gameRequest.current.again = true;
      return gameRequest.current.promise;
    }
    const request = { id: data.sessionId, again: false, promise: Promise.resolve() };
    request.promise = (async () => {
      try {
        do {
          request.again = false;
          const { session } = await api<{ session: GameSession }>(`/game-sessions/${request.id}`);
          if (!wantedGame.current || wantedGame.current === session.id) acceptGame(session);
          // A turn/end notification arriving during this read must trigger a
          // fresh read, rather than disappear behind the in-flight response.
        } while (request.again && wantedGame.current === request.id);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        if (gameRequest.current === request) gameRequest.current = undefined;
      }
    })();
    gameRequest.current = request;
    return request.promise;
  }, [data.sessionId]);
  useEffect(() => {
    if (!enabled) return;
    void refreshGame();
    if (!data.sessionId || game?.phase === 'ended' || game?.phase === 'revealed') return;
    const timer = setInterval(
      () => {
        if (document.visibilityState === 'visible') void refreshGame();
        // WebSocket gameVersion invalidations and the exact round deadline remain
        // immediate. This is only a safety read for a missed notification.
      },
      gameLive ? 15000 : 3000,
    );
    return () => clearInterval(timer);
  }, [enabled, refreshGame, collab.gameVersion, gameLive, game?.phase]);
  useEffect(() => {
    if (!enabled || !game) return;
    const active = () => {
      if (document.visibilityState === 'visible') {
        setClock(Date.now());
        void refreshGame();
      }
    };
    window.addEventListener('online', active);
    window.addEventListener('focus', active);
    document.addEventListener('visibilitychange', active);
    const tick =
      game.phase === 'running'
        ? setInterval(() => {
            if (document.visibilityState === 'visible') setClock(Date.now());
          }, 1000)
        : undefined;
    const deadline =
      game.phase === 'running' && game.endAt && game.endAt > game.serverNow
        ? setTimeout(
            () => void refreshGame(),
            Math.max(
              0,
              game.endAt - game.serverNow - (Date.now() - (gameState?.received ?? Date.now())),
            ) + 40,
          )
        : undefined;
    return () => {
      clearInterval(tick);
      clearTimeout(deadline);
      window.removeEventListener('online', active);
      window.removeEventListener('focus', active);
      document.removeEventListener('visibilitychange', active);
    };
  }, [enabled, refreshGame, gameState]);
  const displayedGame = game
    ? { ...game, serverNow: game.serverNow + Math.max(0, clock - (gameState?.received ?? clock)) }
    : undefined;
  return {
    data,
    game: displayedGame,
    setGame: acceptGame,
    error,
    refresh,
    refreshGame,
    deadlineAt:
      game?.endAt && gameState ? gameState.received + game.endAt - game.serverNow : undefined,
  };
}
export function PlayfulDialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  useModal(ref, onClose);
  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        className="modal playful-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={ref}
        tabIndex={-1}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <header>
          <h2>{title}</h2>
          <button className="icon-button" aria-label="Close dialog" onClick={onClose}>
            <X size={20} />
          </button>
        </header>
        <div className="modal-scroll">{children}</div>
      </section>
    </div>,
    document.body,
  );
}
export function FeatureCards({ onChoose }: { onChoose: (id: GameFeature) => void }) {
  return (
    <div className="game-cards">
      {GAME_FEATURES.map((f) => (
        <button
          key={f.id}
          aria-label={f.title}
          onClick={() => onChoose(f.id)}
          className="game-card"
          style={{ background: f.color }}
        >
          <span className="game-art" aria-hidden="true">
            <GameArtwork mode={f.id} />
          </span>
          <strong>{f.title}</strong>
          <span>{f.description}</span>
          <ArrowUpRight size={18} />
        </button>
      ))}
    </div>
  );
}

function GameSetupFields({ mode }: { mode: string }) {
  const [prompt, setPrompt] = useState(randomGamePrompt);
  return (
    <>
      <label>
        Same prompt for everyone
        <input
          name="prompt"
          required
          maxLength={240}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
        />
      </label>
      <button
        type="button"
        className="game-prompt-shuffle"
        onClick={() => setPrompt(randomGamePrompt(prompt))}
      >
        <Shuffle size={16} /> Random funny prompt
      </button>
      <label>
        Seconds{mode === 'pass-the-doodle' ? ' per turn' : ''}
        <input
          name="duration"
          type="number"
          min={10}
          max={600}
          defaultValue={mode === 'pass-the-doodle' ? 30 : 120}
        />
      </label>
      {mode === 'pass-the-doodle' && (
        <label>
          Turns per player
          <input name="turnsPerPlayer" type="number" min={1} max={10} defaultValue={3} />
          <small>Everyone gets this many turns, rotating in the player order.</small>
        </label>
      )}
    </>
  );
}

function LobbyPrompt({
  game,
  busy,
  onChange,
}: {
  game: GameSession;
  busy: boolean;
  onChange: (prompt?: string) => void;
}) {
  const [value, setValue] = useState(game.prompt);
  useEffect(() => setValue(game.prompt), [game.prompt]);
  return (
    <form
      className="lobby-prompt"
      onSubmit={(e) => {
        e.preventDefault();
        onChange(value.trim());
      }}
    >
      <label>
        Shared prompt
        <input value={value} required maxLength={240} onChange={(e) => setValue(e.target.value)} />
      </label>
      <div>
        <button disabled={busy || !value.trim() || value.trim() === game.prompt}>
          <Check size={15} /> Use prompt
        </button>
        <button type="button" disabled={busy} onClick={() => onChange()}>
          <Shuffle size={15} /> Random funny prompt
        </button>
      </div>
      <small>Any joined player can choose the prompt before the round starts.</small>
    </form>
  );
}
export function GamesButton({
  user,
  navigate,
  initialFeature,
}: {
  user: User;
  navigate: (url: string) => void;
  initialFeature?: string;
}) {
  const [open, setOpen] = useState(initialFeature !== undefined),
    [feature, setFeature] = useState(
      GAME_MODES.includes(initialFeature as GameMode) ? initialFeature! : '',
    ),
    [boards, setBoards] = useState<Board[]>([]),
    [source, setSource] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const trigger = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLElement>(null);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  useEffect(() => {
    if (!open) return;
    api<{ boards: Board[] }>('/boards')
      .then((r) => setBoards(r.boards.filter((b) => !b.archived && b.role !== 'viewer')))
      .catch((e) => setError(e.message));
    const outside = (e: PointerEvent) => {
      if (
        !panel.current?.contains(e.target as Node) &&
        !trigger.current?.contains(e.target as Node)
      )
        setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open]);
  useLayoutEffect(() => {
    if (!open) return;
    const position = () => {
      const a = trigger.current?.getBoundingClientRect(),
        p = panel.current;
      if (!a || !p) return;
      const w = document.documentElement.getBoundingClientRect().width;
      p.style.maxWidth = `${Math.max(0, w - 24)}px`;
      p.style.left = `${Math.max(12, Math.min(a.right + 12, w - p.offsetWidth - 12))}px`;
      p.style.top = `${Math.max(12, Math.min(a.top, innerHeight - p.offsetHeight - 12))}px`;
    };
    position();
    const observer = new ResizeObserver(position);
    if (panel.current) observer.observe(panel.current);
    panel.current?.querySelector<HTMLButtonElement>('header button')?.focus();
    window.addEventListener('resize', position);
    document.addEventListener('scroll', position, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', position);
      document.removeEventListener('scroll', position, true);
    };
  }, [open]);
  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const form = new FormData(e.currentTarget);
      const id =
        source ||
        (
          await api('/boards', {
            method: 'POST',
            body: JSON.stringify({ title: GAME_FEATURES.find((f) => f.id === feature)!.title }),
          })
        ).board.id;
      const { session } = await api(`/boards/${id}/game-sessions`, {
        method: 'POST',
        body: JSON.stringify({
          mode: feature,
          prompt: form.get('prompt'),
          duration: Number(form.get('duration')),
          ...(feature === 'pass-the-doodle'
            ? { turnsPerPlayer: Number(form.get('turnsPerPlayer')) }
            : {}),
        }),
      });
      navigate(`/board/${id}?panel=play&session=${session.id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        ref={trigger}
        aria-expanded={open}
        aria-controls={open ? 'canvas-games-popover' : undefined}
        onClick={() => setOpen(!open)}
      >
        <Gamepad2 size={18} /> Games
      </button>
      {open &&
        createPortal(
          <section
            ref={panel}
            id="canvas-games-popover"
            className="invitation-popover sidebar-invitation-panel games-popover"
            aria-label="Canvas games"
          >
            <header>
              <h2>Games</h2>
              <button className="icon-button" aria-label="Close games" onClick={close}>
                <X size={18} />
              </button>
            </header>
            <div className="games-popover-scroll">
              {error && <p role="alert">{error}</p>}
              {!feature ? (
                <FeatureCards onChoose={setFeature} />
              ) : (
                <form className="game-setup" onSubmit={create}>
                  <button type="button" className="text-button" onClick={() => setFeature('')}>
                    <ArrowLeft size={15} />
                    All games
                  </button>
                  <h3>{GAME_FEATURES.find((f) => f.id === feature)?.title}</h3>
                  <label>
                    Canvas
                    <select value={source} onChange={(e) => setSource(e.target.value)}>
                      <option value="">New shared canvas</option>
                      {boards.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <GameSetupFields key={feature} mode={feature} />
                  <button className="button primary" disabled={busy}>
                    {busy ? 'Preparing…' : 'Create lobby'}
                  </button>
                </form>
              )}
              {(
                readCache<{ key: string; at: string }[]>(`syncteam-round-recoveries:${user.id}`) ??
                []
              )
                .slice(0, 10)
                .map((r) => (
                  <button
                    key={r.key}
                    className="text-button"
                    onClick={() =>
                      void downloadRoundRecovery(r.key).catch((e) => setError(e.message))
                    }
                  >
                    Download retained round · {new Date(r.at).toLocaleDateString()}
                  </button>
                ))}
            </div>
          </section>,
          document.body,
        )}
    </>
  );
}

export function RoundBar({
  game,
  user,
  onOpen,
  expanded,
  canPlay,
  finishing = false,
}: {
  game: GameSession;
  user: User;
  onOpen: () => void;
  expanded: boolean;
  canPlay: boolean;
  finishing?: boolean;
}) {
  const left = Math.max(
    0,
    Math.ceil((game.phase === 'running' ? game.endAt! - game.serverNow : game.remaining) / 1000),
  );
  const awaitingDeadline = game.phase === 'running' && left === 0;
  const joined = game.participants.includes(user.id);
  const message = finishing
    ? 'Saving your turn — passing the doodle next'
    : !joined && ['lobby', 'running', 'paused'].includes(game.phase)
      ? !canPlay
        ? 'You are watching. Ask the canvas owner for editing access to play.'
        : game.mode === 'pass-the-doodle' && game.phase !== 'lobby'
          ? 'This round has started. Join the next round to take a turn.'
          : 'Join this round to draw with the other players.'
      : awaitingDeadline
        ? game.mode === 'secret-reveal'
          ? 'Time’s up — revealing the drawings'
          : game.mode === 'pass-the-doodle'
            ? 'Turn ended — switching players'
            : 'Time’s up — completing the round'
        : game.phase === 'running'
          ? game.mode === 'pass-the-doodle'
            ? game.activeUserId === user.id
              ? 'Your turn — you can edit the canvas'
              : `${game.names[game.activeUserId!] ?? 'Another player'} is drawing — you can watch`
            : game.mode === 'secret-reveal'
              ? 'Draw privately. Everyone sees the same prompt.'
              : 'Everyone can draw together'
          : game.phase === 'paused'
            ? 'Round paused — editing is on hold'
            : ['ended', 'revealed'].includes(game.phase)
              ? 'Round complete — everyone can edit again'
              : 'Waiting for the host to start';
  return (
    <aside
      className={`round-bar${game.phase === 'running' && left > 0 && game.activeUserId === user.id ? ' your-turn' : ''}`}
      aria-label="Current game"
    >
      <button onClick={onOpen} aria-label="Game options" aria-expanded={expanded}>
        <Gamepad2 size={17} />
        <strong>{game.prompt}</strong>
        <ChevronDown size={15} className="round-options-arrow" />
        <span>
          {game.phase === 'running' ? `${left}s` : game.phase}
          {!awaitingDeadline && game.mode === 'pass-the-doodle' && game.activeUserId
            ? ` · ${game.activeUserId === user.id ? 'Your turn' : game.names[game.activeUserId] + '’s turn'}`
            : ''}
          {game.mode === 'pass-the-doodle' && ['running', 'paused'].includes(game.phase)
            ? ` · Turn ${game.turn + 1} of ${game.participants.length * (game.turnsPerPlayer ?? 1)}`
            : ''}
        </span>
      </button>
      <div className="round-permission" role="status">
        {message}
        {!joined &&
          canPlay &&
          (game.phase === 'lobby' ||
            (game.phase === 'running' && game.mode !== 'pass-the-doodle')) && (
            <button className="round-join" onClick={onOpen}>
              <UserPlus size={15} /> Join round
            </button>
          )}
      </div>
    </aside>
  );
}
export function PlayPanel({
  board,
  user,
  game,
  onGame,
  onChoose,
  onNavigate,
  onClose,
  requestedSession,
  initialFeature,
  requestedResultRound,
  beforeEnd,
}: {
  board: Board;
  user: User;
  game?: GameSession;
  onGame: (g: GameSession) => void;
  onChoose: (panel: string) => void;
  onNavigate: (url: string, replace?: boolean) => void;
  onClose: () => void;
  requestedSession?: string;
  initialFeature?: string;
  requestedResultRound?: number;
  beforeEnd?: () => Promise<void>;
}) {
  const [feature, setFeature] = useState(initialFeature ?? ''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [link, setLink] = useState('');
  const [remote, setRemote] = useState<GameSession>();
  const [resultSelection, setResultSelection] = useState<ResultSelection>();
  useEffect(() => {
    if (requestedResultRound && (requestedSession || game?.id))
      setResultSelection({ sessionId: requestedSession ?? game!.id, round: requestedResultRound });
  }, [requestedResultRound, requestedSession, game?.id]);
  useEffect(() => {
    if (!requestedSession || requestedSession === game?.id) return;
    api<{ session: GameSession }>(`/game-sessions/${requestedSession}`)
      .then((r) => {
        if (r.session.boardId !== board.id) throw new Error('This game belongs to another canvas.');
        setRemote(r.session);
      })
      .catch((e) => setError(e.message));
  }, [requestedSession, game?.id, board.id]);
  const current = requestedSession ? (game?.id === requestedSession ? game : remote) : game,
    timed = GAME_MODES.includes(feature as GameMode);
  async function act(action: string, extra: { players?: string[]; prompt?: string } = {}) {
    if (!current) return;
    setBusy(true);
    setError('');
    try {
      if (['end', 'pass', 'pause', 'skip'].includes(action)) await beforeEnd?.();
      const submit = (revision: number) =>
        api<{ session: GameSession }>(`/game-sessions/${current.id}/actions`, {
          method: 'POST',
          body: JSON.stringify({
            action,
            revision,
            requestId: crypto.randomUUID(),
            ...extra,
          }),
        });
      let result,
        revision = current.revision;
      for (let attempt = 0; ; attempt++) {
        try {
          result = await submit(revision);
          break;
        } catch (e) {
          if (
            !(e instanceof ApiError) ||
            e.code !== 'ROUND_REVISION' ||
            ['pass', 'skip'].includes(action) ||
            attempt >= (action === 'join' ? 3 : 1)
          )
            throw e;
          const fresh = await api<{ session: GameSession }>(`/game-sessions/${current.id}`);
          onGame(fresh.session);
          revision = fresh.session.revision;
        }
      }
      setRemote(undefined);
      onGame(result.session);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      const { session } = await api(`/boards/${board.id}/game-sessions`, {
        method: 'POST',
        body: JSON.stringify({
          mode: feature,
          prompt: form.get('prompt'),
          duration: Number(form.get('duration')),
          ...(feature === 'pass-the-doodle'
            ? { turnsPerPlayer: Number(form.get('turnsPerPlayer')) }
            : {}),
        }),
      });
      onGame(session);
      setFeature('');
      onNavigate(`/board/${board.id}?panel=play&session=${session.id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const host = current?.hostId === user.id,
    joined = current?.participants.includes(user.id),
    editable = board.role !== 'viewer' && !board.archived;
  const joining = useRef('');
  useEffect(() => {
    if (
      !current ||
      !requestedSession ||
      !editable ||
      joined ||
      !(
        current.phase === 'lobby' ||
        (current.phase === 'running' && current.mode !== 'pass-the-doodle')
      )
    )
      return;
    const key = current.id + ':' + current.round;
    if (joining.current === key) return;
    joining.current = key;
    void act('join');
  }, [current?.id, current?.round, current?.phase, joined, editable, requestedSession]);
  return (
    <PlayfulDialog title={resultSelection ? 'Round result' : 'Canvas games'} onClose={onClose}>
      {resultSelection ? (
        <RoundResultView
          selection={resultSelection}
          onBack={() => {
            setResultSelection(undefined);
            if (requestedResultRound)
              onNavigate(
                '/board/' + board.id + '?panel=play' + (current ? '&session=' + current.id : ''),
                true,
              );
          }}
        />
      ) : (
        <div className="canvas-games-layout">
          <div className="canvas-games-controls">
            <button
              className="text-button game-back"
              onClick={() => {
                if (feature && feature !== 'choose') setFeature('choose');
                else if (feature === 'choose' && current) setFeature('');
                else onClose();
              }}
            >
              <ArrowLeft size={16} />
              Back
            </button>
            {error && <p role="alert">{error}</p>}
            {current && !feature ? (
              <section className="round-controls">
                <h3 className="round-prompt">{current.prompt}</h3>
                <p>
                  {GAME_FEATURES.find((f) => f.id === current.mode)?.title} · Round {current.round}{' '}
                  · {current.phase}
                </p>
                {current.mode === 'pass-the-doodle' && (
                  <p className="round-turn-count">
                    {current.turnsPerPlayer ?? 1} turns per player ·{' '}
                    {current.participants.length * (current.turnsPerPlayer ?? 1)} turns in this
                    round
                  </p>
                )}
                {joined && editable && current.phase === 'lobby' && (
                  <LobbyPrompt
                    game={current}
                    busy={busy}
                    onChange={(prompt) => void act('prompt', prompt ? { prompt } : {})}
                  />
                )}
                {!joined &&
                  current.mode === 'pass-the-doodle' &&
                  current.phase !== 'lobby' &&
                  !['ended', 'revealed'].includes(current.phase) && (
                    <p role="status">
                      This round has started. You can join when the next lobby opens.
                    </p>
                  )}
                <ol className="player-order">
                  {current.participants.map((id, index) => (
                    <li key={id}>
                      <span>
                        {current.names[id]}
                        {id === current.activeUserId ? ' · Drawing' : ''}
                        {current.ready.includes(id) ? ' · Ready' : ''}
                      </span>
                      {host && current.phase === 'lobby' && index > 0 && (
                        <button
                          disabled={busy}
                          onClick={() => {
                            const players = [...current.participants];
                            [players[index - 1], players[index]] = [
                              players[index],
                              players[index - 1],
                            ];
                            void act('order', { players });
                          }}
                        >
                          Move up
                        </button>
                      )}
                    </li>
                  ))}
                </ol>
                <div className="game-actions">
                  {(current.phase === 'lobby' ||
                    (current.phase === 'running' && current.mode !== 'pass-the-doodle')) &&
                    !joined &&
                    editable && (
                      <button
                        className="button primary"
                        disabled={busy}
                        onClick={() => void act('join')}
                      >
                        Join round
                      </button>
                    )}
                  {host && current.phase === 'lobby' && (
                    <button
                      className="button primary start-round"
                      disabled={busy}
                      onClick={() => void act('start')}
                    >
                      <Play size={18} /> Start round
                    </button>
                  )}
                  {host && current.phase === 'running' && current.mode !== 'secret-reveal' && (
                    <button disabled={busy} onClick={() => void act('pause')}>
                      <Pause size={16} /> Pause
                    </button>
                  )}
                  {host && current.phase === 'paused' && (
                    <button disabled={busy} onClick={() => void act('resume')}>
                      <Play size={16} /> Resume
                    </button>
                  )}
                  {current.mode === 'pass-the-doodle' &&
                    current.phase === 'running' &&
                    current.activeUserId === user.id && (
                      <button disabled={busy} onClick={() => void act('pass')}>
                        <SkipForward size={16} /> Pass to next player
                      </button>
                    )}
                  {host &&
                    current.mode === 'pass-the-doodle' &&
                    ['running', 'paused'].includes(current.phase) && (
                      <button disabled={busy} onClick={() => void act('skip')}>
                        Skip turn
                      </button>
                    )}
                  {host && current.mode === 'secret-reveal' && current.phase === 'running' && (
                    <button
                      className="button primary"
                      disabled={busy || current.serverNow < current.endAt!}
                      onClick={() => void act('reveal')}
                    >
                      Reveal together
                    </button>
                  )}
                  {host && ['running', 'paused'].includes(current.phase) && (
                    <button disabled={busy} onClick={() => void act('end')}>
                      <Square size={16} /> End round
                    </button>
                  )}
                  {host && ['ended', 'revealed'].includes(current.phase) && (
                    <button
                      className="button primary start-round"
                      disabled={busy}
                      onClick={() => void act('new-round')}
                    >
                      <RotateCcw size={18} /> Another round
                    </button>
                  )}
                  {current.resultBoardId && joined && (
                    <button
                      className="game-icon-action"
                      aria-label="View round result"
                      title="View round result"
                      onClick={() =>
                        setResultSelection({ sessionId: current.id, round: current.round })
                      }
                    >
                      <Eye size={18} />
                      <span>View result</span>
                    </button>
                  )}
                  {board.role === 'owner' && (
                    <button
                      className="game-icon-action"
                      aria-label="Invite to game"
                      title="Invite to game"
                      disabled={busy}
                      onClick={async () => {
                        try {
                          const { url } = await api(`/boards/${board.id}/game-invitations`, {
                            method: 'POST',
                            body: JSON.stringify({ sessionId: current.id, role: 'editor' }),
                          });
                          setLink(url);
                          await navigator.clipboard.writeText(url);
                        } catch (e) {
                          setError((e as Error).message);
                        }
                      }}
                    >
                      <UserPlus size={18} />
                      <span>Invite to game</span>
                    </button>
                  )}
                  <button
                    className="game-icon-action"
                    aria-label="Share"
                    title="Share"
                    onClick={() => onChoose('share')}
                  >
                    <Share2 size={18} />
                    <span>Share</span>
                  </button>
                </div>
                {link && (
                  <label>
                    Game invitation · editing access · expires in 7 days
                    <input value={link} readOnly onFocus={(e) => e.target.select()} />
                  </label>
                )}
                <button
                  className="button other-games"
                  onClick={() => {
                    setFeature('choose');
                  }}
                >
                  <Gamepad2 size={17} /> Other games
                </button>
              </section>
            ) : timed ? (
              <form className="game-setup" onSubmit={create}>
                <GameSetupFields key={feature} mode={feature} />
                <button className="button primary" disabled={!editable || busy}>
                  Create lobby
                </button>
                <button type="button" onClick={() => setFeature('choose')}>
                  All games
                </button>
              </form>
            ) : (
              <FeatureCards
                onChoose={(id) => {
                  setFeature(id);
                }}
              />
            )}
          </div>
          <ResultsGallery
            boardId={board.id}
            refresh={(game?.id ?? '') + ':' + game?.round + ':' + game?.phase}
            onSelect={setResultSelection}
          />
        </div>
      )}
    </PlayfulDialog>
  );
}
type Sticker = {
  id: string;
  name: string;
  ownerId?: string;
  assetBoardId: string;
  creatorId: string;
  creatorName: string;
  shared: boolean;
  objects: CanvasObject[];
};
function StickerPreview({ sticker }: { sticker: Sticker }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let active = true,
      next = '';
    void (async () => {
      const images = new Map<string, string>();
      await Promise.all(
        [...new Set(sticker.objects.flatMap((o) => (o.imageId ? [o.imageId] : [])))].map(
          async (id) => {
            try {
              images.set(
                id,
                await imageDataUrl(await apiBlob(`/stickers/${sticker.id}/images/${id}`)),
              );
            } catch {
              /* Keep the artwork preview if one copied image cannot load. */
            }
          },
        ),
      );
      if (!active) return;
      next = URL.createObjectURL(
        new Blob(
          [
            exportSvg(sticker.objects, measureLabel, images, {
              width: 220,
              height: 130,
              background: 'transparent',
            }),
          ],
          { type: 'image/svg+xml' },
        ),
      );
      setUrl(next);
    })();
    return () => {
      active = false;
      if (next) URL.revokeObjectURL(next);
    };
  }, [sticker]);
  return <img src={url} alt="" />;
}
export function StickerPanel({
  board,
  selected,
  center,
  insert,
  onClose,
  onNavigate,
}: {
  board: Board;
  user: User;
  selected: string[];
  center: { x: number; y: number };
  insert: (objects: CanvasObject[]) => void;
  onClose: () => void;
  onNavigate: (url: string) => void;
}) {
  const [stickers, setStickers] = useState<Sticker[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [adding, setAdding] = useState<'choose' | 'shared' | 'save' | ''>('');
  const [sharing, setSharing] = useState<{ id: string; anchor: HTMLElement }>();
  const shared = stickers.find((s) => s.id === sharing?.id);
  const shareLink = shared ? location.origin + '/dashboard?sticker=' + shared.id : '';
  const load = () => api<{ stickers: Sticker[] }>('/stickers').then((r) => setStickers(r.stickers));
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, []);
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function place(s: Sticker) {
    await run(async () => {
      const b = boardBounds(s.objects);
      const { objects } = await api('/boards/' + board.id + '/sticker-instances', {
        method: 'POST',
        body: JSON.stringify({
          stickerId: s.id,
          requestId: crypto.randomUUID(),
          x: center.x - b.w / 2,
          y: center.y - b.h / 2,
        }),
      });
      insert(objects);
      onClose();
    });
  }
  return (
    <PlayfulDialog title="Your sticker drawer" onClose={onClose}>
      {error && <p role="alert">{error}</p>}
      <div className="sticker-list compact-stickers">
        <div className="sticker-add-wrap">
          <button
            className="sticker-add"
            aria-label="Add a sticker"
            onClick={() => setAdding(adding ? '' : 'choose')}
          >
            <Plus size={28} />
          </button>
          {adding && (
            <section className="sticker-add-popover" aria-label="Add sticker options">
              <button
                className="sticker-popover-close"
                aria-label="Close sticker options"
                onClick={() => setAdding('')}
              >
                <X size={16} />
              </button>
              {adding === 'choose' ? (
                <>
                  <button onClick={() => setAdding('shared')}>
                    <Plus size={16} />
                    Use a shared sticker ID
                  </button>
                  <button
                    disabled={!selected.length || board.role === 'viewer'}
                    onClick={() => setAdding('save')}
                  >
                    <Pencil size={16} />
                    Save your drawing as a sticker
                  </button>
                  {!selected.length && <small>Select drawing objects to save a sticker.</small>}
                </>
              ) : (
                <form
                  className="game-setup"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    void run(async () => {
                      if (adding === 'save')
                        await api('/stickers', {
                          method: 'POST',
                          body: JSON.stringify({
                            boardId: board.id,
                            ids: selected,
                            name: f.get('name'),
                            shared: f.get('shared') === 'on',
                          }),
                        });
                      else
                        await api('/stickers/import', {
                          method: 'POST',
                          body: JSON.stringify({ stickerId: f.get('id') }),
                        });
                      await load();
                      setAdding('');
                    });
                  }}
                >
                  {adding === 'save' ? (
                    <>
                      <label>
                        Sticker name
                        <input name="name" required maxLength={70} />
                      </label>
                      <label className="check-label">
                        <input name="shared" type="checkbox" />
                        Allow sharing
                      </label>
                    </>
                  ) : (
                    <label>
                      Use a shared sticker ID
                      <input
                        name="id"
                        required
                        defaultValue={new URLSearchParams(location.search).get('sticker') ?? ''}
                      />
                    </label>
                  )}
                  <button className="button primary" disabled={busy}>
                    {adding === 'save' ? 'Save selection as sticker' : 'Find shared sticker'}
                  </button>
                  <button type="button" onClick={() => setAdding('choose')}>
                    Back
                  </button>
                </form>
              )}
            </section>
          )}
        </div>
        {stickers.map((s) => (
          <article key={s.id} className="sticker-tile">
            <button
              className="sticker-artwork"
              title={s.name + ' · by ' + s.creatorName}
              aria-label={'Insert ' + s.name}
              disabled={busy || board.role === 'viewer'}
              onClick={() => void place(s)}
            >
              <StickerPreview sticker={s} />
            </button>
            <span className="sticker-title">{s.name}</span>
            <div className="sticker-tile-actions">
              <button
                title="Edit sticker"
                aria-label={'Edit sticker ' + s.name}
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const r = await api('/stickers/' + s.id + '/edit', { method: 'POST' });
                    onNavigate(
                      '/board/' + r.boardId + '?editSticker=' + s.id + '&returnBoard=' + board.id,
                    );
                  })
                }
              >
                <Pencil size={16} />
              </button>
              <button
                title="Share sticker"
                aria-label={'Share sticker ' + s.name}
                aria-expanded={sharing?.id === s.id}
                onClick={(e) =>
                  setSharing(
                    sharing?.id === s.id ? undefined : { id: s.id, anchor: e.currentTarget },
                  )
                }
              >
                <Share2 size={16} />
              </button>
              <button
                title="Remove from library"
                aria-label="Remove from library"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await api('/stickers/' + s.id, { method: 'DELETE' });
                    await load();
                  })
                }
              >
                <Trash2 size={16} />
              </button>
            </div>
          </article>
        ))}
      </div>
      {sharing && shared && (
        <SmallPopover
          anchor={sharing.anchor}
          label="Share sticker"
          onClose={() => setSharing(undefined)}
          className="sticker-share-popover"
        >
          <label>
            Sticker link
            <input
              aria-label="Sticker link"
              readOnly
              value={shareLink}
              onFocus={(e) => e.target.select()}
            />
          </label>
          <button
            className="button"
            disabled={!shared.shared}
            onClick={() => void run(() => navigator.clipboard.writeText(shareLink))}
          >
            Copy link
          </button>
          <button
            className="button sticker-sharing-toggle"
            aria-pressed={shared.shared}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await api('/stickers/' + shared.id, {
                  method: 'PATCH',
                  body: JSON.stringify({ shared: !shared.shared }),
                });
                await load();
              })
            }
          >
            {shared.shared
              ? 'Sharing enabled for signed-in users'
              : 'Allow sharing for signed-in users'}
          </button>
        </SmallPopover>
      )}
    </PlayfulDialog>
  );
}
export function ReactionPicker({
  onChoose,
  onClose,
  allowed,
  anchor,
}: {
  onChoose: (r: ReactionKind) => void;
  onClose: () => void;
  allowed: boolean;
  anchor: HTMLElement | null;
}) {
  const [animated, setAnimated] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setAnimated(false), 1000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <SmallPopover anchor={anchor} label="Reactions" onClose={onClose} className="reaction-popover">
      <p>Choose a reaction, then click a drawing.</p>
      {!allowed && <p>The owner has not enabled viewer reactions.</p>}
      <div className={'reaction-choices' + (animated ? ' reaction-intro' : '')}>
        {REACTION_KINDS.map((kind) => (
          <button
            key={kind}
            aria-label={kind}
            disabled={!allowed}
            onClick={() => {
              onChoose(kind);
              onClose();
            }}
          >
            <ReactionArt kind={kind} />
          </button>
        ))}
      </div>
    </SmallPopover>
  );
}
export function SharedStickerDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const [sticker, setSticker] = useState<Sticker>(),
    [error, setError] = useState(''),
    [saved, setSaved] = useState(false),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void api<{ sticker: Sticker }>('/stickers/' + encodeURIComponent(id))
      .then((r) => {
        if (active) setSticker(r.sticker);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [id]);
  return (
    <PlayfulDialog title="Shared sticker" onClose={onClose}>
      {error && <p role="alert">{error}</p>}
      {sticker && (
        <section className="shared-sticker-preview">
          <StickerPreview sticker={sticker} />
          <h3>{sticker.name}</h3>
          <p>By {sticker.creatorName}</p>
          <button
            className="button primary"
            disabled={busy || saved}
            onClick={async () => {
              setBusy(true);
              try {
                await api('/stickers/import', {
                  method: 'POST',
                  body: JSON.stringify({ stickerId: id }),
                });
                setSaved(true);
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {saved ? 'Saved to your drawer' : 'Add to my drawer'}
          </button>
        </section>
      )}
    </PlayfulDialog>
  );
}
export function ReactionBadges({
  data,
  objects,
  user,
  view,
  onWithdraw,
}: {
  data: Reaction[];
  objects: CanvasObject[];
  user: User;
  view: { x: number; y: number; scale: number };
  onWithdraw: (r: Reaction) => void;
}) {
  const groups = new Map<string, Reaction[]>();
  for (const r of data) {
    const key = JSON.stringify([r.objectId, r.emoji]);
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return (
    <div className="reaction-badges">
      {[...groups.entries()].map(([key, rows]) => {
        const r = rows[0],
          o = objects.find((o) => o.id === r.objectId);
        if (!o) return null;
        const b = objectBounds(o, objects),
          own = rows.find((r) => r.userId === user.id);
        return (
          <button
            key={key}
            style={{
              left: view.x + (b.x + b.w * r.x) * view.scale,
              top: view.y + (b.y + b.h * r.y) * view.scale,
            }}
            disabled={!own}
            title={rows.map((r) => r.name).join(', ')}
            aria-label={`${r.emoji}, ${rows.length} reactions${own ? ', withdraw yours' : ''}`}
            onClick={() => own && onWithdraw(own)}
          >
            {REACTION_SYMBOLS[r.emoji]}
            {rows.length > 1 && <span>{rows.length}</span>}
          </button>
        );
      })}
    </div>
  );
}
export function PlayfulCredits({ credits }: { credits: CreationCredit[] }) {
  return credits.length ? (
    <details className="creation-credits">
      <summary>Creator credits · {credits.length}</summary>
      <ul>
        {credits.map((c) => (
          <li key={c.id}>
            {c.name} · {c.creatorName}
            {c.sourceBoardId && (
              <>
                {' '}
                · <a href={`/board/${c.sourceBoardId}`}>Original canvas</a>
              </>
            )}
          </li>
        ))}
      </ul>
    </details>
  ) : null;
}
