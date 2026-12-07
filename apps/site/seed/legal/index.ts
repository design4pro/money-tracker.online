import type { SeedCollection, SeedContentEntry } from 'emdash/seed';

import { readPage } from '../markdown.ts';

/** The slugs are the routes the site reads (`/privacy`, `/terms`); an entry with another slug is never shown. */
const slugs = ['privacy', 'terms'] as const;

export const collection: SeedCollection = {
  slug: 'legal',
  label: 'Legal pages',
  labelSingular: 'Legal page',
  description: 'The Privacy Policy and the Terms of Service. The site shows only the entries `privacy` and `terms`.',
  // No `search`: its tables would break `wrangler d1 export`.
  supports: ['drafts', 'revisions', 'preview', 'scheduling'],
  urlPattern: '/{slug}',
  fields: [
    { slug: 'title', label: 'Title', type: 'string', required: true },
    { slug: 'description', label: 'Search description', type: 'text' },
    { slug: 'body', label: 'Body', type: 'portableText' },
  ],
};

export function entries(): SeedContentEntry[] {
  return slugs.map((slug) => {
    const { fields, body } = readPage(new URL(`./${slug}.md`, import.meta.url));
    return {
      id: `legal-${slug}`,
      slug,
      status: 'published',
      data: { title: fields.title, description: fields.description, body },
    };
  });
}
