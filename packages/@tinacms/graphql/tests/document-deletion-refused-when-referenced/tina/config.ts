import { Schema } from '@tinacms/schema-tools';

export const schema: Schema = {
  collections: [
    {
      label: 'Author',
      name: 'author',
      path: 'authors',
      ui: { allowedActions: { deleteWhenReferenced: false } },
      fields: [
        { name: 'name', label: 'Name', type: 'string' },
        {
          name: 'mentor',
          label: 'Mentor',
          type: 'reference',
          collections: ['author'],
        },
      ],
    },
    {
      label: 'Post',
      name: 'post',
      path: 'posts',
      fields: [
        { name: 'title', label: 'Title', type: 'string' },
        {
          name: 'author',
          label: 'Author',
          type: 'reference',
          collections: ['author'],
        },
      ],
    },
    {
      label: 'Article',
      name: 'article',
      path: 'articles',
      format: 'mdx',
      fields: [
        { name: 'title', label: 'Title', type: 'string' },
        {
          name: 'body',
          label: 'Body',
          type: 'rich-text',
          isBody: true,
          templates: [
            {
              name: 'AuthorCard',
              label: 'Author Card',
              fields: [
                {
                  name: 'author',
                  label: 'Author',
                  type: 'reference',
                  collections: ['author'],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

export default { schema };
