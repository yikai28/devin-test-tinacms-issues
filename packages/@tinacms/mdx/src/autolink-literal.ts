import type { Parent, Root, Text } from 'mdast';
import type {
  CompileContext,
  Extension,
  Token,
} from 'mdast-util-from-markdown';

const AUTOLINK_GUARDS = new Set([':', '.', '@']);
const PROTECTED = 'tinaEscapedAutolinkLiteral';

const escapedGuards = new WeakMap<Text, number[]>();
const wrappedParents = new WeakSet<Parent>();

const isText = (node: unknown): node is Text =>
  (node as { type?: string } | undefined)?.type === 'text';

const isProtected = (node: unknown): node is Parent =>
  Boolean((node as { data?: Record<string, unknown> }).data?.[PROTECTED]);

/**
 * The GFM autolink-literal transform scans decoded text, so `https\://…`,
 * `www\.…` and `foo\@…` — what the stringifier writes to keep them plain —
 * come back as links. Words containing those escapes are wrapped in a node
 * the transform ignores, then unwrapped once it has run.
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
  transforms: [wrapEscapedWords],
};

export const restoreEscapedAutolinkLiterals: Extension = {
  transforms: [unwrapEscapedWords],
};

function wordRanges(value: string, indices: number[]) {
  const ranges: [number, number][] = [];
  for (const index of indices) {
    let start = index;
    while (start > 0 && !/\s/.test(value.charAt(start - 1))) start--;
    let end = index + 1;
    while (end < value.length && !/\s/.test(value.charAt(end))) end++;
    const last = ranges[ranges.length - 1];
    if (last && start <= last[1]) {
      last[1] = Math.max(last[1], end);
    } else {
      ranges.push([start, end]);
    }
  }
  return ranges;
}

function wrapEscapedWords(tree: Root) {
  const visit = (node: Parent) => {
    const children: Parent['children'] = [];
    for (const child of node.children) {
      const indices = isText(child) ? escapedGuards.get(child) : undefined;
      if (!isText(child) || !indices) {
        if ('children' in child) visit(child as Parent);
        children.push(child);
        continue;
      }
      const fragment = (value: string): Text => ({
        type: 'text',
        value,
        position: child.position,
      });
      wrappedParents.add(node);
      let cursor = 0;
      for (const [start, end] of wordRanges(child.value, indices)) {
        if (start > cursor) {
          children.push(fragment(child.value.slice(cursor, start)));
        }
        children.push({
          type: 'linkReference',
          identifier: '',
          referenceType: 'full',
          data: { [PROTECTED]: true },
          children: [fragment(child.value.slice(start, end))],
        } as never);
        cursor = end;
      }
      if (cursor < child.value.length) {
        children.push(fragment(child.value.slice(cursor)));
      }
    }
    node.children = children;
  };
  visit(tree);
}

function unwrapEscapedWords(tree: Root) {
  const visit = (node: Parent) => {
    if (!wrappedParents.has(node)) {
      for (const child of node.children) {
        if ('children' in child) visit(child as Parent);
      }
      return;
    }
    const children: Parent['children'] = [];
    const unwrapped = node.children.flatMap(
      (child) =>
        (isProtected(child) ? child.children : [child]) as Parent['children']
    );
    for (const child of unwrapped) {
      const previous = children[children.length - 1];
      if (isText(previous) && isText(child)) {
        children[children.length - 1] = {
          ...previous,
          value: previous.value + child.value,
          position: previous.position ?? child.position,
        };
        continue;
      }
      if ('children' in child) visit(child as Parent);
      children.push(child);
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
