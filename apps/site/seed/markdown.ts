import { markdownToPortableText } from 'emdash/client';
import { readFileSync } from 'node:fs';

/** A starting content page: `key: value` lines between `---` fences, then a Markdown body. */
export function readPage(file: URL): { fields: Record<string, string>; body: unknown[] } {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(readFileSync(file, 'utf8'));
  if (!match) throw new Error(`${file.pathname} has no \`---\` field block`);
  const [, head = '', markdown = ''] = match;
  const fields = Object.fromEntries(
    head.split('\n').map((line) => {
      const colon = line.indexOf(':');
      if (colon < 1) throw new Error(`${file.pathname}: "${line}" is not a \`key: value\` line`);
      return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()];
    }),
  );
  return { fields, body: withStableKeys(markdownToPortableText(markdown)) };
}

/**
 * EmDash numbers `_key`s from a counter shared by the whole process, so they depend on what was converted before.
 * Renumbering them per document makes the seed file depend only on the text.
 */
function withStableKeys<Document>(document: Document): Document {
  const keys = new Map<string, string>();
  const stable = (key: string) => keys.get(key) ?? keys.set(key, `k${keys.size}`).get(key)!;
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(walk);
    if (typeof value !== 'object' || value === null) return value;
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, child]) => child !== undefined)
        .map(([name, child]) => {
          if (name === '_key') return [name, stable(child as string)];
          // A mark is either a decorator name ("strong") or the `_key` of a link definition.
          if (name === 'marks') {
            return [name, (child as string[]).map((mark) => (/^k[0-9a-z]+$/.test(mark) ? stable(mark) : mark))];
          }
          return [name, walk(child)];
        }),
    );
  };
  return walk(document) as Document;
}
