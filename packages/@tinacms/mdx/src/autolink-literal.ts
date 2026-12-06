import type { Parent, Root } from 'mdast';
import type {
  CompileContext,
  Extension,
  Token,
} from 'mdast-util-from-markdown';

const AUTOLINK_GUARDS = new Set([':', '.', '@']);

const isText = (node: unknown): node is { type: 'text'; value: string } =>
  (node as { type?: string } | undefined)?.type === 'text';

/**
 * The GFM autolink-literal transform scans decoded text, so `https\://…`,
 * `www\.…` and `foo\@…` — what the stringifier writes to keep them plain —
 * come back as links. Starting a new text node at those escapes keeps the
 * transform from matching across them; adjacent text is merged afterwards.
 */
export const autolinkLiteralEscapesFromMarkdown: Extension = {
  enter: {
    characterEscape(this: CompileContext, token: Token) {
      const parent = this.stack[this.stack.length - 1] as Parent;
      const tail = parent.children?.[parent.children.length - 1];
      if (
        isText(tail) &&
        AUTOLINK_GUARDS.has(this.sliceSerialize(token).slice(1))
      ) {
        const { line, column, offset } = token.start;
        const node = {
          type: 'text' as const,
          value: '',
          position: { start: { line, column, offset } },
        };
        parent.children.push(node as never);
        this.stack.push(node as never);
        return;
      }
      this.config.enter.data?.call(this, token);
    },
  },
  transforms: [mergeAdjacentText],
};

function mergeAdjacentText(tree: Root) {
  const visit = (node: Parent) => {
    const children: Parent['children'] = [];
    for (const child of node.children) {
      const previous = children[children.length - 1];
      if (isText(previous) && isText(child)) {
        previous.value += child.value;
        if (previous.position && child.position) {
          previous.position.end = child.position.end;
        }
        continue;
      }
      if ('children' in child) {
        visit(child as Parent);
      }
      children.push(child);
    }
    node.children = children;
  };
  visit(tree);
}

export function remarkAutolinkLiteralEscapes(this: {
  data: () => { fromMarkdownExtensions?: unknown[] };
}) {
  const data = this.data();
  if (!data.fromMarkdownExtensions) {
    data.fromMarkdownExtensions = [];
  }
  data.fromMarkdownExtensions.push(autolinkLiteralEscapesFromMarkdown);
}
