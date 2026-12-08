import type { SeedFile } from 'emdash/seed';

import * as home from './home/index.ts';
import * as legal from './legal/index.ts';
import * as settings from './settings/index.ts';

/** One module per collection: its content model and its starting content. */
const parts = [home, legal, settings];

/** The seed file EmDash applies to a new, empty site, built from the readable files in this directory. */
export function buildSeed(): SeedFile {
  return {
    $schema: 'https://emdashcms.com/seed.schema.json',
    version: '1',
    meta: { name: 'money-tracker.online', description: 'Starting content of the site.' },
    // A new site is hidden from search engines until an editor selects "Go live".
    settings: { staging: true },
    collections: parts.map(({ collection }) => collection),
    content: Object.fromEntries(parts.map(({ collection, entries }) => [collection.slug, entries()])),
  };
}
