import { validateSeed } from 'emdash/seed';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { buildSeed } from '../seed/build';

const committed = JSON.parse(readFileSync(new URL('../seed/seed.json', import.meta.url), 'utf8'));

const textOf = (value: unknown): string => {
  if (Array.isArray(value)) return value.map(textOf).join('');
  if (typeof value !== 'object' || value === null) return '';
  const node = value as Record<string, unknown>;
  if (typeof node.text === 'string') return node.text;
  return textOf(node.children ?? node.rows ?? node.cells ?? node.content) + '\n';
};

describe('starting content', () => {
  it('is what the committed seed file carries', () => {
    expect(
      committed,
      'apps/site/seed/seed.json is out of date: run `pnpm -F @mt/site seed:generate` and commit it',
    ).toEqual(buildSeed());
  });

  it('is a valid EmDash seed', () => {
    expect(validateSeed(committed)).toMatchObject({ valid: true, errors: [] });
  });

  it('declares the legal pages with drafts, revisions, preview and scheduling, and without search', () => {
    const legal = buildSeed().collections?.find(({ slug }) => slug === 'legal');
    expect(legal?.supports).toEqual(['drafts', 'revisions', 'preview', 'scheduling']);
    expect(legal?.urlPattern).toBe('/{slug}');
    expect(legal?.fields.map(({ slug, type }) => [slug, type])).toEqual([
      ['title', 'string'],
      ['description', 'text'],
      ['body', 'portableText'],
    ]);
    expect(legal?.fields.some(({ searchable }) => searchable)).toBe(false);
  });

  it('holds exactly the privacy policy and the terms, published and hidden from search engines', () => {
    const seed = buildSeed();
    expect(seed.content?.legal?.map(({ slug, status }) => [slug, status])).toEqual([
      ['privacy', 'published'],
      ['terms', 'published'],
    ]);
    expect(seed.settings).toEqual({ staging: true });
  });

  it('keeps the placeholders as written, with no escapes', () => {
    for (const { data } of buildSeed().content?.legal ?? []) {
      const text = textOf(data.body);
      expect(text).toContain('Last updated: [EFFECTIVE DATE]');
      expect(text).toContain('Registered name: [REGISTERED COMPANY NAME]');
      expect(text).toContain('[REGISTERED ADDRESS]');
      expect(text).toContain('[REGISTRY AND TAX NUMBERS]');
      expect(JSON.stringify(data.body)).not.toContain('\\\\');
    }
  });

  it('says the site sets no cookies for visitors', () => {
    const privacy = buildSeed().content?.legal?.[0];
    expect(textOf(privacy?.data.body)).toContain('sets no cookies for visitors');
  });
});
