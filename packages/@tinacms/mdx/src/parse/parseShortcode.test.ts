/**



*/
import type { RichTextField, RichTextTemplate } from '@tinacms/schema-tools';
import { describe, expect, it } from 'vitest';
import { serializeMDX } from '../stringify';
import { parseMDX } from './index';
import { parseShortcode } from './parseShortcode';

const blockTemplate = (
  name: string,
  match: RichTextTemplate['match']
): RichTextTemplate => ({
  name,
  label: name,
  match,
  fields: [{ name: 'children', label: 'Children', type: 'rich-text' }],
});

const hugo = { start: '{{<', end: '>}}' };

describe('parseShortcode', () => {
  describe('with keyed field', () => {
    it('parses attributes', () => {
      const result = parseShortcode('{{< signature foo="bar123">}}', {
        name: 'signature',
        label: 'Signature',
        match: {
          start: '{{<',
          end: '>}}',
        },
        fields: [
          {
            name: 'foo',
            label: 'foo label',
            type: 'string',
          },
        ],
      });
      expect(result).toEqual('<signature foo="bar123">\n</signature>');
    });
  });

  describe('with unkeyed attributes', () => {
    it('parses attributes', () => {
      const result = parseShortcode('{{< signature "bar123" >}}', {
        name: 'signature',
        label: 'Signature',
        match: {
          start: '{{<',
          end: '>}}',
        },
        fields: [
          {
            name: '_value',
            label: 'Value',
            type: 'string',
          },
        ],
      });
      expect(result).toEqual('<signature _value="bar123">\n</signature>');
    });
  });

  describe('with children', () => {
    it('parses children field', () => {
      const result = parseShortcode(
        '{{< signature >}}\n# FOO\n##Bar\n{{< /signature >}}',
        {
          name: 'signature',
          label: 'Signature',
          match: {
            start: '{{<',
            end: '>}}',
          },
          fields: [
            {
              name: 'children',
              label: 'children',
              type: 'rich-text',
            },
          ],
        }
      );
      expect(result).toEqual('<signature >\n# FOO\n##Bar\n</signature>');
    });
  });

  describe('with multiple block shortcodes', () => {
    it('parses each shortcode of the same template as a separate node', () => {
      const result = parseShortcode(
        '{{< alert >}}Alert 1{{< /alert >}}\nMiddle paragraph.\n{{< alert >}}Alert 2{{< /alert >}}',
        blockTemplate('alert', hugo)
      );
      expect(result).toEqual(
        '<alert >Alert 1</alert>\nMiddle paragraph.\n<alert >Alert 2</alert>'
      );
    });

    it('keeps headings and paragraphs between shortcodes outside of them', () => {
      const result = parseShortcode(
        '{{< alert type="info" >}}\nFirst\n{{< /alert >}}\n\n## Section\n\nOutside.\n\n{{< alert type="warn" >}}\nSecond\n{{< /alert >}}',
        blockTemplate('alert', hugo)
      );
      expect(result).toEqual(
        '<alert type="info">\nFirst\n</alert>\n\n## Section\n\nOutside.\n\n<alert type="warn">\nSecond\n</alert>'
      );
    });

    it('parses sibling shortcodes that each nest a different template', () => {
      const input = [
        '{{< outer >}}',
        '{{< inner >}}A{{< /inner >}}',
        '{{< /outer >}}',
        'Between',
        '{{< outer >}}',
        '{{< inner >}}B{{< /inner >}}',
        '{{< /outer >}}',
      ].join('\n');
      const result = parseShortcode(
        parseShortcode(input, blockTemplate('outer', hugo)),
        blockTemplate('inner', hugo)
      );
      expect(result).toEqual(
        [
          '<outer >',
          '<inner >A</inner>',
          '</outer>',
          'Between',
          '<outer >',
          '<inner >B</inner>',
          '</outer>',
        ].join('\n')
      );
    });
  });

  describe('closing tag whitespace', () => {
    it.each([
      ['{{< /alert >}}'],
      ['{{</alert>}}'],
      ['{{< / alert >}}'],
      ['{{</alert >}}'],
    ])('recognises the closing tag %s', (closing) => {
      const result = parseShortcode(
        `{{< alert >}}Body${closing}`,
        blockTemplate('alert', hugo)
      );
      expect(result).toEqual('<alert >Body</alert>');
    });
  });

  describe('delimiters containing regex metacharacters', () => {
    it('matches [[ and ]] literally', () => {
      const result = parseShortcode(
        '[[ alert ]]One[[ /alert ]]\nMiddle\n[[ alert ]]Two[[ /alert ]]',
        blockTemplate('alert', { start: '[[', end: ']]' })
      );
      expect(result).toEqual(
        '<alert >One</alert>\nMiddle\n<alert >Two</alert>'
      );
    });

    it('does not treat . in a delimiter or name as a wildcard', () => {
      const template = blockTemplate('alert', {
        start: '<.',
        end: '.>',
        name: 'my.alert',
      });
      expect(
        parseShortcode('<X myXalert X>Body<X /myXalert X>', template)
      ).toEqual('<X myXalert X>Body<X /myXalert X>');
      expect(
        parseShortcode('<. my.alert .>Body<. /my.alert .>', template)
      ).toEqual('<alert >Body</alert>');
    });
  });
});

describe('shortcode round-trip', () => {
  const passthrough = (value: string) => value;
  const fields: [string, RichTextField][] = [
    ['mdx', { name: 'body', type: 'rich-text', parser: { type: 'mdx' } }],
    [
      'markdown',
      { name: 'body', type: 'rich-text', parser: { type: 'markdown' } },
    ],
  ];
  const input = [
    '{{< alert >}}',
    'First alert',
    '{{< /alert >}}',
    '',
    '## Important Section',
    '',
    'This text should be outside the alert.',
    '',
    '{{< alert >}}',
    'Second alert',
    '{{< /alert >}}',
    '',
  ].join('\n');

  it.each(fields)(
    'keeps two block shortcodes separate (%s parser)',
    (_, base) => {
      const field: RichTextField = {
        ...base,
        templates: [blockTemplate('alert', hugo)],
      };
      const tree = parseMDX(input, field, passthrough);
      expect(tree.children.map((node) => node.type)).toEqual([
        'mdxJsxFlowElement',
        'h2',
        'p',
        'mdxJsxFlowElement',
      ]);

      const output = serializeMDX(tree, field, passthrough);
      expect(output).toEqual(input);
      expect(parseMDX(output as string, field, passthrough)).toEqual(tree);
    }
  );
});
