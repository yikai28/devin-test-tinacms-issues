import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  fromConnectionString,
  listBlobsByHierarchy,
  generateBlobSASQueryParameters,
} = vi.hoisted(() => {
  const listBlobsByHierarchy = vi.fn();
  const getBlockBlobClient = vi.fn((blobName: string) => ({
    url: `https://acct.blob.core.windows.net/media/${blobName}`,
    uploadData: vi.fn(),
    deleteIfExists: vi.fn(),
  }));
  const getContainerClient = vi.fn(() => ({
    getBlockBlobClient,
    listBlobsByHierarchy,
  }));
  const fromConnectionString = vi.fn(() => ({
    getContainerClient,
  }));
  const generateBlobSASQueryParameters = vi.fn(() => ({
    toString: () => 'sv=test&sig=abc',
  }));
  return {
    fromConnectionString,
    listBlobsByHierarchy,
    generateBlobSASQueryParameters,
  };
});

vi.mock(
  '../packages/next-tinacms-azure/node_modules/@azure/storage-blob',
  () => ({
    BlobServiceClient: { fromConnectionString },
    StorageSharedKeyCredential: vi.fn(),
    BlobSASPermissions: { parse: vi.fn(() => ({})) },
    generateBlobSASQueryParameters,
  })
);

vi.mock('../packages/next-tinacms-azure/node_modules/sharp', () => ({
  default: vi.fn(() => {
    const chain = {
      resize: vi.fn(() => chain),
      jpeg: vi.fn(() => chain),
      webp: vi.fn(() => chain),
      avif: vi.fn(() => chain),
      toBuffer: vi.fn(async () => Buffer.from('optimized')),
    };
    return chain;
  }),
}));

vi.mock('next/server', () => {
  class MockNextResponse {
    body: unknown;
    status: number;
    headers: Headers;
    constructor(
      body: unknown,
      init?: { status?: number; statusText?: string; headers?: HeadersInit }
    ) {
      this.body = body;
      this.status = init?.status ?? 200;
      this.headers = new Headers(init?.headers);
    }
    static json(body: unknown, init?: { status?: number }) {
      return new MockNextResponse(body, init);
    }
  }
  return { NextResponse: MockNextResponse };
});

import { createMediaDeliveryHandlers } from '../packages/next-tinacms-azure/src/delivery-handlers';
import { createMediaHandlers } from '../packages/next-tinacms-azure/src/handlers';

const config = {
  connectionString:
    'DefaultEndpointsProtocol=https;AccountName=acct;AccountKey=c2VjcmV0;',
  containerName: 'media',
  authorized: async () => true,
};

let fetchSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  fetchSpy = vi.spyOn(globalThis, 'fetch');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('next-tinacms-azure delivery handlers', () => {
  it('rejects path traversal with 400 before fetching from Azure', async () => {
    const handlers = createMediaDeliveryHandlers(config);
    const res = await handlers.GET(
      { url: 'https://example.com/media/x', headers: new Headers() } as never,
      { params: { path: ['..', '..', 'secret.txt'] } }
    );
    expect(res.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each(['0', '-50', '99999', '12.5', 'abc'])(
    'rejects invalid width=%s with 400',
    async (w) => {
      fetchSpy.mockResolvedValueOnce(
        new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { 'content-type': 'image/png' },
        })
      );
      const handlers = createMediaDeliveryHandlers(config);
      const res = await handlers.GET(
        {
          url: `https://example.com/media/photo.png?w=${w}`,
          headers: new Headers(),
        } as never,
        { params: { path: ['photo.png'] } }
      );
      expect(res.status).toBe(400);
    }
  );

  it('passes an AbortSignal timeout to fetch and sets X-Content-Type-Options: nosniff', async () => {
    fetchSpy.mockResolvedValueOnce(
      new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { 'content-type': 'application/pdf' },
      })
    );
    const handlers = createMediaDeliveryHandlers(config);
    const res = await handlers.GET(
      {
        url: 'https://example.com/media/doc.pdf',
        headers: new Headers(),
      } as never,
      { params: { path: ['doc.pdf'] } }
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    const fetchInit = fetchSpy.mock.calls[0]?.[1] as RequestInit | undefined;
    expect(fetchInit?.signal).toBeInstanceOf(AbortSignal);
  });
});

describe('next-tinacms-azure media handlers', () => {
  it('reuses BlobServiceClient across requests and sanitizes 500 errors', async () => {
    listBlobsByHierarchy.mockImplementationOnce(async function* () {
      yield { kind: 'blob', name: 'a.png' };
    });
    listBlobsByHierarchy.mockImplementationOnce(() => {
      throw new Error('sensitive azure connection details');
    });

    const handlers = createMediaHandlers(config);
    const makeReq = () =>
      ({
        nextUrl: new URL('https://example.com/api/media'),
      }) as never;

    const okRes = await handlers.GET(makeReq());
    expect(okRes.status).toBe(200);

    const errRes = await handlers.GET(makeReq());
    expect(errRes.status).toBe(500);
    expect((errRes as unknown as { body: unknown }).body).toEqual({
      error: 'Failed to list media',
    });
    expect(fromConnectionString).toHaveBeenCalledTimes(1);
  });

  it('returns a JSON 500 response when Azure client initialization throws', async () => {
    fromConnectionString.mockImplementationOnce(() => {
      throw new Error('Invalid connection string');
    });

    const handlers = createMediaHandlers({
      ...config,
      connectionString: 'invalid',
    });
    const res = await handlers.GET({
      nextUrl: new URL('https://example.com/api/media'),
    } as never);
    expect(res.status).toBe(500);
    expect((res as unknown as { body: unknown }).body).toEqual({
      error: 'Failed to list media',
    });
  });
});
