import { validateSeed } from 'emdash/seed';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { buildSeed } from '../seed/build';
import { loadHeaderFooter, loadHomePage } from '../src/lib/site-content';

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

  it('declares the settings with drafts, revisions, preview and scheduling, and without search', () => {
    const settings = buildSeed().collections?.find(({ slug }) => slug === 'settings');
    expect(settings?.supports).toEqual(['drafts', 'revisions', 'preview', 'scheduling']);
    expect(settings?.urlPattern).toBe('/');
    expect(settings?.fields.some(({ searchable, required }) => searchable || required)).toBe(false);
    expect(settings?.fields.filter(({ type }) => type === 'url').map(({ slug }) => slug)).toEqual([
      'app_url',
      'docs_url',
      'deploy_url',
    ]);
  });

  it('words the header and footer in one published entry, with a value for every field', async () => {
    const seed = buildSeed();
    const [entry, ...others] = seed.content?.settings ?? [];
    expect(others).toEqual([]);
    expect([entry?.slug, entry?.status]).toEqual(['site', 'published']);
    const fields = seed.collections?.find(({ slug }) => slug === 'settings')?.fields ?? [];
    expect(Object.keys(entry?.data ?? {})).toEqual(fields.map(({ slug }) => slug));

    const loaded = await loadHeaderFooter(async () => ({ entry: { data: entry?.data } }), { demoEnabled: true });
    const view = loaded.ok ? loaded.view : undefined;
    const app = 'https://app.money-tracker.online';
    const repository = 'https://github.com/design4pro/money-tracker.online';
    const docs = `${repository}#readme`;
    const deploy = `https://deploy.workers.cloudflare.com/?url=${repository}`;
    const pairs = (links: { label: string; href: string }[]) => links.map(({ label, href }) => [label, href]);
    expect(pairs(view?.header.links ?? [])).toEqual([
      ['GitHub', repository],
      ['Docs', docs],
    ]);
    expect(view?.header.app).toEqual({ label: 'Open the app', href: app });
    expect(view?.footer.map(({ title, links }) => [title, pairs(links)])).toEqual([
      [
        'Product',
        [
          ['Features', '/#features'],
          ['FAQ', '/#faq'],
          ['Open the app', app],
          ['Live demo', `${app}/demo`],
        ],
      ],
      [
        'Resources',
        [
          ['Docs', docs],
          ['GitHub', repository],
          ['Deploy to Cloudflare', deploy],
        ],
      ],
      [
        'Source',
        [
          ['Source code', repository],
          ['License AGPL-3.0', `${repository}/blob/main/LICENSE`],
        ],
      ],
      [
        'Legal',
        [
          ['Privacy Policy', '/privacy'],
          ['Terms of Service', '/terms'],
        ],
      ],
    ]);
  });

  it('declares the home page in section order, with drafts, revisions, preview and scheduling, and without search', () => {
    const home = buildSeed().collections?.find(({ slug }) => slug === 'home');
    expect(home?.supports).toEqual(['drafts', 'revisions', 'preview', 'scheduling']);
    expect(home?.urlPattern).toBe('/');
    expect(home?.fields.some(({ searchable, required }) => searchable || required)).toBe(false);
    // The editorial rules: EmDash seed fields have no help text, so the collection carries them.
    expect(home?.description).toMatch(/MCP server is not built yet/);

    expect(home?.fields.map(({ slug }) => slug)).toEqual([
      ...['page_title', 'page_description'],
      ...['hero_badges', 'hero_title', 'hero_lead', 'hero_try_free', 'hero_open_app', 'hero_demo'],
      'showcase',
      ...['features_heading', 'features'],
      ...['demo_title', 'demo_text', 'demo_action'],
      ...['mcp_status', 'mcp_title', 'mcp_text'],
      ...['oss_title', 'oss_text', 'oss_deploy', 'oss_github'],
      ...['faq_heading', 'faq'],
      ...['cta_title', 'cta_text', 'cta_try_free', 'cta_github'],
    ]);

    const subFields = (slug: string) => {
      const validation = home?.fields.find((field) => field.slug === slug)?.validation;
      const list = validation?.subFields as { slug: string; type: string; options?: string[] }[];
      return list.map(({ slug, type, options }) => [slug, type, ...(options ? [options] : [])]);
    };
    expect(subFields('showcase')).toEqual([
      ['title', 'string'],
      ['text', 'text'],
      ['screenshot', 'select', ['overview', 'spending']],
      ['alt', 'text'],
    ]);
    expect(subFields('features')).toEqual([
      ['icon', 'select', ['globe', 'wallet', 'target', 'repeat']],
      ['title', 'string'],
      ['text', 'text'],
    ]);
    expect(subFields('faq')).toEqual([
      ['question', 'string'],
      ['answer', 'text'],
    ]);
  });

  it('words the home page in one published entry, with a value for every field', async () => {
    const seed = buildSeed();
    const [entry, ...others] = seed.content?.home ?? [];
    expect(others).toEqual([]);
    expect([entry?.slug, entry?.status]).toEqual(['home', 'published']);
    const fields = seed.collections?.find(({ slug }) => slug === 'home')?.fields ?? [];
    expect(Object.keys(entry?.data ?? {})).toEqual(fields.map(({ slug }) => slug));

    const data = { home: entry?.data, settings: seed.content?.settings?.[0]?.data };
    const loaded = await loadHomePage(async (collection) => ({ entry: { data: data[collection as 'home'] } }), {
      demoEnabled: false,
    });
    const view = loaded.ok ? loaded.view : undefined;
    expect(view?.title).toBe('money-tracker.online: open-source budget tracker');
    expect(view?.hero.badges).toEqual(['AGPL-3.0', 'Self-hosted']);
    expect(view?.hero.secondary).toEqual({ label: 'Open the app', href: 'https://app.money-tracker.online' });
    expect(view?.showcase.map(({ title, picture }) => [title, picture?.screenshot])).toEqual([
      ['Everything you own and owe.', 'overview'],
      ['See where it goes.', 'spending'],
    ]);
    expect(view?.features?.heading).toBe('Everything you need to stay on top.');
    expect(view?.features?.cards.map(({ icon }) => icon)).toEqual(['globe', 'wallet', 'target', 'repeat']);
    expect(view?.faq?.heading).toBe('Questions, answered.');
    expect(view?.faq?.items).toHaveLength(7);
    expect(view?.openSource.deploy?.label).toBe('Deploy to Cloudflare');
    expect(view?.cta?.title).toBe('Start tracking today.');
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
