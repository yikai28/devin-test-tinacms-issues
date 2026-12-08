/**



*/

import { RichTextTemplate } from '@tinacms/schema-tools';
import { replaceAll } from '.';

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function parseShortcode(
  preprocessedString: string,
  template: RichTextTemplate
) {
  const match = template.match!;

  const unkeyedAttributes = !!template.fields.find((t) => t.name === '_value');

  const hasChildren = !!template.fields.find((t) => t.name == 'children');

  const replacement = `<${template.name} ${
    unkeyedAttributes ? '_value="$1"' : '$1'
  }>${hasChildren ? '$2' : '\n'}</${template.name}>`;

  const start = escapeRegExp(match.start);
  const end = escapeRegExp(match.end);
  const name = escapeRegExp(match.name || template.name);

  const endRegex = `((?:.|\\n)*?)${start}\\s*\\/\\s*${name}[\\s]*${end}`;

  const regex = `${start}\\s*${name}[\\s]+${
    unkeyedAttributes ? '[\'"]?(.*?)[\'"]?' : '(.*?)'
  }[\\s]*${end}${hasChildren ? endRegex : ''}`;

  return replaceAll(preprocessedString, regex, replacement);
}
