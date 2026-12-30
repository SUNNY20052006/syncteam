import type { Db } from 'mongodb';
import { transaction } from './transactions';
import { previewAuthority } from './preview-authority';
import type { GameSession } from '@syncteam/shared';
export async function pauseDoodle(db: Db, boardId: string, userId: string) {
  // No per-disconnect query for ordinary canvases is needed by the caller
  // beyond this indexed conditional update; private strokes never enter here.
  const game = await db
    .collection<GameSession>('game_sessions')
    .findOne({ boardId, mode: 'pass-the-doodle', phase: 'running', activeUserId: userId });
  if (!game) return;
  const release = await previewAuthority(db).block();
  try {
    await transaction(db, async (session) => {
      const result = await db.collection<GameSession>('game_sessions').updateOne(
        { id: game.id, revision: game.revision, phase: 'running', activeUserId: userId },
        {
          $set: { phase: 'paused', remaining: Math.max(0, game.endAt! - Date.now()) },
          $unset: { endAt: '' },
          $inc: { revision: 1 },
        },
        { session },
      );
      if (result.modifiedCount)
        await db.collection('boards').updateOne(
          { id: boardId, 'gamePolicy.id': game.id, 'gamePolicy.revision': game.revision },
          {
            $set: { 'gamePolicy.phase': 'paused' },
            $unset: { 'gamePolicy.endAt': '' },
            $inc: { 'gamePolicy.revision': 1, playfulFence: 1 },
          },
          { session },
        );
    });
  } finally {
    await release();
  }
}
