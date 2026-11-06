export interface User {
  id: string;
  displayName: string;
  avatarColor: string;
}
export interface Board {
  id: string;
  title: string;
  role: 'owner' | 'editor' | 'viewer';
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}
let token = '';
let refreshing: Promise<User | null> | null = null;
export function setToken(value: string) {
  token = value;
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
export async function refresh(): Promise<User | null> {
  if (refreshing) return refreshing;
  const run = async () => {
    try {
      const response = await fetch('/api/v1/auth/refresh', {
        method: 'POST',
        credentials: 'include',
      });
      if (!response.ok) return null;
      const result = await response.json();
      token = result.accessToken;
      localStorage.setItem('syncteam-user', JSON.stringify(result.user));
      return result.user as User;
    } catch {
      return null;
    } finally {
      refreshing = null;
    }
  };
  refreshing = navigator.locks
    ? Promise.resolve(navigator.locks.request('syncteam-session-refresh', run))
    : run();
  return refreshing;
}
export async function api<T = any>(
  path: string,
  options: RequestInit = {},
  retry = true,
): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    ...options,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  if (response.status === 401 && retry && !path.startsWith('/auth/')) {
    if (await refresh()) return api<T>(path, options, false);
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new ApiError(
      response.status,
      data.error?.code ?? 'REQUEST_FAILED',
      data.error?.message ?? `Request failed (${response.status})`,
    );
  }
  return response.status === 204 ? (undefined as T) : response.json();
}
