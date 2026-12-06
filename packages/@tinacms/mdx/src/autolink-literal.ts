import type { Link, Parent, Root, Text } from 'mdast';
import type {
  CompileContext,
  Extension,
  Token,
} from 'mdast-util-from-markdown';

const AUTOLINK_GUARDS = new Set([':', '.', '@']);

const escapedGuards = new WeakMap<Text, number[]>();
const wrappers = new WeakMap<Parent, number[]>();

const isText = (node: unknown): node is Text =>
  (node as { type?: string } | undefined)?.type === 'text';

const textLength = (node: Parent['children'][number]): number =>
  isText(node)
    ? node.value.length
    : 'children' in node
      ? (node.children as Parent['children']).reduce(
          (sum, child) => sum + textLength(child),
          0
        )
      : 0;

/**
 * The GFM autolink-literal transform scans decoded text, so `https\://…`,
 * `www\.…` and `foo\@…` — what the stringifier writes to keep them plain —
 * come back as links. Text containing those escapes is wrapped before the
 * transform runs; afterwards any link it made that spans one of the escaped
 * characters is turned back into text.
 */
export const protectEscapedAutolinkLiterals: Extension = {
  enter: {
    characterEscape(this: CompileContext, token: Token) {
      this.config.enter.data?.call(this, token);
      if (!AUTOLINK_GUARDS.has(this.sliceSerialize(token).slice(1))) {
        return;
      }
      const node = this.stack[this.stack.length - 1] as Text;
      const indices = escapedGuards.get(node) ?? [];
      indices.push(node.value.length);
      escapedGuards.set(node, indices);
    },
  },
  transforms: [wrapEscapedText],
};

export const restoreEscapedAutolinkLiterals: Extension = {
  transforms: [unwrapEscapedText],
};

function wrapEscapedText(tree: Root) {
  const visit = (node: Parent) => {
    node.children = node.children.map((child) => {
      const indices = isText(child) ? escapedGuards.get(child) : undefined;
      if (indices) {
        const wrapper = { type: 'emphasis', children: [child] } as Parent;
        wrappers.set(wrapper, indices);
        return wrapper as never;
      }
      if ('children' in child) visit(child as Parent);
      return child;
    }) as Parent['children'];
  };
  visit(tree);
}

function unwrapEscapedText(tree: Root) {
  const visit = (node: Parent) => {
    if (!node.children.some((child) => wrappers.has(child as Parent))) {
      for (const child of node.children) {
        if ('children' in child) visit(child as Parent);
      }
      return;
    }
    const children: Parent['children'] = [];
    const push = (child: Parent['children'][number]) => {
      const previous = children[children.length - 1];
      if (isText(previous) && isText(child)) {
        children[children.length - 1] = {
          ...previous,
          value: previous.value + child.value,
          position: previous.position ?? child.position,
        };
      } else {
        children.push(child);
      }
    };
    for (const child of node.children) {
      const indices = wrappers.get(child as Parent);
      if (!indices) {
        if ('children' in child) visit(child as Parent);
        push(child);
        continue;
      }
      let offset = 0;
      for (const part of (child as Parent).children) {
        const end = offset + textLength(part);
        const spansEscape =
          part.type === 'link' &&
          indices.some((index) => index >= offset && index < end);
        for (const piece of spansEscape ? (part as Link).children : [part]) {
          push(piece);
        }
        offset = end;
      }
    }
    node.children = children;
  };
  visit(tree);
}

export function remarkEscapedAutolinkLiterals(this: {
  data: () => { fromMarkdownExtensions?: unknown[] };
}) {
  const data = this.data();
  data.fromMarkdownExtensions = [
    protectEscapedAutolinkLiterals,
    ...(data.fromMarkdownExtensions ?? []),
    restoreEscapedAutolinkLiterals,
  ];
}
