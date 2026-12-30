export const GAME_FEATURES = [
  {
    id: 'secret-reveal',
    title: 'Secret drawing reveal',
    description: 'Same prompt. Secret drawings. One big reveal.',
    color: '#a4ccef',
  },
  {
    id: 'draw-together',
    title: 'Draw this together',
    description: 'One prompt. Everybody’s imagination.',
    color: '#f6bd78',
  },
  {
    id: 'pass-the-doodle',
    title: 'Pass the doodle',
    description: 'Take a turn. See where the next person takes it.',
    color: '#b6dca2',
  },
] as const;
export type GameFeature = (typeof GAME_FEATURES)[number]['id'];
export const GAME_MODES = ['secret-reveal', 'draw-together', 'pass-the-doodle'] as const;
export type GameMode = (typeof GAME_MODES)[number];
export const REACTION_KINDS = ['heart', 'laugh', 'sparkle', 'surprise', 'question'] as const;
export type ReactionKind = (typeof REACTION_KINDS)[number];
export const REACTION_SYMBOLS: Record<ReactionKind, string> = {
  heart: '♥',
  laugh: '😄',
  sparkle: '✦',
  surprise: '😮',
  question: '?',
};
export type CreationCredit = {
  id: string;
  kind: 'remix' | 'sticker' | 'secret-reveal';
  creatorId: string;
  creatorName: string;
  sourceBoardId?: string;
  name: string;
  objectIds?: string[];
};
export type GameArea = { x: number; y: number; w: number; h: number };
export type GamePolicy = {
  id: string;
  revision: number;
  mode: GameMode;
  phase: 'lobby' | 'running' | 'paused' | 'revealed' | 'ended';
  area: GameArea;
  participants: string[];
  activeUserId?: string;
  endAt?: number;
};
export type GameSession = GamePolicy & {
  v: 1;
  boardId: string;
  hostId: string;
  prompt: string;
  duration: number;
  remaining: number;
  round: number;
  ready: string[];
  names: Record<string, string>;
  turn: number;
  /** Older saved sessions have one turn per player. */
  turnsPerPlayer?: number;
  resultBoardId?: string;
  serverNow: number;
};
export type GameResult = {
  id: string;
  sessionId: string;
  boardId: string;
  round: number;
  mode: GameMode;
  prompt: string;
  participants: string[];
  names: Record<string, string>;
  resultBoardId: string;
  completedAt: string;
  reason: 'host' | 'timer' | 'turns' | 'saved';
};
