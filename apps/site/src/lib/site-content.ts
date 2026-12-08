/**
 * Turns EmDash entries into the view models the pages render. Pages and components depend only on these types.
 *
 * An empty or missing field is left out of the view model, so its element is not rendered, and a field not read here
 * is ignored. A database error or a missing published entry is a failure, never an empty view model.
 */

import { isSafeHref } from 'emdash';

import { links as codeUrls } from '../content/home.ts';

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
    const link = (field: string, href = '') => {
      const label = text(data[field]);
      return label && href ? { label, href } : undefined;
    };
    const present = (links: (SiteLink | undefined)[]) => links.filter((item) => item !== undefined);
    const column = (title: string, links: (SiteLink | undefined)[]): FooterColumn => ({
      title: text(data[title]),
      links: present(links),
    });
    // An editable URL goes into `href`, so a scheme that can run script counts as an empty field.
    const url = (field: string) => {
      const value = text(data[field]);
      return value && isSafeHref(value) ? value : undefined;
    };
    const app = url('app_url');
    const docs = url('docs_url');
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
          link('footer_deploy', url('deploy_url')),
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

function blocks(value: unknown): TextBlock[] | undefined {
  return Array.isArray(value) && value.length > 0 ? (value as TextBlock[]) : undefined;
}

function withoutMissing<View extends object>(view: View): View {
  return Object.fromEntries(Object.entries(view).filter(([, value]) => value !== undefined)) as View;
}
