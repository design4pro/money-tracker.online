/**
 * Turns EmDash entries into the view models the pages render. Pages and components depend only on these types.
 *
 * An empty or missing field is left out of the view model, so its element is not rendered, and a field not read here
 * is ignored. A database error or a missing published entry is a failure, never an empty view model.
 */

import { isSafeHref } from 'emdash';

import { codeUrls, iconNames, screenshotNames, type IconName, type ScreenshotName } from './code-content.ts';

/** The part of `getEmDashEntry` this module uses. It resolves a draft only for a valid preview link. */
export type GetEntry = (
  collection: string,
  slug: string,
) => Promise<{ entry: { data: unknown } | null; error?: Error }>;

export type Loaded<View> = { ok: true; view: View } | { ok: false };

/** A Portable Text block, as far as the site cares: EmDash's renderer reads the rest. */
export interface TextBlock {
  _type: string;
  [key: string]: unknown;
}

export interface LegalPage {
  title?: string;
  description?: string;
  body?: TextBlock[];
}

export interface SiteLink {
  label: string;
  href: string;
}

export interface FooterColumn {
  title?: string;
  links: SiteLink[];
}

export interface HeaderFooter {
  /** `app` is apart from the other links because the header draws it as a button. */
  header: { links: SiteLink[]; app?: SiteLink };
  footer: FooterColumn[];
}

export interface ShowcaseItem {
  /** The section's anchor, from its position. */
  id: string;
  title?: string;
  text?: string;
  /** Never without its description. */
  picture?: { screenshot: ScreenshotName; alt: string };
}

export interface FeatureCardContent {
  icon?: IconName;
  title?: string;
  text?: string;
}

export interface FaqPage {
  '@context': 'https://schema.org';
  '@type': 'FAQPage';
  mainEntity: { '@type': 'Question'; name: string; acceptedAnswer: { '@type': 'Answer'; text: string } }[];
}

/** The home page, section by section in page order. A section with nothing to show is absent. */
export interface HomePage {
  title: string;
  description: string;
  hero: { badges: string[]; title?: string; lead?: string; tryFree?: SiteLink; secondary?: SiteLink };
  showcase: ShowcaseItem[];
  /** `id` is set when there is no showcase item to carry `#features`. */
  features?: { id?: 'features'; heading?: string; cards: FeatureCardContent[] };
  /** Only in the demo build. */
  demo?: { title?: string; text?: string; action?: SiteLink };
  mcp?: { status?: string; title?: string; text?: string };
  /** Always shown: the license, the repository figures and the clone command are in code. */
  openSource: { title?: string; text?: string; deploy?: SiteLink; github?: SiteLink };
  faq?: { heading?: string; items: { question: string; answer: string }[]; jsonLd?: FaqPage };
  cta?: { title?: string; text?: string; tryFree?: SiteLink; github?: SiteLink };
}

/** The one entry that holds the words of the home page. */
export const homeEntry = { collection: 'home', slug: 'home' } as const;

/** Shown when the home page's browser title or search description is empty. */
const siteName = 'money-tracker.online';

/** The one entry that holds the words of the header and footer. */
export const settingsEntry = { collection: 'settings', slug: 'site' } as const;

export const legalSlugs = ['privacy', 'terms'] as const;
export type LegalSlug = (typeof legalSlugs)[number];

export function loadLegalPage(getEntry: GetEntry, slug: LegalSlug): Promise<Loaded<LegalPage>> {
  return load(getEntry, 'legal', slug, (data) => ({
    title: text(data.title),
    description: text(data.description),
    body: blocks(data.body),
  }));
}

/**
 * The header and footer have fixed link slots: the entry words them, and gives the URL of the destinations the code
 * does not depend on. A slot without a label or a safe URL is left out. The AGPL source and license links are the
 * exception: their labels fall back to the text here, so the offer of the source (AGPL section 13) never disappears.
 */
export function loadHeaderFooter(
  getEntry: GetEntry,
  { demoEnabled }: { demoEnabled: boolean },
): Promise<Loaded<HeaderFooter>> {
  return load(getEntry, settingsEntry.collection, settingsEntry.slug, (data) => {
    const link = (field: string, href?: string) => labelled(data[field], href);
    const present = (links: (SiteLink | undefined)[]) => links.filter((item) => item !== undefined);
    const column = (title: string, links: (SiteLink | undefined)[]): FooterColumn => ({
      title: text(data[title]),
      links: present(links),
    });
    const app = url(data.app_url);
    const docs = url(data.docs_url);
    return {
      header: {
        links: present([link('header_github', codeUrls.github), link('header_docs', docs)]),
        app: link('header_app', app),
      },
      footer: [
        column('footer_product_title', [
          link('footer_features', '/#features'),
          link('footer_faq', '/#faq'),
          link('footer_app', app),
          demoEnabled ? link('footer_demo', codeUrls.demo) : undefined,
        ]),
        column('footer_resources_title', [
          link('footer_docs', docs),
          link('footer_github', codeUrls.github),
          link('footer_deploy', url(data.deploy_url)),
        ]),
        column('footer_source_title', [
          { label: text(data.footer_source_code) ?? 'Source code', href: codeUrls.github },
          { label: text(data.footer_license) ?? 'License AGPL-3.0', href: codeUrls.license },
        ]),
        column('footer_legal_title', [link('footer_privacy', '/privacy'), link('footer_terms', '/terms')]),
      ].filter(({ links }) => links.length > 0),
    };
  });
}

/**
 * The words are the home entry's. The buttons to the app and to Deploy to Cloudflare take their URL from the settings
 * entry, which the header and footer link to as well.
 */
export async function loadHomePage(
  getEntry: GetEntry,
  { demoEnabled }: { demoEnabled: boolean },
): Promise<Loaded<HomePage>> {
  const [home, settings] = await Promise.all([
    load(getEntry, homeEntry.collection, homeEntry.slug, (data) => data),
    load(getEntry, settingsEntry.collection, settingsEntry.slug, (data) => data),
  ]);
  if (!home.ok || !settings.ok) return { ok: false };
  return { ok: true, view: homePage(home.view, settings.view, demoEnabled) };
}

function homePage(data: Record<string, unknown>, settings: Record<string, unknown>, demoEnabled: boolean): HomePage {
  const showcase = rows(data.showcase)
    .map((row) => {
      const screenshot = oneOf(screenshotNames, row.screenshot);
      const alt = text(row.alt);
      return {
        title: text(row.title),
        text: text(row.text),
        picture: screenshot && alt ? { screenshot, alt } : undefined,
      };
    })
    .filter(({ title, text, picture }) => title || text || picture)
    .map((item, index) => ({ id: index === 0 ? 'features' : `showcase-${index + 1}`, ...withoutMissing(item) }));

  const cards = rows(data.features)
    .map((row) => ({ icon: oneOf(iconNames, row.icon), title: text(row.title), text: text(row.text) }))
    .filter(({ title, text }) => title || text)
    .map(withoutMissing);
  const featuresHeading = text(data.features_heading);

  // A question without an answer would open to nothing, and FAQPage needs both.
  const items = rows(data.faq).flatMap((row) => {
    const question = text(row.question);
    const answer = text(row.answer);
    return question && answer ? [{ question, answer }] : [];
  });
  const faqHeading = text(data.faq_heading);

  return withoutMissing<HomePage>({
    title: text(data.page_title) ?? siteName,
    description: text(data.page_description) ?? siteName,
    hero: withoutMissing({
      badges: rows(data.hero_badges).flatMap((row) => text(row.label) ?? []),
      title: text(data.hero_title),
      lead: text(data.hero_lead),
      tryFree: labelled(data.hero_try_free, codeUrls.signUp),
      secondary: demoEnabled
        ? labelled(data.hero_demo, codeUrls.demo)
        : labelled(data.hero_open_app, url(settings.app_url)),
    }),
    showcase,
    features:
      featuresHeading || cards.length > 0
        ? withoutMissing({
            id: showcase.length === 0 ? ('features' as const) : undefined,
            heading: featuresHeading,
            cards,
          })
        : undefined,
    demo: demoEnabled
      ? section({
          title: text(data.demo_title),
          text: text(data.demo_text),
          action: labelled(data.demo_action, codeUrls.demo),
        })
      : undefined,
    mcp: section({ status: text(data.mcp_status), title: text(data.mcp_title), text: text(data.mcp_text) }),
    openSource: withoutMissing({
      title: text(data.oss_title),
      text: text(data.oss_text),
      deploy: labelled(data.oss_deploy, url(settings.deploy_url)),
      github: labelled(data.oss_github, codeUrls.github),
    }),
    faq:
      faqHeading || items.length > 0
        ? withoutMissing({ heading: faqHeading, items, jsonLd: items.length > 0 ? faqPage(items) : undefined })
        : undefined,
    cta: section({
      title: text(data.cta_title),
      text: text(data.cta_text),
      tryFree: labelled(data.cta_try_free, codeUrls.signUp),
      github: labelled(data.cta_github, codeUrls.github),
    }),
  });
}

/** JSON for a `<script>` element: with `<` escaped, editor text cannot end the element. */
export function toScriptJson(value: object): string {
  return JSON.stringify(value).replaceAll('<', '\\u003c');
}

function faqPage(items: { question: string; answer: string }[]): FaqPage {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map(({ question, answer }) => ({
      '@type': 'Question',
      name: question,
      acceptedAnswer: { '@type': 'Answer', text: answer },
    })),
  };
}

async function load<View extends object>(
  getEntry: GetEntry,
  collection: string,
  slug: string,
  toView: (data: Record<string, unknown>) => View,
): Promise<Loaded<View>> {
  try {
    const { entry, error } = await getEntry(collection, slug);
    if (error || !entry) {
      console.error(`No published entry ${collection}/${slug}`, error ?? '');
      return { ok: false };
    }
    return { ok: true, view: withoutMissing(toView(entry.data as Record<string, unknown>)) };
  } catch (error) {
    console.error(`Could not read ${collection}/${slug}`, error);
    return { ok: false };
  }
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/** A link or button: left out without a label or a destination. */
function labelled(label: unknown, href: string | undefined): SiteLink | undefined {
  const words = text(label);
  return words && href ? { label: words, href } : undefined;
}

/** An editable URL goes into `href`, so a scheme that can run script counts as an empty field. */
function url(value: unknown): string | undefined {
  const address = text(value);
  return address && isSafeHref(address) ? address : undefined;
}

/** The rows of a repeater field. */
function rows(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter((row) => typeof row === 'object' && row !== null) : [];
}

function oneOf<Name extends string>(names: readonly Name[], value: unknown): Name | undefined {
  return names.find((name) => name === value);
}

/** A section of fields only: absent when all of them are empty. */
function section<Fields extends object>(fields: Fields): Fields | undefined {
  const present = withoutMissing(fields);
  return Object.keys(present).length > 0 ? present : undefined;
}

function blocks(value: unknown): TextBlock[] | undefined {
  return Array.isArray(value) && value.length > 0 ? (value as TextBlock[]) : undefined;
}

function withoutMissing<View extends object>(view: View): View {
  return Object.fromEntries(Object.entries(view).filter(([, value]) => value !== undefined)) as View;
}
