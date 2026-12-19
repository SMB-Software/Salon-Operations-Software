import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSessionStore } from '@/stores/session-store';
import { jsonResponse, sampleMe } from '@/test/render';
import { api, ApiError, refreshSession } from './api-client';

const fetchMock = vi.fn<typeof fetch>();
const auth = (token: string) => ({ data: { accessToken: token, expiresIn: 900, me: sampleMe } });
const authHeader = (call: number) =>
  (fetchMock.mock.calls[call]?.[1]?.headers as Record<string, string>).Authorization;

describe('api client', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    useSessionStore.setState({
      status: 'authenticated',
      accessToken: 'old',
      me: sampleMe,
      branchId: null,
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('sends the access token and unwraps the envelope', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { data: { ok: true } }));
    await expect(api.get('/x')).resolves.toEqual({ ok: true });
    expect(authHeader(0)).toBe('Bearer old');
  });

  it('refreshes once on 401 and retries with the new token', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'x' } }))
      .mockResolvedValueOnce(jsonResponse(200, auth('new')))
      .mockResolvedValueOnce(jsonResponse(200, { data: 42 }));

    await expect(api.get('/x')).resolves.toBe(42);
    expect(String(fetchMock.mock.calls[1]![0])).toMatch(/\/auth\/refresh$/);
    expect(authHeader(2)).toBe('Bearer new');
    expect(useSessionStore.getState().accessToken).toBe('new');
  });

  it('shares one refresh between concurrent 401s', async () => {
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh')) return jsonResponse(200, auth('new'));
      const token = (init?.headers as Record<string, string>).Authorization;
      return token === 'Bearer new'
        ? jsonResponse(200, { data: url })
        : jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'x' } });
    });

    await Promise.all([api.get('/a'), api.get('/b'), api.get('/c')]);
    const refreshes = fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/auth/refresh'));
    expect(refreshes).toHaveLength(1);
  });

  it('signs out locally when the refresh cookie is rejected', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'x' } }))
      .mockResolvedValueOnce(jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'x' } }));

    await expect(api.get('/x')).rejects.toBeInstanceOf(ApiError);
    expect(useSessionStore.getState()).toMatchObject({ status: 'anonymous', accessToken: null });
  });

  it('keeps the session when the server is unreachable', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(refreshSession()).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    expect(useSessionStore.getState().status).toBe('authenticated');
  });

  it('exposes the business-rule reason', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(422, {
        error: {
          code: 'BUSINESS_RULE_VIOLATION',
          message: 'Keep one owner',
          details: { _reason: ['LAST_OWNER'] },
        },
      }),
    );
    await expect(api.delete('/users/1')).rejects.toMatchObject({ reason: 'LAST_OWNER' });
  });
});
