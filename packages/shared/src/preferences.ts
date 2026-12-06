import { z } from 'zod';

import { fireAssumptions } from './fire';

/** The most categories the dashboard watchlist may follow. */
export const MAX_WATCHED_CATEGORIES = 20;

/** The most widgets the dashboard layout lists in `order` or in `hidden`. */
export const MAX_DASHBOARD_WIDGETS = 32;

/** The stored preferences document, as JSON text, stays under this many UTF-8 bytes (ADR-0005). */
export const PREFERENCES_MAX_BYTES = 16 * 1024;

const encoder = new TextEncoder();

/** The UTF-8 length of a value's JSON text. */
export function jsonBytes(value: unknown): number {
  return encoder.encode(JSON.stringify(value)).length;
}

/** A list of widget ids: kebab slugs, no repeats, at most {@link MAX_DASHBOARD_WIDGETS}. */
const dashboardWidgetIds = z
  .array(
    z
      .string()
      .max(40)
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  )
  .max(MAX_DASHBOARD_WIDGETS)
  .refine((ids) => new Set(ids).size === ids.length, { message: 'must not repeat an id' });

/**
 * Every preference key with the schema of its value. Each function below walks this record, so adding a key here
 * adds it to the patch, the lenient read and the backup in one place.
 */
export const PREFERENCE_KEYS = {
  /** Ordered category ids the dashboard watchlist follows; absent means the server's top categories. */
  watchedCategoryIds: z
    .array(z.string().min(1).max(64))
    .min(1)
    .max(MAX_WATCHED_CATEGORIES)
    .refine((ids) => new Set(ids).size === ids.length, { message: 'must not repeat an id' }),
  /**
   * Which dashboard widgets show and in what order; absent means every widget, in the default order. The API checks
   * the shape only: the list of widgets lives in the web app, so any client stays compatible with any API version.
   */
  dashboardLayout: z.strictObject({
    order: dashboardWidgetIds,
    hidden: dashboardWidgetIds,
  }),
  /** The FIRE widget's assumptions; absent means every default (`resolveFireAssumptions`). */
  fire: fireAssumptions,
} satisfies Record<string, z.ZodType>;

export type PreferenceKey = keyof typeof PREFERENCE_KEYS;

/** PATCH /settings/preferences: each key replaces the stored one; `null` resets it to its default. */
export const preferencesPatch = z.strictObject(
  Object.fromEntries(Object.entries(PREFERENCE_KEYS).map(([key, schema]) => [key, schema.nullable().optional()])) as {
    [K in PreferenceKey]: z.ZodOptional<z.ZodNullable<(typeof PREFERENCE_KEYS)[K]>>;
  },
);
export type PreferencesPatch = z.infer<typeof preferencesPatch>;

/**
 * What a key reads as when nothing is stored for it. `null` for the watchlist means the server's top categories;
 * `null` for the dashboard layout means every widget, in the default order; `null` for `fire` means the default
 * assumptions.
 */
export const PREFERENCE_DEFAULTS = { watchedCategoryIds: null, dashboardLayout: null, fire: null } as const satisfies {
  [K in PreferenceKey]: z.infer<(typeof PREFERENCE_KEYS)[K]> | null;
};

/** GET and PATCH /settings/preferences: every key, with its default where nothing is stored. */
export type PreferencesDto = {
  [K in PreferenceKey]: z.infer<(typeof PREFERENCE_KEYS)[K]> | null;
};

/**
 * The known keys of a stored value that parse; everything else is dropped. A value that is not a plain object, or
 * is over {@link PREFERENCES_MAX_BYTES}, gives `{}`.
 */
export function cleanPreferences(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  if (jsonBytes(value) > PREFERENCES_MAX_BYTES) return {};
  const clean: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries(PREFERENCE_KEYS)) {
    const parsed = schema.safeParse((value as Record<string, unknown>)[key]);
    if (parsed.success) clean[key] = parsed.data;
  }
  return clean;
}

/** Reads the stored text with defaults; text that does not parse, or a key that does not validate, reads as default. */
export function readPreferences(stored: string | null | undefined): PreferencesDto {
  let value: unknown;
  try {
    value = JSON.parse(stored ?? '');
  } catch {
    value = {};
  }
  return { ...PREFERENCE_DEFAULTS, ...cleanPreferences(value) };
}
