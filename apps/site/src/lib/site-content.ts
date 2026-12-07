/**
 * Turns EmDash entries into the view models the pages render. Pages depend only on these types.
 *
 * An empty or missing field is left out of the view model, so its element is not rendered, and a field not read here
 * is ignored. A database error or a missing published entry is a failure, never an empty view model.
 */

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

export const legalSlugs = ['privacy', 'terms'] as const;
export type LegalSlug = (typeof legalSlugs)[number];

export function loadLegalPage(getEntry: GetEntry, slug: LegalSlug): Promise<Loaded<LegalPage>> {
  return load(getEntry, 'legal', slug, (data) => ({
    title: text(data.title),
    description: text(data.description),
    body: blocks(data.body),
  }));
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
