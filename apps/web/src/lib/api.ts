/**
 * API client for the Express backend.
 * Handles JWT auth, token refresh, and base URL configuration.
 */

import { getServerUrl, resolveResponseImages } from './server';
import type { AuthTokens } from './types';

// ── Token storage (in-memory + localStorage for refresh) ──────────────────
let accessToken: string | null = null;

export function getAccessToken(): string | null {
  return accessToken;
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getRefreshToken(): string | null {
  return localStorage.getItem('pos_refresh_token');
}

export function setRefreshToken(token: string | null): void {
  if (token) {
    localStorage.setItem('pos_refresh_token', token);
  } else {
    localStorage.removeItem('pos_refresh_token');
  }
}

export function clearTokens(): void {
  accessToken = null;
  localStorage.removeItem('pos_refresh_token');
}

// ── Refresh logic ─────────────────────────────────────────────────────────
let refreshPromise: Promise<AuthTokens | null> | null = null;

export async function refreshSession(): Promise<AuthTokens | null> {
  const refresh = getRefreshToken();
  if (!refresh) return null;

  // Deduplicate concurrent refresh attempts
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    try {
      const res = await fetch(`${getServerUrl()}/api/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: refresh }),
      });

      if (!res.ok) {
        clearTokens();
        return null;
      }

      const { data } = await res.json();
      setAccessToken(data.accessToken);
      setRefreshToken(data.refreshToken);
      return data as AuthTokens;
    } catch {
      clearTokens();
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

// ── API Error class ───────────────────────────────────────────────────────
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public data?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

// ── Core fetch wrapper ────────────────────────────────────────────────────
interface FetchOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  noAuth?: boolean;
}

async function apiFetch<T = unknown>(
  path: string,
  options: FetchOptions = {},
): Promise<T> {
  const { body, noAuth, ...rest } = options;

  const headers: Record<string, string> = {
    ...(rest.headers as Record<string, string>),
  };

  // Set content-type for JSON bodies
  if (body !== undefined && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }

  // Attach JWT
  if (!noAuth && accessToken) {
    headers['Authorization'] = `Bearer ${accessToken}`;
  }

  const res = await fetch(`${getServerUrl()}${path}`, {
    ...rest,
    headers,
    body: body instanceof FormData
      ? (body as BodyInit)
      : body !== undefined
        ? JSON.stringify(body)
        : undefined,
  });

  // Handle 401 — try refresh
  if (res.status === 402) window.dispatchEvent(new Event('license:blocked'));
  if (res.status === 401 && !noAuth) {
    const session = await refreshSession();
    if (session) {
      headers['Authorization'] = `Bearer ${session.accessToken}`;
      const retry = await fetch(`${getServerUrl()}${path}`, {
        ...rest,
        headers,
        body: body instanceof FormData
          ? (body as BodyInit)
          : body !== undefined
            ? JSON.stringify(body)
            : undefined,
      });
      if (retry.ok) {
        const retryData = await retry.json();
        return resolveResponseImages(retryData.data ?? retryData) as T;
      }
    }
    // Refresh failed — fire a custom event so the app can navigate via React Router
    // instead of a hard reload (which would flash and lose in-memory state).
    clearTokens();
    window.dispatchEvent(new CustomEvent('auth:logout'));
    throw new ApiError(401, 'Session expired');
  }

  if (!res.ok) {
    let errorMessage = res.statusText;
    try {
      const errBody = await res.json();
      errorMessage = errBody.message || errBody.error || errorMessage;
    } catch { /* not JSON */ }
    throw new ApiError(res.status, errorMessage);
  }

  // Handle 204 No Content
  if (res.status === 204) return undefined as T;

  const json = await res.json();
  return resolveResponseImages(json.data ?? json) as T;
}

// ── Convenience methods ───────────────────────────────────────────────────
export const api = {
  get: <T = unknown>(path: string, opts?: FetchOptions) =>
    apiFetch<T>(path, { method: 'GET', ...opts }),

  post: <T = unknown>(path: string, body?: unknown, opts?: FetchOptions) =>
    apiFetch<T>(path, { method: 'POST', body, ...opts }),

  patch: <T = unknown>(path: string, body?: unknown, opts?: FetchOptions) =>
    apiFetch<T>(path, { method: 'PATCH', body, ...opts }),

  put: <T = unknown>(path: string, body?: unknown, opts?: FetchOptions) =>
    apiFetch<T>(path, { method: 'PUT', body, ...opts }),

  delete: <T = unknown>(path: string, opts?: FetchOptions) =>
    apiFetch<T>(path, { method: 'DELETE', ...opts }),
};

export default api;
