import type { Extension } from 'mdast-util-from-markdown';

type Extensions = Extension | Extensions[];

/**
 * micromark already turns GFM autolink literals into links and honours
 * backslash escapes. The mdast transform re-scans the decoded text, so a URL
 * written as `https\://…` to keep it plain comes back as a link.
 */
export const withoutAutolinkLiteralTransform = <T extends Extensions>(
  extensions: T
): T => {
  if (Array.isArray(extensions)) {
    return extensions.map(withoutAutolinkLiteralTransform) as T;
  }
  if (extensions.enter && 'literalAutolink' in extensions.enter) {
    return { ...extensions, transforms: [] };
  }
  return extensions;
};

export function remarkWithoutAutolinkLiteralTransform(this: {
  data: () => { fromMarkdownExtensions?: Extensions[] };
}) {
  const data = this.data();
  if (data.fromMarkdownExtensions) {
    data.fromMarkdownExtensions = withoutAutolinkLiteralTransform(
      data.fromMarkdownExtensions
    );
  }
}
