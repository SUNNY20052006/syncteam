import { ErrorNotice } from './form-controls';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { api, readCache, type User } from './api';
import { queueAction, flushActions, useOfflineActions } from './offline-actions';
import type { Point } from './canvas-viewport';
import type { Collaboration } from './collaboration';

export type CanvasComment = Point & {
  id: string;
  text: string;
  author: string;
  userId: string;
  createdAt: string;
};

export function useCanvasComments(
  boardId: string,
  ready: boolean,
  user: User,
  collab: Collaboration,
) {
  const key = `syncteam-comments:${user.id}:${boardId}`;
  const [comments, setComments] = useState<CanvasComment[]>(
    () => readCache<CanvasComment[]>(key) ?? [],
  );
  const { actions } = useOfflineActions(user.id, boardId);
  const version = useRef(0);
  useEffect(() => {
    if (!ready) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      const requestedVersion = version.current;
      try {
        const data = await api<{ comments: CanvasComment[] }>(`/boards/${boardId}/comments`);
        if (active && version.current === requestedVersion) {
          setComments(data.comments);
          try {
            localStorage.setItem(key, JSON.stringify(data.comments));
          } catch {
            /* IndexedDB still retains queued operations. */
          }
        }
      } catch {
        /* Keep already loaded comments during a temporary disconnect. */
      }
      // WebSocket invalidation is the normal delivery path. Retry a failed read
      // and retain a slow safety refresh for a proxy/network interruption.
      if (active) timer = setTimeout(load, 30000);
    }
    void load();
    const update = () => {
      version.current++;
      clearTimeout(timer);
      void load();
    };
    window.addEventListener('syncteam-offline-actions', update);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener('syncteam-offline-actions', update);
    };
  }, [boardId, ready, collab.commentsVersion]);
  async function add(point: Point, text: string) {
    const comment = {
      ...point,
      text: text.trim(),
      id: crypto.randomUUID(),
      author: user.displayName,
      userId: user.id,
      createdAt: new Date().toISOString(),
    };
    await queueAction(user.id, { id: comment.id, boardId, kind: 'comment-add', body: comment });
    version.current++;
    setComments((prev) =>
      prev.some((item) => item.id === comment.id) ? prev : [...prev, comment],
    );
    void flushActions(user.id);
    return comment;
  }
  async function remove(id: string) {
    await queueAction(user.id, {
      id: crypto.randomUUID(),
      boardId,
      kind: 'comment-delete',
      body: { id },
    });
    version.current++;
    setComments((prev) => prev.filter((item) => item.id !== id));
    void flushActions(user.id);
  }
  const merged = new Map(comments.map((c) => [c.id, c]));
  for (const action of actions) {
    if (action.kind === 'comment-add') merged.set(action.body.id, action.body);
    if (action.kind === 'comment-delete') merged.delete(action.body.id);
  }
  return { comments: [...merged.values()], add, remove };
}

export function CanvasCommentPanel({
  comment,
  draft,
  canDelete,
  add,
  remove,
  close,
}: {
  comment?: CanvasComment;
  draft?: Point;
  canDelete: boolean;
  add: (point: Point, text: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  close: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function perform(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save the comment.');
    } finally {
      setBusy(false);
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = String(new FormData(event.currentTarget).get('text') ?? '').trim();
    if (draft && text) void perform(() => add(draft, text));
  }
  return (
    <aside className="canvas-comment floating-panel" aria-label="Canvas comment">
      <header>
        <strong>{draft ? 'New comment' : (comment?.author ?? 'Comment')}</strong>
        <button className="icon-button" aria-label="Close comment" onClick={close}>
          <X size={16} />
        </button>
      </header>
      <ErrorNotice>{error}</ErrorNotice>
      {draft ? (
        <form onSubmit={submit}>
          <label>
            Comment text
            <textarea name="text" maxLength={1000} required autoFocus />
          </label>
          <button className="button primary" disabled={busy}>
            Post comment
          </button>
        </form>
      ) : comment ? (
        <>
          <p>{comment.text}</p>
          {canDelete && (
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => void perform(() => remove(comment.id))}
            >
              Delete comment
            </button>
          )}
        </>
      ) : (
        <p>This comment is no longer available.</p>
      )}
    </aside>
  );
}
