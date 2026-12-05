import { ErrorNotice, FormField } from './form-controls';
import { useEffect, useState, type FormEvent } from 'react';
import { api, refresh, setGuestBoard, setToken, type User } from './api';
import { Editor } from './Editor';
import { Logo } from './Logo';

export function Guest() {
  const boardId = location.pathname.split('/')[2];
  const token = location.hash.slice(1);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(!!boardId);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!boardId) return;
    setGuestBoard(boardId);
    void refresh()
      .then((session) => {
        if (session) setUser(session);
        else setError('Your guest session ended. Open your guest link to join again.');
      })
      .catch((error) => setError(error.message))
      .finally(() => setLoading(false));
  }, [boardId]);
  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const displayName = new FormData(event.currentTarget).get('displayName');
    setLoading(true);
    setError('');
    try {
      const { user, accessToken } = await api<{ user: User; accessToken: string }>(
        '/guest/join',
        {
          method: 'POST',
          body: JSON.stringify({ token, displayName }),
        },
        false,
      );
      if (!user.guestBoardId) throw new Error('Guest access is unavailable.');
      setGuestBoard(user.guestBoardId);
      setToken(accessToken);
      history.replaceState(null, '', `/guest/${user.guestBoardId}`);
      setUser(user);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not join this canvas.');
    } finally {
      setLoading(false);
    }
  }
  if (user?.guestBoardId)
    return <Editor boardId={user.guestBoardId} user={user} onBack={() => location.assign('/')} />;
  return (
    <main className="admin-page">
      <header className="admin-header">
        <Logo />
        <a href="/">Back to SyncTeam</a>
      </header>
      <section className="admin-card admin-auth">
        <h1>Join as a guest</h1>
        <p>Use your display name to view this canvas live.</p>
        <ErrorNotice>{error}</ErrorNotice>
        {loading && <p role="status">Opening canvas…</p>}
        {!boardId && token && (
          <form onSubmit={join}>
            <FormField label="Your display name" name="displayName" maxLength={60} required />
            <button className="button primary" disabled={loading}>
              View canvas
            </button>
          </form>
        )}
        {!boardId && !token && <p>Open the full guest link to join.</p>}
      </section>
    </main>
  );
}
