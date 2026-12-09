import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchWithRetry, isMutation, parseRetryAfter } from './retry';

const response = (status: number, headers: Record<string, string> = {}) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(headers),
  }) as Response;

const stubFetch = (...responses: Response[]) => {
  const fetchMock = vi.fn();
  for (const res of responses) fetchMock.mockResolvedValueOnce(res);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchWithRetry', () => {
  it.each([429, 503])(
    'retries a %i and returns the next success',
    async (status) => {
      const fetchMock = stubFetch(response(status), response(200));
      const sleep = vi.fn().mockResolvedValue(undefined);

      const res = await fetchWithRetry('/graphql', {}, { sleep });

      expect(res.status).toBe(200);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    }
  );

  it('backs off exponentially and returns the last error response', async () => {
    const fetchMock = stubFetch(response(503), response(503), response(503));
    const sleep = vi.fn().mockResolvedValue(undefined);

    const res = await fetchWithRetry(
      '/graphql',
      {},
      { sleep, baseDelayMs: 100 }
    );

    expect(res.status).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([100, 200]);
  });

  it.each([400, 401, 500])('does not retry a %i', async (status) => {
    const fetchMock = stubFetch(response(status));
    const sleep = vi.fn();

    const res = await fetchWithRetry('/graphql', {}, { sleep });

    expect(res.status).toBe(status);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('only retries the statuses in retryOn', async () => {
    const fetchMock = stubFetch(response(503));

    const res = await fetchWithRetry('/graphql', {}, { retryOn: [429] });

    expect(res.status).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('waits for Retry-After', async () => {
    stubFetch(response(429, { 'Retry-After': '2' }), response(200));
    const sleep = vi.fn().mockResolvedValue(undefined);

    await fetchWithRetry('/graphql', {}, { sleep });

    expect(sleep).toHaveBeenCalledWith(2000);
  });

  it('gives up when Retry-After exceeds the total wait cap', async () => {
    const fetchMock = stubFetch(response(429, { 'Retry-After': '60' }));
    const sleep = vi.fn();

    const res = await fetchWithRetry('/graphql', {}, { sleep });

    expect(res.status).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });
});

describe('parseRetryAfter', () => {
  it('reads delta-seconds and HTTP dates', () => {
    vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z') });
    expect(parseRetryAfter('3')).toBe(3000);
    expect(parseRetryAfter('Thu, 01 Jan 2026 00:00:05 GMT')).toBe(5000);
    expect(parseRetryAfter('soon')).toBeUndefined();
    vi.useRealTimers();
  });
});

describe('isMutation', () => {
  it('detects mutations behind comments and whitespace', () => {
    expect(isMutation('#graphql\n  mutation Save { save }')).toBe(true);
    expect(
      isMutation('fragment F on Doc { id }\nmutation Save { save { ...F } }')
    ).toBe(true);
    expect(isMutation(', mutation Save { save }')).toBe(true);
    expect(isMutation('query Get { get }')).toBe(false);
    expect(isMutation('query Get { mutationCount }')).toBe(false);
    expect(isMutation('{ get }')).toBe(false);
  });
});
