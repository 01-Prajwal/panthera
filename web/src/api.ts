// Types and enums are shared with the server so the two cannot drift apart.
import type { Asset, Reading } from '../../server/src/types';

export type { Asset, Reading };
export type { AssetType, Status } from '../../server/src/types';
export { ASSET_TYPES, STATUSES } from '../../server/src/types';

export interface User {
  username: string;
  role: 'viewer' | 'operator';
}

export interface RuleInfo {
  id: string;
  description?: string;
  metric: 'fuelPct' | 'daysSinceService' | 'faultCount';
  status: 'Warning' | 'Critical';
}

export interface AuditEntry {
  id: number;
  at: string;
  actor: string;
  action: string;
  entityId: string | null;
  before: Partial<Asset> | null;
  after: Partial<Asset> | null;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

// shortcut: token in sessionStorage is readable by any XSS; move to an HttpOnly cookie + CSRF token for production.
const TOKEN_KEY = 'token';
export const getToken = () => sessionStorage.getItem(TOKEN_KEY);

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) sessionStorage.removeItem(TOKEN_KEY);
    const detail = data.issues?.map((i: { path: string[]; message: string }) => `${i.path.join('.')}: ${i.message}`);
    throw new ApiError(res.status, detail?.join('; ') || data.error || res.statusText);
  }
  return data as T;
}

export const api = {
  async login(username: string, password: string): Promise<User> {
    const { token, user } = await request<{ token: string; user: User }>('POST', '/auth/login', { username, password });
    sessionStorage.setItem(TOKEN_KEY, token);
    return user;
  },
  async logout() {
    await request('POST', '/auth/logout').catch(() => undefined);
    sessionStorage.removeItem(TOKEN_KEY);
  },
  me: () => request<User>('GET', '/me'),
  assets: () => request<Asset[]>('GET', '/assets'),
  create: (reading: Reading) => request<Asset>('POST', '/assets', reading),
  update: ({ id, ...body }: Reading) => request<Asset>('PUT', `/assets/${encodeURIComponent(id)}`, body),
  rules: () => request<RuleInfo[]>('GET', '/rules'),
  audit: () => request<AuditEntry[]>('GET', '/audit?limit=200'),
};
