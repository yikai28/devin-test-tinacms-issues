import { expect, it } from 'vitest';
import { setupMutation } from '../util';
import config from './tina/config';

const deleteAuthor = (relativePath: string) => `
  mutation {
    deleteDocument(collection: "author", relativePath: "${relativePath}") {
      __typename
    }
  }
`;

it('refuses to delete an author referenced by two posts', async () => {
  const { query, bridge } = await setupMutation(__dirname, config);

  const result = await query({ query: deleteAuthor('bob.md'), variables: {} });

  expect(result.errors?.[0]?.message).toBe(
    'Unable to delete document, bob.md has references from 2 documents. Remove those references before deleting it.'
  );
  expect(bridge.getDeletes()).toEqual([]);
  expect(bridge.getWrites().size).toBe(0);
});

it('refuses to delete an author referenced inside rich text', async () => {
  const { query, bridge } = await setupMutation(__dirname, config);

  const result = await query({
    query: deleteAuthor('alice.md'),
    variables: {},
  });

  expect(result.errors?.[0]?.message).toContain(
    'alice.md has references from 1 document.'
  );
  expect(bridge.getDeletes()).toEqual([]);
  expect(bridge.getWrites().size).toBe(0);
});

it('deletes an unreferenced author', async () => {
  const { query, bridge } = await setupMutation(__dirname, config);

  const result = await query({
    query: deleteAuthor('carol.md'),
    variables: {},
  });

  expect(result.errors).toBeUndefined();
  expect(bridge.getDeletes()).toEqual(['authors/carol.md']);
});

it('deletes an author whose only reference is to itself', async () => {
  const { query, bridge } = await setupMutation(__dirname, config);

  const result = await query({
    query: deleteAuthor('dave.md'),
    variables: {},
  });

  expect(result.errors).toBeUndefined();
  expect(bridge.getDeletes()).toEqual(['authors/dave.md']);
});
