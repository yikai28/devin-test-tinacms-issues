import { S3Client } from '@aws-sdk/client-s3';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMediaHandler } from './handlers';

vi.mock('path', async (importOriginal) => {
  const { win32 } = await importOriginal<typeof import('node:path')>();
  return { ...win32, default: win32 };
});

const createRes = () => {
  const res: any = {};
  res.status = vi.fn(() => res);
  res.json = vi.fn(() => res);
  return res;
};

describe('listMedia on a Windows host', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds forward-slash prefixes and directories', async () => {
    const send = vi.spyOn(S3Client.prototype, 'send').mockResolvedValue({
      CommonPrefixes: [{ Prefix: 'media/vacation/beach/' }],
      Contents: [{ Key: 'media/vacation/sunset.jpg' }],
    } as never);
    const handler = createMediaHandler({
      config: {
        region: 'us-east-1',
        endpoint: 'https://nyc3.digitaloceanspaces.com',
        credentials: { accessKeyId: 'id', secretAccessKey: 'secret' },
      },
      bucket: 'bucket',
      mediaRoot: 'media',
      authorized: async () => true,
    });
    const res = createRes();

    await handler(
      { method: 'GET', query: { directory: 'vacation' } } as any,
      res
    );

    expect((send.mock.calls[0][0] as any).input.Prefix).toBe('media/vacation/');
    const { items } = res.json.mock.calls[0][0];
    expect(items).toEqual([
      expect.objectContaining({
        type: 'dir',
        filename: 'beach',
        directory: 'vacation',
      }),
      expect.objectContaining({
        filename: 'sunset.jpg',
        directory: 'vacation/',
      }),
    ]);
  });
});
