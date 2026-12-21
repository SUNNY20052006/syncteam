export interface User {
  id: string;
  displayName: string;
  avatarColor: string;
  guestBoardId?: string;
  email?: string;
  emailVerified?: boolean;
}
export interface Board {
  id: string;
  title: string;
  role: 'owner' | 'editor' | 'viewer';
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  workspaceId?: string | null;
  cardColor?: string;
}
let token = '';
let guestBoard = '';
let refreshing: Promise<User | null> | null = null;
export function setToken(value: string) {
  token = value;
}
export function setGuestBoard(boardId: string) {
  guestBoard = boardId;
}
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
const temporary = (status: number) => status >= 500 || status === 408 || status === 429;
export function isUnavailable(error: unknown) {
  return error instanceof ApiError && temporary(error.status);
}
export function readCache<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}
async function request(url: string, options: RequestInit) {
  // Password work can queue on a CPU-limited host. Keep ordinary API deadlines short.
  const passwordRequest =
    /^\/api\/v1\/auth\/(?:register|login|verification\/confirm|password\/reset)$/.test(url);
  try {
    return await fetch(url, {
      signal: AbortSignal.timeout(passwordRequest ? 30000 : 8000),
      ...options,
    });
  } catch {
    throw new ApiError(
      503,
      'UNAVAILABLE',
      'Cannot reach SyncTeam. Try again when the connection returns.',
    );
  }
}
export async function refresh(): Promise<User | null> {
  if (refreshing) return refreshing;
  const run = async () => {
    try {
      const response = await request(
        guestBoard ? '/api/v1/guest/refresh' : '/api/v1/auth/refresh',
        {
          method: 'POST',
          credentials: 'include',
          ...(guestBoard
            ? {
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ boardId: guestBoard }),
              }
            : {}),
        },
      );
      if (!response.ok) {
        if (temporary(response.status))
          throw new ApiError(response.status, 'UNAVAILABLE', 'The session service is unavailable.');
        token = '';
        return null;
      }
      const result = await response.json().catch(() => {
        throw new ApiError(
          503,
          'UNAVAILABLE',
          'The session service did not return a valid response.',
        );
      });
      token = result.accessToken;
      if (!guestBoard) localStorage.setItem('syncteam-user', JSON.stringify(result.user));
      return result.user as User;
    } finally {
      refreshing = null;
    }
  };
  refreshing = navigator.locks
    ? Promise.resolve(
        navigator.locks.request(
          guestBoard ? `syncteam-guest:${guestBoard}` : 'syncteam-session-refresh',
          run,
        ),
      )
    : run();
  return refreshing;
}
async function authorized(
  path: string,
  options: RequestInit = {},
  retry = true,
): Promise<Response> {
  const response = await request(`/api/v1${path}`, {
    ...options,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  if (
    response.status === 401 &&
    retry &&
    !path.startsWith('/auth/') &&
    !path.startsWith('/guest/')
  ) {
    if (await refresh()) return authorized(path, options, false);
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new ApiError(
      response.status,
      data.error?.code ?? 'REQUEST_FAILED',
      data.error?.message ?? `Request failed (${response.status})`,
    );
  }
  return response;
}
export async function api<T = any>(
  path: string,
  options: RequestInit = {},
  retry = true,
): Promise<T> {
  const response = await authorized(path, options, retry);
  return response.status === 204 ? (undefined as T) : response.json();
}
export async function apiBlob(path: string) {
  return (await authorized(path)).blob();
}
