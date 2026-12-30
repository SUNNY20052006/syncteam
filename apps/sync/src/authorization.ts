import type { Db, Document } from 'mongodb';
import { HttpError, emailVerificationRequired, type Identity } from '@syncteam/server';
import type { GamePolicy } from '@syncteam/shared';
type Check = ((user: Identity) => boolean) & { gamePolicy?: GamePolicy };
export type AuthoritySnapshot = {
  check: Check;
  deadline: number;
  editors: ReadonlyMap<string, string>;
  ownerNodeId?: string;
  ownerEpoch?: number;
};
type Request = {
  boardId: string;
  users: Identity[];
  reject: (error: unknown) => void;
} & (
  | { preview: true; resolve: (snapshot: AuthoritySnapshot) => void }
  | { preview: false; resolve: (check: Check) => void }
);
// Durable reads always perform fresh queries. Disposable preview callers may
// reuse a snapshot only under the separate fenced permission-generation lease.
export class AuthorityBatcher {
  private pending: Request[] = [];
  private scheduled = false;
  constructor(
    private db: Db,
    private production: boolean,
  ) {}
  read(boardId: string, users: Identity[]): Promise<Check> {
    return new Promise<Check>((resolve, reject) =>
      this.enqueue({ boardId, users, preview: false, resolve, reject }),
    );
  }
  snapshot(boardId: string, users: Identity[]): Promise<AuthoritySnapshot> {
    return new Promise<AuthoritySnapshot>((resolve, reject) =>
      this.enqueue({ boardId, users, preview: true, resolve, reject }),
    );
  }
  private enqueue(request: Request) {
    this.pending.push(request);
    if (!this.scheduled) {
      this.scheduled = true;
      setImmediate(() => void this.flush());
    }
  }
  // A compact room needs the same fresh check before validation and after
  // commit. Fetch only its live principals in one indexed request per check.
  // Keep the multi-board path for larger cohorts and guest identities.
  private async roomAccess(
    boardId: string,
    userIds: string[],
    families: string[],
    preview: boolean,
  ) {
    const rows = await this.db
      .collection('boards')
      .aggregate([
        { $match: { id: boardId, deleted: { $ne: true } } },
        {
          $project: {
            _id: 0,
            id: 1,
            archived: 1,
            gamePolicy: 1,
            ...(preview
              ? { editorLeases: 1, ownerNodeId: 1, ownerEpoch: 1, serverNow: '$$NOW' }
              : {}),
          },
        },
        {
          $lookup: {
            from: 'memberships',
            pipeline: [
              { $match: { boardId, userId: { $in: userIds } } },
              { $project: { _id: 0, boardId: 1, userId: 1, role: 1 } },
            ],
            as: 'members',
          },
        },
        {
          $lookup: {
            from: 'refresh_families',
            pipeline: [
              {
                $match: {
                  family: { $in: families },
                  revoked: false,
                  ...(emailVerificationRequired() ? { emailVerified: true } : {}),
                  $expr: { $gt: ['$expiresAt', '$$NOW'] },
                },
              },
              { $project: { _id: 0, family: 1, ...(preview ? { expiresAt: 1 } : {}) } },
            ],
            as: 'sessions',
          },
        },
      ])
      .toArray();
    const members: Document[] = rows[0]?.members ?? [];
    const sessions: Document[] = rows[0]?.sessions ?? [];
    return [rows, members, [] as Document[], sessions] as const;
  }
  private async flush() {
    this.scheduled = false;
    const batch = this.pending.splice(0, 128);
    if (this.pending.length) {
      this.scheduled = true;
      setImmediate(() => void this.flush());
    }
    const boards = [...new Set(batch.map((r) => r.boardId))],
      users = batch.flatMap((r) => r.users);
    const userIds = [...new Set(users.map((u) => u.id))],
      families = [...new Set(users.flatMap((u) => (u.sessionId ? [u.sessionId] : [])))];
    const started = performance.now();
    try {
      const [boardRows, members, guests, sessions] =
        boards.length === 1 &&
        families.length > 0 &&
        users.length <= 16 &&
        users.every((u) => !u.guestBoardId)
          ? await this.roomAccess(
              boards[0],
              userIds,
              families,
              batch.some((r) => r.preview),
            )
          : await Promise.all([
              this.db
                .collection('boards')
                .aggregate([
                  { $match: { id: { $in: boards }, deleted: { $ne: true } } },
                  {
                    $project: {
                      id: 1,
                      archived: 1,
                      gamePolicy: 1,
                      editorLeases: 1,
                      ownerNodeId: 1,
                      ownerEpoch: 1,
                      ownerLeaseUntil: 1,
                      serverNow: '$$NOW',
                    },
                  },
                ])
                .toArray(),
              this.db
                .collection('memberships')
                .find({ boardId: { $in: boards }, userId: { $in: userIds } })
                .project({ boardId: 1, userId: 1, role: 1 })
                .toArray(),
              users.some((u) => u.guestBoardId)
                ? this.db
                    .collection('guest_sessions')
                    .find({
                      boardId: { $in: boards },
                      userId: { $in: userIds },
                      $expr: { $gt: ['$expiresAt', '$$NOW'] },
                    })
                    .project({ boardId: 1, userId: 1, role: 1, expiresAt: 1 })
                    .toArray()
                : Promise.resolve([]),
              families.length
                ? this.db
                    .collection('refresh_families')
                    .find({
                      family: { $in: families },
                      revoked: false,
                      ...(emailVerificationRequired() ? { emailVerified: true } : {}),
                      $expr: { $gt: ['$expiresAt', '$$NOW'] },
                    })
                    .project({ family: 1, expiresAt: 1 })
                    .toArray()
                : Promise.resolve([]),
            ]);
      const byBoard = new Map(boardRows.map((b) => [b.id, b])),
        roles = new Map([...members, ...guests].map((m) => [`${m.boardId}:${m.userId}`, m.role])),
        active = new Set(sessions.map((s) => s.family));
      for (const request of batch) {
        const board = byBoard.get(request.boardId);
        const check: Check = (user) => {
          if (!board || !roles.has(`${request.boardId}:${user.id}`))
            throw new HttpError(403, 'ACCESS_DENIED', 'Board access ended.');
          if (
            !user.guestBoardId &&
            (user.sessionId ? !active.has(user.sessionId) : this.production)
          )
            throw new HttpError(401, 'SESSION_EXPIRED', 'Session ended.');
          return roles.get(`${request.boardId}:${user.id}`) !== 'viewer' && !board.archived;
        };
        check.gamePolicy = board?.gamePolicy as GamePolicy | undefined;
        // Only disposable preview snapshots need lease maps and deadlines.
        // Durable writes independently fence the live leases in MongoDB.
        if (!request.preview) {
          request.resolve(check);
          continue;
        }
        const serverNow = (board?.serverNow as Date | undefined)?.getTime() ?? Date.now();
        const identities = new Set(request.users.map((u) => u.id));
        const sessionIds = new Set(request.users.map((u) => u.sessionId));
        const leases = (board?.editorLeases ?? []) as {
          clientId: string;
          userId: string;
          expiresAt: Date;
        }[];
        const activeLeases = leases.filter(
          (l) => l.expiresAt instanceof Date && l.expiresAt.getTime() > serverNow,
        );
        const expiries = [
          ...guests.filter((g) => g.boardId === request.boardId && identities.has(g.userId)),
          ...sessions.filter((s) => sessionIds.has(s.family)),
          ...activeLeases,
        ].map((s) => s.expiresAt.getTime() - serverNow);
        // A timer-driven GET can hand off a turn without going through the
        // mutation middleware. The previous turn's cached authority cannot
        // be reused past its deadline, even if the board lease is still live.
        if (check.gamePolicy?.phase === 'running' && check.gamePolicy.endAt)
          expiries.push(check.gamePolicy.endAt - serverNow);
        const tokens = request.users.flatMap((u) => {
          const exp = (u as Identity & { exp?: number }).exp;
          return exp ? [exp * 1000 - Date.now()] : [];
        });
        request.resolve({
          check,
          deadline: started + Math.max(0, Math.min(15000, ...expiries, ...tokens)) - 50,
          editors: new Map(activeLeases.map((l) => [l.clientId, l.userId])),
          ownerNodeId: board?.ownerNodeId,
          ownerEpoch: board?.ownerEpoch,
        });
      }
    } catch (error) {
      for (const request of batch) request.reject(error);
    }
  }
}
