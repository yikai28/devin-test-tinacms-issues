import type { RichTextField } from '@tinacms/schema-tools';
import { describe, expect, it } from 'vitest';
import { parseMDX } from './parse';
import type * as Plate from './parse/plate';
import { serializeMDX } from './stringify';

const passthrough = (value: string) => value;

const markdownField: RichTextField = {
  name: 'body',
  type: 'rich-text',
  parser: { type: 'markdown' },
};

const mdxField: RichTextField = {
  name: 'body',
  type: 'rich-text',
};

const BARE = {
  url: { source: 'https://example.com\n', escaped: 'https\\://example.com\n' },
  www: { source: 'www.example.com\n', escaped: 'www\\.example.com\n' },
  email: { source: 'foo@example.com\n', escaped: 'foo\\@example.com\n' },
};

const unlink = (node: Plate.RootElement): Plate.RootElement => {
  const strip = (child: any): any =>
    child.type === 'a'
      ? child.children
      : child.children
        ? { ...child, children: child.children.flatMap(strip) }
        : child;
  return { ...node, children: node.children.map(strip) };
};

const firstParagraph = (tree: Plate.RootElement) =>
  tree.children[0] as Plate.ParagraphElement;

describe.each([
  ['markdown', markdownField],
  ['mdx', mdxField],
])('%s parser, unlinking an autolink literal', (_name, field) => {
  const parse = (value: string) => parseMDX(value, field, passthrough);
  const serialize = (tree: Plate.RootElement) =>
    serializeMDX(tree, field, passthrough) as string;

  it.each(Object.entries(BARE))(
    'loads a bare %s as a link',
    (_label, { source }) => {
      expect(firstParagraph(parse(source)).children[0]).toMatchObject({
        type: 'a',
      });
    }
  );

  it.each(Object.entries(BARE))(
    'keeps an unlinked %s as plain text after save and reload',
    (_label, { source, escaped }) => {
      const written = serialize(unlink(parse(source)));
      expect(written).toBe(escaped);
      expect(firstParagraph(parse(written)).children).toEqual([
        { type: 'text', text: source.trim() },
      ]);
    }
  );

  it.each(Object.entries(BARE))(
    'round-trips an unlinked %s to a fixed point',
    (_label, { escaped }) => {
      const reloaded = parse(escaped);
      expect(serialize(reloaded)).toBe(escaped);
      expect(firstParagraph(parse(serialize(reloaded))).children).toEqual([
        { type: 'text', text: escaped.replace('\\', '').trim() },
      ]);
    }
  );

  it('keeps an unescaped URL in running text as a link', () => {
    expect(
      firstParagraph(parse('see https://example.com today\n')).children
    ).toMatchObject([
      { type: 'text', text: 'see ' },
      { type: 'a', url: 'https://example.com' },
      { type: 'text', text: ' today' },
    ]);
  });

  it.each([
    ['"www.example.com"', 'www.example.com'],
    ["'www.example.com'", 'www.example.com'],
    ['\\[https://example.com]', 'https://example.com'],
    ['\\[foo@example.com]', 'foo@example.com'],
    ['a/www.example.com', 'www.example.com'],
    ['foo\\@example.com and https://example.com', 'https://example.com'],
    ['"www.example.com"\\.', 'www.example.com'],
  ])('keeps %s auto-linked', (source, linked) => {
    expect(firstParagraph(parse(`${source}\n`)).children).toContainEqual(
      expect.objectContaining({
        type: 'a',
        children: [{ type: 'text', text: linked }],
      })
    );
  });

  it.each([
    '"www\\.example.com"',
    '\\[https\\://example.com]',
    '\\[foo\\@example.com]',
    'https\\://www.example.com',
    'foo\\.bar@example.com',
  ])('keeps escaped %s as plain text', (source) => {
    expect(firstParagraph(parse(`${source}\n`)).children).toEqual([
      { type: 'text', text: source.replace(/\\/g, '') },
    ]);
  });

  it('loads an ordinary markdown link as a link', () => {
    expect(
      firstParagraph(parse('[text](https://example.com)\n')).children
    ).toEqual([
      {
        type: 'a',
        url: 'https://example.com',
        title: null,
        children: [{ type: 'text', text: 'text' }],
      },
    ]);
  });
});

describe('markdown parser, explicit autolinks', () => {
  it('loads <https://…> as a link', () => {
    const tree = parseMDX(
      '<https://example.com>\n',
      markdownField,
      passthrough
    );
    expect(firstParagraph(tree).children).toMatchObject([
      { type: 'a', url: 'https://example.com' },
    ]);
  });
});
