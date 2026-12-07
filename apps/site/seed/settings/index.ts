import type { SeedCollection, SeedContentEntry, SeedField } from 'emdash/seed';

import { settingsEntry } from '../../src/lib/site-content.ts';

/** One row per link slot: the field, its name in the admin, and its starting value. */
const labels = [
  ['header_github', 'Header: GitHub link', 'GitHub'],
  ['header_docs', 'Header: documentation link', 'Docs'],
  ['header_app', 'Header: app button', 'Open the app'],
  ['footer_product_title', 'Footer: first column title', 'Product'],
  ['footer_features', 'Footer: features link', 'Features'],
  ['footer_faq', 'Footer: FAQ link', 'FAQ'],
  ['footer_app', 'Footer: app link', 'Open the app'],
  ['footer_demo', 'Footer: demo link (shown only where the demo is on)', 'Live demo'],
  ['footer_resources_title', 'Footer: second column title', 'Resources'],
  ['footer_docs', 'Footer: documentation link', 'Docs'],
  ['footer_github', 'Footer: GitHub link', 'GitHub'],
  ['footer_deploy', 'Footer: deploy link', 'Deploy to Cloudflare'],
  ['footer_source_title', 'Footer: third column title', 'Source'],
  ['footer_source_code', 'Footer: source code link (never hidden)', 'Source code'],
  ['footer_license', 'Footer: license link (never hidden)', 'License AGPL-3.0'],
  ['footer_legal_title', 'Footer: fourth column title', 'Legal'],
  ['footer_privacy', 'Footer: privacy policy link', 'Privacy Policy'],
  ['footer_terms', 'Footer: terms link', 'Terms of Service'],
] as const;

/** The destinations an editor can change. One field serves both the header's and the footer's link to it. */
const urls = [
  ['app_url', 'URL of the app', 'https://app.money-tracker.online'],
  ['docs_url', 'URL of the documentation', 'https://github.com/design4pro/money-tracker.online#readme'],
  [
    'deploy_url',
    'URL of Deploy to Cloudflare',
    'https://deploy.workers.cloudflare.com/?url=https://github.com/design4pro/money-tracker.online',
  ],
] as const;

const fields = (rows: readonly (readonly [string, string, string])[], type: SeedField['type']): SeedField[] =>
  rows.map(([slug, label]) => ({ slug, label, type }));

export const collection: SeedCollection = {
  slug: settingsEntry.collection,
  label: 'Header and footer',
  labelSingular: 'Header and footer',
  description: 'The words of the header and footer on every page. The site reads only the entry `site`.',
  // No `search`: its tables would break `wrangler d1 export`.
  supports: ['drafts', 'revisions', 'preview', 'scheduling'],
  // A preview link opens the home page.
  urlPattern: '/',
  fields: [...fields(labels, 'string'), ...fields(urls, 'url')],
};

export function entries(): SeedContentEntry[] {
  return [
    {
      id: `${settingsEntry.collection}-${settingsEntry.slug}`,
      slug: settingsEntry.slug,
      status: 'published',
      data: Object.fromEntries([...labels, ...urls].map(([slug, , value]) => [slug, value])),
    },
  ];
}
