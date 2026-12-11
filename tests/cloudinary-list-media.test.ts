import fs from 'node:fs';
import { PassThrough } from 'node:stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// escapeSearchValue is unit-tested in cloudinary-search-expression.test.ts;
// these guard the wiring that carries a directory into the Search API.
const { search, api, uploader } = vi.hoisted(() => {
  const stub: Record<string, unknown> = {};
  Object.assign(stub, {
    expression: vi.fn(() => stub),
    max_results: vi.fn(() => stub),
    next_cursor: vi.fn(() => stub),
    execute: vi.fn(async () => ({ resources: [], next_cursor: undefined })),
  });
  return {
    search: stub,
    api: {
      root_folders: vi.fn(async () => ({ folders: [] })),
      sub_folders: vi.fn(async () => ({ folders: [] })),
    },
    uploader: {
      upload: vi.fn(async () => ({ public_id: 'photo.png' })),
    },
  };
});

// Mock via the path handlers.ts resolves, not the bare specifier: pnpm nests
// cloudinary under the package, so the two ids differ and the mock would miss.
vi.mock('../packages/next-tinacms-cloudinary/node_modules/cloudinary', () => ({
  v2: { config: vi.fn(), search, api, uploader },
}));

import { createMediaHandler } from '../packages/next-tinacms-cloudinary/src/handlers';

const handler = createMediaHandler({
  cloud_name: 'test-cloud',
  api_key: 'test-key',
  api_secret: 'test-secret',
  authorized: async () => true,
});

// filesOnly short-circuits before the folders API, so only search needs a stub.
const list = async (directory: unknown) => {
  const res: Record<string, unknown> = {};
  Object.assign(res, {
    status: vi.fn(() => res),
    json: vi.fn(() => res),
    end: vi.fn(() => res),
  });
  await handler(
    { method: 'GET', query: { directory, filesOnly: 'true' } } as never,
    res as never
  );
  return res;
};

const expression = () => search.expression as ReturnType<typeof vi.fn>;
const lastExpression = () => expression().mock.calls.at(-1)?.[0];

describe('listMedia search expression', () => {
  beforeEach(() => vi.clearAllMocks());

  it('passes an ordinary directory through unchanged', async () => {
    await list('photos/2026');
    expect(lastExpression()).toBe('folder="photos/2026"');
  });

  it('escapes the directory rather than interpolating it raw', async () => {
    await list('uploads" OR public_id="*');
    expect(lastExpression()).toBe('folder="uploads\\" OR public_id=\\"\\*"');
  });

  it('narrows a repeated directory param to its first value', async () => {
    await list(['photos', 'other']);
    expect(lastExpression()).toBe('folder="photos"');
  });

  it('lists the root without consulting the escaper', async () => {
    await list(undefined);
    expect(lastExpression()).toBe('folder=""');
  });

  it('rejects a traversing directory before it reaches the Search API', async () => {
    const res = await list('../../etc');
    expect(expression()).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('lists root and sub-folders without mutating cloudinary.api', async () => {
    const res1: Record<string, unknown> = {};
    Object.assign(res1, {
      status: vi.fn(() => res1),
      json: vi.fn(() => res1),
      end: vi.fn(() => res1),
    });
    await handler({ method: 'GET', query: {} } as never, res1 as never);
    expect(api.root_folders).toHaveBeenCalledTimes(1);
    expect('folders' in api).toBe(false);

    const res2: Record<string, unknown> = {};
    Object.assign(res2, {
      status: vi.fn(() => res2),
      json: vi.fn(() => res2),
      end: vi.fn(() => res2),
    });
    await handler(
      { method: 'GET', query: { directory: 'photos' } } as never,
      res2 as never
    );
    expect(api.sub_folders).toHaveBeenCalledWith('photos');
    expect('folders' in api).toBe(false);
  });
});

describe('cloudinary uploadMedia cleanup and error handling', () => {
  beforeEach(() => vi.clearAllMocks());

  const boundary = 'tina-cloudinary-boundary';
  const sendUpload = async (filename: string, contentType: string) => {
    const body = Buffer.from(
      [
        `--${boundary}`,
        'Content-Disposition: form-data; name="directory"',
        '',
        '',
        `--${boundary}`,
        `Content-Disposition: form-data; name="file"; filename="${filename}"`,
        `Content-Type: ${contentType}`,
        '',
        'binarydata',
        `--${boundary}--`,
        '',
      ].join('\r\n')
    );
    const req = Object.assign(new PassThrough(), {
      method: 'POST',
      query: {},
      headers: {
        'content-type': `multipart/form-data; boundary=${boundary}`,
        'content-length': String(body.length),
      },
    });
    req.end(body);
    const res: Record<string, any> = { statusCode: 200 };
    Object.assign(res, {
      status: vi.fn((code: number) => {
        res.statusCode = code;
        return res;
      }),
      json: vi.fn((json: unknown) => {
        res.body = json;
        return res;
      }),
      end: vi.fn(() => res),
    });
    await handler(req as never, res as never);
    return res;
  };

  it('cleans up temp dir after successful upload', async () => {
    const rmSpy = vi.spyOn(fs.promises, 'rm');
    const res = await sendUpload('photo.png', 'image/png');
    expect(res.statusCode).toBe(200);
    expect(rmSpy).toHaveBeenCalledTimes(1);
    expect(fs.existsSync(String(rmSpy.mock.calls[0][0]))).toBe(false);
  });

  it('isolates overlapping same-named uploads in separate temp directories', async () => {
    const seenPaths: string[] = [];
    let releaseFirst!: () => void;
    const firstDone = new Promise<void>((r) => {
      releaseFirst = r;
    });
    uploader.upload
      .mockImplementationOnce(async (filePath: string) => {
        seenPaths.push(filePath);
        await firstDone;
        expect(fs.existsSync(filePath)).toBe(true);
        return { public_id: 'a/photo.png' };
      })
      .mockImplementationOnce(async (filePath: string) => {
        seenPaths.push(filePath);
        releaseFirst();
        expect(fs.existsSync(filePath)).toBe(true);
        return { public_id: 'b/photo.png' };
      });

    const [res1, res2] = await Promise.all([
      sendUpload('photo.png', 'image/png'),
      sendUpload('photo.png', 'image/png'),
    ]);
    expect(res1.statusCode).toBe(200);
    expect(res2.statusCode).toBe(200);
    expect(seenPaths).toHaveLength(2);
    expect(seenPaths[0]).not.toBe(seenPaths[1]);
  });

  it('cleans up temp dir and defaults to 500 when uploader rejects without http_code', async () => {
    const rmSpy = vi.spyOn(fs.promises, 'rm');
    uploader.upload.mockRejectedValueOnce(new Error('network timeout'));
    const res = await sendUpload('photo.png', 'image/png');
    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ message: 'network timeout' });
    expect(rmSpy).toHaveBeenCalledTimes(1);
    expect(fs.existsSync(String(rmSpy.mock.calls[0][0]))).toBe(false);
  });
});
