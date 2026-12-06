import { eq, sql, type SQL } from 'drizzle-orm';

import { schema } from '@mt/db';
import { PREFERENCE_KEYS, readPreferences, type PreferencesDto, type PreferencesPatch } from '@mt/shared/preferences';

import type { Db } from './db';

/** The user's preferences with defaults. Never creates a row. */
export async function getPreferences(db: Db, userId: string): Promise<PreferencesDto> {
  const [row] = await db
    .select({ preferences: schema.userSettings.preferences })
    .from(schema.userSettings)
    .where(eq(schema.userSettings.userId, userId));
  return readPreferences(row?.preferences);
}

/** Paths and encoded values of the keys a patch sets, and the paths of the keys it resets. Keys are known ones only. */
function changes(patch: PreferencesPatch) {
  const sets: { path: string; json: string }[] = [];
  const removes: string[] = [];
  for (const key of Object.keys(PREFERENCE_KEYS) as (keyof PreferencesPatch)[]) {
    const value = patch[key];
    if (value === undefined) continue;
    if (value === null) removes.push(`$.${key}`);
    else sets.push({ path: `$.${key}`, json: JSON.stringify(value) });
  }
  return { sets, removes };
}

/**
 * Writes the keys of a patch into the stored document in one upsert (ADR-0005): `json_set` for keys sent with a value,
 * `json_remove` for keys sent as `null`, applied in SQL to the stored document, or to `{}` when the stored text is not
 * valid JSON. An empty patch writes nothing. Answers the preferences as stored afterwards.
 */
export async function patchPreferences(db: Db, userId: string, patch: PreferencesPatch): Promise<PreferencesDto> {
  const { sets, removes } = changes(patch);
  if (sets.length === 0 && removes.length === 0) return getPreferences(db, userId);

  const apply = (doc: SQL): SQL => {
    let expression = doc;
    if (sets.length > 0) {
      const pairs = sql.join(
        sets.map(({ path, json }) => sql`${path}, json(${json})`),
        sql`, `,
      );
      expression = sql`json_set(${expression}, ${pairs})`;
    }
    if (removes.length > 0) {
      expression = sql`json_remove(${expression}, ${sql.join(
        removes.map((path) => sql`${path}`),
        sql`, `,
      )})`;
    }
    return expression;
  };

  const row = await db.get<{ preferences: string }>(sql`
    INSERT INTO user_settings (user_id, preferences)
    VALUES (${userId}, ${apply(sql`'{}'`)})
    ON CONFLICT (user_id) DO UPDATE SET
      preferences = ${apply(sql`CASE WHEN json_valid(preferences) THEN preferences ELSE '{}' END`)}
    RETURNING preferences`);
  return readPreferences(row?.preferences);
}
