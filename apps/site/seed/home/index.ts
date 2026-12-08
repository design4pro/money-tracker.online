import type { SeedCollection, SeedContentEntry, SeedField } from 'emdash/seed';

import { iconNames, screenshotNames } from '../../src/lib/code-content.ts';
import { homeEntry } from '../../src/lib/site-content.ts';
import * as words from './content.ts';

interface Column {
  slug: string;
  label: string;
  type: 'string' | 'text' | 'select';
  options?: string[];
}

const string = (slug: string, label: string): SeedField => ({ slug, label, type: 'string' });
const text = (slug: string, label: string): SeedField => ({ slug, label, type: 'text' });
const list = (slug: string, label: string, subFields: Column[]): SeedField => ({
  slug,
  label,
  type: 'repeater',
  validation: { subFields },
});

/** The editorial rules of `content.ts`, where the editor can read them. */
const rules = [
  'The words of the home page. The site reads only the entry `home`. An empty field leaves its element out.',
  'The MCP server is not built yet: nothing here may say or imply that it works today, and the hero and the search description do not mention it.',
  'Amounts follow the app format: ISO code first, a minus sign for money going out. Figures and screenshot descriptions match the screenshot.',
  'The demo reset time is set in the app; do not change it here alone.',
  'FAQ answers are plain text, without links, and state how the app works today.',
].join(' ');

export const collection: SeedCollection = {
  slug: homeEntry.collection,
  label: 'Home page',
  labelSingular: 'Home page',
  description: rules,
  // No `search`: its tables would break `wrangler d1 export`.
  supports: ['drafts', 'revisions', 'preview', 'scheduling'],
  urlPattern: '/',
  // In the order of the sections on the page.
  fields: [
    string('page_title', 'Browser title'),
    text('page_description', 'Search description'),

    list('hero_badges', 'Hero: badges', [{ slug: 'label', label: 'Badge', type: 'string' }]),
    string('hero_title', 'Hero: title'),
    text('hero_lead', 'Hero: lead'),
    string('hero_try_free', 'Hero: "Try free" button'),
    string('hero_open_app', 'Hero: second button, where the demo is off'),
    string('hero_demo', 'Hero: second button, where the demo is on'),

    list('showcase', 'Showcase', [
      { slug: 'title', label: 'Title', type: 'string' },
      { slug: 'text', label: 'Text', type: 'text' },
      { slug: 'screenshot', label: 'Screenshot', type: 'select', options: [...screenshotNames] },
      { slug: 'alt', label: 'Screenshot description for screen readers', type: 'text' },
    ]),

    string('features_heading', 'Feature cards: heading'),
    list('features', 'Feature cards', [
      { slug: 'icon', label: 'Icon', type: 'select', options: [...iconNames] },
      { slug: 'title', label: 'Title', type: 'string' },
      { slug: 'text', label: 'Text', type: 'text' },
    ]),

    string('demo_title', 'Demo: title (shown only where the demo is on)'),
    text('demo_text', 'Demo: text'),
    string('demo_action', 'Demo: button'),

    string('mcp_status', 'MCP: status badge'),
    string('mcp_title', 'MCP: title'),
    text('mcp_text', 'MCP: text'),

    string('oss_title', 'Open source: title'),
    text('oss_text', 'Open source: text'),
    string('oss_deploy', 'Open source: "Deploy to Cloudflare" button'),
    string('oss_github', 'Open source: "View on GitHub" button'),

    string('faq_heading', 'FAQ: heading'),
    list('faq', 'FAQ', [
      { slug: 'question', label: 'Question', type: 'string' },
      { slug: 'answer', label: 'Answer', type: 'text' },
    ]),

    string('cta_title', 'Closing call to action: title'),
    text('cta_text', 'Closing call to action: text'),
    string('cta_try_free', 'Closing call to action: "Try free" button'),
    string('cta_github', 'Closing call to action: "View on GitHub" button'),
  ],
};

export function entries(): SeedContentEntry[] {
  const { page, hero, showcase, featureCards, features, demo, mcp, openSource, faqSection, faq, finalCta } = words;
  return [
    {
      id: `${homeEntry.collection}-${homeEntry.slug}`,
      slug: homeEntry.slug,
      status: 'published',
      data: {
        page_title: page.title,
        page_description: page.description,
        hero_badges: hero.badges.map((label) => ({ label })),
        hero_title: hero.title,
        hero_lead: hero.lead,
        hero_try_free: hero.tryFree,
        hero_open_app: hero.openApp,
        hero_demo: hero.demo,
        showcase,
        features_heading: featureCards.heading,
        features,
        demo_title: demo.title,
        demo_text: demo.text,
        demo_action: demo.action,
        mcp_status: mcp.status,
        mcp_title: mcp.title,
        mcp_text: mcp.text,
        oss_title: openSource.title,
        oss_text: openSource.text,
        oss_deploy: openSource.deploy,
        oss_github: openSource.github,
        faq_heading: faqSection.heading,
        faq,
        cta_title: finalCta.title,
        cta_text: finalCta.text,
        cta_try_free: finalCta.tryFree,
        cta_github: finalCta.github,
      },
    },
  ];
}
