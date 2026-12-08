import type { SeedCollection, SeedContentEntry, SeedField } from 'emdash/seed';

import { iconNames, screenshotNames } from '../../src/lib/code-content.ts';
import { homeEntry } from '../../src/lib/site-content.ts';
import * as words from './content.ts';

interface SubField {
  slug: string;
  label: string;
  type: 'string' | 'text' | 'select';
  options?: string[];
}

const lineField = (slug: string, label: string): SeedField => ({ slug, label, type: 'string' });
const textField = (slug: string, label: string): SeedField => ({ slug, label, type: 'text' });
const listField = (slug: string, label: string, subFields: SubField[]): SeedField => ({
  slug,
  label,
  type: 'repeater',
  validation: { subFields },
});

/** The editorial rules of `content.ts`, where the editor can read them. */
const rules = [
  'The words of the home page. The site reads only the entry `home`. An empty field leaves its element out.',
  'The MCP server is not built yet: nothing here may say or imply that it works today, and the hero and the search description do not mention it.',
  'Amounts follow the app format: ISO code first, a minus sign for money going out. Figures and screenshot descriptions match the screenshot, and a screenshot without a description is not shown.',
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
    lineField('page_title', 'Browser title'),
    textField('page_description', 'Search description'),

    listField('hero_badges', 'Hero: badges', [{ slug: 'label', label: 'Badge', type: 'string' }]),
    lineField('hero_title', 'Hero: title'),
    textField('hero_lead', 'Hero: lead'),
    lineField('hero_try_free', 'Hero: "Try free" button'),
    lineField('hero_open_app', 'Hero: second button, where the demo is off'),
    lineField('hero_demo', 'Hero: second button, where the demo is on'),

    listField('showcase', 'Showcase', [
      { slug: 'title', label: 'Title', type: 'string' },
      { slug: 'text', label: 'Text', type: 'text' },
      { slug: 'screenshot', label: 'Screenshot', type: 'select', options: [...screenshotNames] },
      { slug: 'alt', label: 'Screenshot description for screen readers', type: 'text' },
    ]),

    lineField('features_heading', 'Feature cards: heading'),
    listField('features', 'Feature cards', [
      { slug: 'icon', label: 'Icon', type: 'select', options: [...iconNames] },
      { slug: 'title', label: 'Title', type: 'string' },
      { slug: 'text', label: 'Text', type: 'text' },
    ]),

    lineField('demo_title', 'Demo: title (shown only where the demo is on)'),
    textField('demo_text', 'Demo: text'),
    lineField('demo_action', 'Demo: button'),

    lineField('mcp_status', 'MCP: status badge'),
    lineField('mcp_title', 'MCP: title'),
    textField('mcp_text', 'MCP: text'),

    lineField('oss_title', 'Open source: title'),
    textField('oss_text', 'Open source: text'),
    lineField('oss_deploy', 'Open source: "Deploy to Cloudflare" button'),
    lineField('oss_github', 'Open source: "View on GitHub" button'),

    lineField('faq_heading', 'FAQ: heading'),
    listField('faq', 'FAQ', [
      { slug: 'question', label: 'Question', type: 'string' },
      { slug: 'answer', label: 'Answer', type: 'text' },
    ]),

    lineField('cta_title', 'Closing call to action: title'),
    textField('cta_text', 'Closing call to action: text'),
    lineField('cta_try_free', 'Closing call to action: "Try free" button'),
    lineField('cta_github', 'Closing call to action: "View on GitHub" button'),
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
