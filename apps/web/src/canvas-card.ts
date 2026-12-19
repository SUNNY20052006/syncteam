import { BOARD_CARD_COLORS } from '@syncteam/shared';
import type { Board } from './api';

export function cardColor(board: Pick<Board, 'id' | 'cardColor'>) {
  const saved = BOARD_CARD_COLORS.find((color) => color === board.cardColor);
  const index = Array.from(board.id).reduce((sum, c) => sum + c.charCodeAt(0), 0);
  return saved ?? BOARD_CARD_COLORS[index % BOARD_CARD_COLORS.length];
}
