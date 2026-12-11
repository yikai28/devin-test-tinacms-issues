import { describe, expect, it, vi } from 'vitest';
import { GitHubProvider } from '../packages/tinacms-gitprovider-github/src/index';

const makeProvider = () => {
  const provider = new GitHubProvider({
    owner: 'org',
    repo: 'site',
    token: 'tok',
    branch: 'main',
  });
  const getContent = vi.fn();
  const createOrUpdateFileContents = vi.fn();
  const deleteFile = vi.fn();
  provider.octokit = {
    repos: { getContent, createOrUpdateFileContents, deleteFile },
  } as never;
  return { provider, getContent, createOrUpdateFileContents, deleteFile };
};

describe('GitHubProvider error handling', () => {
  it('treats 404 in onPut as a new file creation', async () => {
    const { provider, getContent, createOrUpdateFileContents } = makeProvider();
    getContent.mockRejectedValueOnce(
      Object.assign(new Error('Not Found'), { status: 404 })
    );

    await provider.onPut('content/post.md', '# Hello');

    expect(createOrUpdateFileContents).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'content/post.md', sha: undefined })
    );
  });

  it('rethrows non-404 errors in onPut instead of masking them', async () => {
    const { provider, getContent, createOrUpdateFileContents } = makeProvider();
    const rateLimitError = Object.assign(new Error('API rate limit exceeded'), {
      status: 403,
    });
    getContent.mockRejectedValueOnce(rateLimitError);

    await expect(provider.onPut('content/post.md', '# Hello')).rejects.toBe(
      rateLimitError
    );
    expect(createOrUpdateFileContents).not.toHaveBeenCalled();
  });

  it('throws a not-found error in onDelete when getContent returns 404', async () => {
    const { provider, getContent, deleteFile } = makeProvider();
    getContent.mockRejectedValueOnce(
      Object.assign(new Error('Not Found'), { status: 404 })
    );

    await expect(provider.onDelete('content/missing.md')).rejects.toThrow(
      'Could not find file content/missing.md in repo org/site'
    );
    expect(deleteFile).not.toHaveBeenCalled();
  });

  it('rethrows non-404 errors in onDelete instead of reporting file not found', async () => {
    const { provider, getContent, deleteFile } = makeProvider();
    const authError = Object.assign(new Error('Bad credentials'), {
      status: 401,
    });
    getContent.mockRejectedValueOnce(authError);

    await expect(provider.onDelete('content/post.md')).rejects.toBe(authError);
    expect(deleteFile).not.toHaveBeenCalled();
  });
});
