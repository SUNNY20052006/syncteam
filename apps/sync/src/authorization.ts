import type { Db } from 'mongodb';
import { HttpError, emailVerificationRequired, type Identity } from '@syncteam/server';
type Check = (user: Identity) => boolean;
type Request = {
  boardId: string;
  users: Identity[];
  resolve: (check: Check) => void;
  reject: (error: unknown) => void;
};
// Only requests queued before a read starts share that read. There is no TTL or reusable permission cache.
export class AuthorityBatcher {
  private pending: Request[] = [];
  private scheduled = false;
  constructor(
    private db: Db,
    private production: boolean,
  ) {}
  read(boardId: string, users: Identity[]): Promise<Check> {
    return new Promise((resolve, reject) => {
      this.pending.push({ boardId, users, resolve, reject });
      if (!this.scheduled) {
        this.scheduled = true;
        setImmediate(() => void this.flush());
      }
    });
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
    try {
      const [boardRows, members, guests, sessions] = await Promise.all([
        this.db
          .collection('boards')
          .find({ id: { $in: boards }, deleted: { $ne: true } })
          .project({ id: 1, archived: 1 })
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
              .project({ boardId: 1, userId: 1, role: 1 })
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
              .project({ family: 1 })
              .toArray()
          : Promise.resolve([]),
      ]);
      const byBoard = new Map(boardRows.map((b) => [b.id, b])),
        roles = new Map([...members, ...guests].map((m) => [`${m.boardId}:${m.userId}`, m.role])),
        active = new Set(sessions.map((s) => s.family));
      for (const request of batch) {
        const board = byBoard.get(request.boardId);
        request.resolve((user) => {
          if (!board || !roles.has(`${request.boardId}:${user.id}`))
            throw new HttpError(403, 'ACCESS_DENIED', 'Board access ended.');
          if (
            !user.guestBoardId &&
            (user.sessionId ? !active.has(user.sessionId) : this.production)
          )
            throw new HttpError(401, 'SESSION_EXPIRED', 'Session ended.');
          return roles.get(`${request.boardId}:${user.id}`) !== 'viewer' && !board.archived;
        });
      }
    } catch (error) {
      for (const request of batch) request.reject(error);
    }
  }
}
