import type { RichTextField, RichTextTemplate } from '@tinacms/schema-tools';
import { describe, expect, it } from 'vitest';
import { parseMDX } from './parse';
import { serializeMDX } from './stringify';

const passthrough = (value: string) => value;

const alert: RichTextTemplate = {
  name: 'alert',
  label: 'Alert',
  match: { start: '{{<', end: '>}}' },
  fields: [{ name: 'children', label: 'Children', type: 'rich-text' }],
};

const linkUrls = (node: any): string[] => [
  ...(node.type === 'a' ? [node.url] : []),
  ...(node.children ?? []).flatMap(linkUrls),
  ...(node.props?.children ? linkUrls(node.props.children) : []),
];

const input = [
  '{{< alert >}}',
  'Unlinked https\\://inside.example.com here',
  '{{< /alert >}}',
  '',
  'Between: www\\.between.example.com and foo\\@example.com',
  '',
  '{{< alert >}}',
  'Linked [https://linked.example.com](https://linked.example.com) and [md](https://md.example.com)',
  '{{< /alert >}}',
  '',
].join('\n');

describe.each([
  ['markdown', { type: 'markdown' as const }],
  ['mdx', { type: 'mdx' as const }],
])(
  '%s parser, shortcodes containing unlinked autolink literals',
  (_name, parser) => {
    const field: RichTextField = {
      name: 'body',
      type: 'rich-text',
      parser,
      templates: [alert],
    };

    it('keeps sibling shortcodes separate', () => {
      const tree = parseMDX(input, field, passthrough);
      expect(tree.children.map((node) => node.type)).toEqual([
        'mdxJsxFlowElement',
        'p',
        'mdxJsxFlowElement',
      ]);
    });

    it('keeps unlinked URLs as text and real links as links', () => {
      expect(linkUrls(parseMDX(input, field, passthrough))).toEqual([
        'https://linked.example.com',
        'https://md.example.com',
      ]);
    });

    it('round-trips without changes', () => {
      const tree = parseMDX(input, field, passthrough);
      const output = serializeMDX(tree, field, passthrough) as string;
      expect(output).toEqual(input);
      expect(parseMDX(output, field, passthrough)).toEqual(tree);
    });
  }
);
