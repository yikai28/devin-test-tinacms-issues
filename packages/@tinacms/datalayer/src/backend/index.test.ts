import type { IncomingMessage, ServerResponse } from 'http';
import { LocalBackendAuthProvider, TinaNodeBackend } from './index';

const makeReq = (overrides: Record<string, unknown> = {}) =>
  ({
    url: '/api/tina/gql',
    method: 'POST',
    headers: { host: 'localhost' },
    ...overrides,
  }) as unknown as IncomingMessage;

const makeRes = () => {
  const res = {
    statusCode: 0,
    headers: {} as Record<string, string>,
    chunks: [] as string[],
    ended: false,
    setHeader: jest.fn((name: string, value: string) => {
      res.headers[name.toLowerCase()] = value;
    }),
    write: jest.fn((chunk: string) => {
      res.chunks.push(chunk);
      return true;
    }),
    end: jest.fn(() => {
      res.ended = true;
    }),
  };
  return res;
};

const call = async (
  req: IncomingMessage,
  request: jest.Mock = jest.fn().mockResolvedValue({ data: { ok: true } })
) => {
  const handler = TinaNodeBackend({
    authProvider: LocalBackendAuthProvider(),
    databaseClient: { request },
  });
  const res = makeRes();
  await handler(req, res as unknown as ServerResponse);
  const body = res.chunks.length ? JSON.parse(res.chunks.join('')) : undefined;
  return { res, body, request };
};

describe('TinaNodeBackend /gql route', () => {
  const query = '{ collections { name } }';

  it('defaults variables to {} when the key is omitted', async () => {
    const { res, body, request } = await call(makeReq({ body: { query } }));
    expect(res.statusCode).toBe(200);
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({ query, variables: {} })
    );
    expect(body).toEqual({ data: { ok: true } });
    expect(res.headers['content-type']).toBe('application/json');
    expect(res.ended).toBe(true);
  });

  it('defaults variables to {} when variables is null', async () => {
    const { res, request } = await call(
      makeReq({ body: { query, variables: null } })
    );
    expect(res.statusCode).toBe(200);
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({ query, variables: {} })
    );
  });

  it('returns 400 "no query" when query is missing', async () => {
    const { res, body, request } = await call(
      makeReq({ body: { variables: {} } })
    );
    expect(res.statusCode).toBe(400);
    expect(body).toEqual({ error: 'no query' });
    expect(request).not.toHaveBeenCalled();
    expect(res.headers['content-type']).toBe('application/json');
    expect(res.ended).toBe(true);
  });

  it('returns 400 "no body" when body is missing', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const { res, body } = await call(makeReq());
    expect(res.statusCode).toBe(400);
    expect(body).toEqual({ error: 'no body' });
    expect(res.headers['content-type']).toBe('application/json');
    expect(res.ended).toBe(true);
  });

  it('returns 405 for non-POST requests', async () => {
    const { res, request } = await call(
      makeReq({ method: 'GET', body: { query } })
    );
    expect(res.statusCode).toBe(405);
    expect(request).not.toHaveBeenCalled();
    expect(res.headers['content-type']).toBe('application/json');
    expect(res.ended).toBe(true);
  });

  it('returns 500 with a GraphQL errors body and ends the response when request rejects', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const { res, body } = await call(
      makeReq({ body: { query, variables: {} } }),
      jest
        .fn()
        .mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.5:27017'))
    );
    expect(res.statusCode).toBe(500);
    expect(body).toEqual({ errors: [{ message: 'Internal server error' }] });
    expect(res.headers['content-type']).toBe('application/json');
    expect(res.ended).toBe(true);
  });

  it('forwards provided variables and session user unchanged', async () => {
    const user = { sub: 'abc' };
    const variables = { relativePath: 'hello.md' };
    const { res, request } = await call(
      makeReq({ body: { query, variables }, session: { user } })
    );
    expect(res.statusCode).toBe(200);
    expect(request).toHaveBeenCalledWith({ query, variables, user });
  });
});
