import { randomUUID } from 'node:crypto';
import { Binary, type ClientSession, type Db } from 'mongodb';
import * as Y from 'yjs';
import {
  addObject,
  readObjects,
  objectBounds,
  overlapsGame,
  type GameSession,
  type GameResult,
} from '@syncteam/shared';
import { loadBoardRevision } from '@syncteam/server';
import { copyArtwork, insertNewCanvas, type Assets } from './creations';

export type StoredGameResult = Omit<GameResult, 'completedAt'> & {
  _id: string;
  completedAt: Date;
  state: Binary;
  imageIds: string[];
};
export function resultMetadata(
  r: Omit<GameResult, 'completedAt'> & { completedAt: Date },
): GameResult {
  const {
    id,
    sessionId,
    boardId,
    round,
    mode,
    prompt,
    participants,
    names,
    resultBoardId,
    completedAt,
    reason,
  } = r;
  return {
    id,
    sessionId,
    boardId,
    round,
    mode,
    prompt,
    participants,
    names,
    resultBoardId,
    completedAt: completedAt.toISOString(),
    reason,
  };
}
export function resultStore(db: Db, assets: Assets) {
  const results = db.collection<StoredGameResult>('game_round_results');
  return {
    results,
    async capture(
      game: Omit<GameSession, 'serverNow'>,
      reason: GameResult['reason'],
      session?: ClientSession,
    ) {
      const key = JSON.stringify([game.id, game.round]);
      if (await results.findOne({ _id: key }, { session })) return;
      let doc: Y.Doc;
      if (game.mode === 'secret-reveal') {
        // The reveal canvas and this immutable snapshot are committed together.
        doc = (await loadBoardRevision(db, game.resultBoardId!, session)).doc;
      } else {
        const source = (await loadBoardRevision(db, game.boardId, session)).doc;
        try {
          const all = readObjects(source),
            keep = new Set(
              all.filter((o) => overlapsGame(objectBounds(o, all), game.area)).map((o) => o.id),
            );
          for (const o of all)
            if (keep.has(o.id)) for (const id of [o.fromId, o.toId]) if (id) keep.add(id);
          const id = randomUUID(),
            objects = await copyArtwork(
              assets,
              game.boardId,
              id,
              all.filter((o) => keep.has(o.id)),
              all,
              { x: 20, y: 20 },
              session,
            );
          await insertNewCanvas(
            db,
            { id: game.hostId, displayName: game.names[game.hostId], avatarColor: '#7edcb5' },
            `${game.prompt} — round ${game.round}`.slice(0, 120),
            objects,
            session,
            {
              id,
              gameResultId: key,
              memberCopies: game.participants.map((userId) => ({ userId, role: 'editor' })),
            },
          );
          game.resultBoardId = id;
          doc = new Y.Doc();
          for (const o of objects) addObject(doc, o);
        } finally {
          source.destroy();
        }
      }
      try {
        const objects = readObjects(doc);
        await results.insertOne(
          {
            _id: key,
            id: randomUUID(),
            sessionId: game.id,
            boardId: game.boardId,
            round: game.round,
            mode: game.mode,
            prompt: game.prompt,
            participants: [...game.participants],
            names: { ...game.names },
            resultBoardId: game.resultBoardId!,
            completedAt: new Date(),
            reason,
            state: new Binary(Buffer.from(Y.encodeStateAsUpdateV2(doc))),
            imageIds: [...new Set(objects.flatMap((o) => (o.imageId ? [o.imageId] : [])))],
          },
          { session },
        );
      } finally {
        doc.destroy();
      }
    },
  };
}
