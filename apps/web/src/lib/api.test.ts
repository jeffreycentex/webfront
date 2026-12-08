import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError, apiFetch, setCsrfRefreshHandler, setCsrfToken } from './api';

function res(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
const csrfFailed = () =>
  res(403, { error: { code: 'csrf_failed', message: 'CSRF token rejected' } });

afterEach(() => {
  vi.unstubAllGlobals();
  setCsrfToken(null);
});

describe('apiFetch CSRF recovery', () => {
  it('refreshes the session and retries once when a mutation gets csrf_failed', async () => {
    setCsrfToken(null);
    const seen: (string | null)[] = [];
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const token = (init.headers as Record<string, string>)['x-csrf-token'] ?? null;
      seen.push(token);
      return token === 'fresh' ? res(200, { ok: true }) : csrfFailed();
    });
    vi.stubGlobal('fetch', fetchMock);
    const off = setCsrfRefreshHandler(async () => setCsrfToken('fresh'));
    await expect(apiFetch('/api/sync/push', { method: 'POST', body: {} })).resolves.toEqual({
      ok: true,
    });
    expect(seen).toEqual([null, 'fresh']);
    off();
  });

  it('does not retry auth routes, or when the refresh brings no token', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => csrfFailed()),
    );
    const refresh = vi.fn(async () => undefined);
    const off = setCsrfRefreshHandler(refresh);
    await expect(
      apiFetch('/api/auth/password', { method: 'POST', body: {} }),
    ).rejects.toBeInstanceOf(ApiRequestError);
    expect(refresh).not.toHaveBeenCalled();
    await expect(apiFetch('/api/sync/push', { method: 'POST', body: {} })).rejects.toMatchObject({
      code: 'csrf_failed',
    });
    expect(refresh).toHaveBeenCalledTimes(1);
    off();
  });
});
