// Follows MoneyMatter's trackers (AGPL-3.0, see NOTICE.md).
import { eq, sql, type SQL } from 'drizzle-orm';

import { schema } from '@mt/db';
import { descendantIds } from '@mt/shared';

import type { Db } from './db';

export interface TrackerRules {
  /** `[trackerId, categoryId]` pairs as JSON: each tracker's categories with their subcategories, bound as one parameter. */
  json: string;
  /** The categories each tracker lists, as stored. */
  listed: Map<string, string[]>;
  /** The categories each tracker follows: the listed ones and every category below them. */
  followed: Map<string, Set<string>>;
}

/** The category rules of the user's trackers (or of one), with each category expanded to its subtree. */
export async function loadRules(db: Db, userId: string, trackerId?: string): Promise<TrackerRules> {
  const [links, nodes] = await Promise.all([
    db
      .select({ trackerId: schema.trackerCategories.trackerId, categoryId: schema.trackerCategories.categoryId })
      .from(schema.trackerCategories)
      .innerJoin(schema.trackers, eq(schema.trackers.id, schema.trackerCategories.trackerId))
      .where(
        trackerId
          ? sql`${schema.trackers.userId} = ${userId} AND ${schema.trackers.id} = ${trackerId}`
          : eq(schema.trackers.userId, userId),
      ),
    db
      .select({ id: schema.categories.id, parentId: schema.categories.parentId, type: schema.categories.type })
      .from(schema.categories)
      .where(eq(schema.categories.userId, userId)),
  ]);
  const listed = new Map<string, string[]>();
  const followed = new Map<string, Set<string>>();
  for (const { trackerId: id, categoryId } of links) {
    listed.set(id, [...(listed.get(id) ?? []), categoryId]);
    const set = followed.get(id) ?? new Set<string>();
    for (const category of [categoryId, ...descendantIds(categoryId, nodes)]) set.add(category);
    followed.set(id, set);
  }
  const pairs = [...followed].flatMap(([id, categories]) => [...categories].map((category) => [id, category]));
  return { json: JSON.stringify(pairs), listed, followed };
}

/**
 * The members of the user's trackers (or of one) as `(tracker_id, transaction_id, picked)` rows, trashed ones
 * included: a hand-picked link that is not excluded, or, for an auto-add tracker, a transaction (not a transfer leg,
 * no link of its own) whose UTC day is inside the range and that is in a followed category, or, when it is split,
 * has a part in one (the split replaces its own category; see `autoAddMatches` in @mt/shared).
 */
export function memberQuery(userId: string, trackerId: string | undefined, rulesJson: string): SQL {
  const only = trackerId ? sql`AND k.id = ${trackerId}` : sql``;
  return sql`
    SELECT l.tracker_id AS tracker_id, l.transaction_id AS transaction_id, 1 AS picked
    FROM tracker_transactions l JOIN trackers k ON k.id = l.tracker_id
    WHERE k.user_id = ${userId} ${only} AND l.excluded = 0
    UNION ALL
    SELECT k.id AS tracker_id, t.id AS transaction_id, 0 AS picked
    FROM trackers k JOIN transactions t ON t.user_id = k.user_id AND t.transfer_id IS NULL
    WHERE k.user_id = ${userId} ${only} AND k.auto_add = 1
      AND (k.start_date IS NULL OR t.time >= CAST(strftime('%s', k.start_date) AS INTEGER) * 1000)
      AND (k.end_date IS NULL OR t.time < (CAST(strftime('%s', k.end_date) AS INTEGER) + 86400) * 1000)
      AND NOT EXISTS (SELECT 1 FROM tracker_transactions l WHERE l.tracker_id = k.id AND l.transaction_id = t.id)
      AND ((NOT EXISTS (SELECT 1 FROM transaction_splits s WHERE s.transaction_id = t.id)
            AND t.category_id IN (SELECT json_extract(e.value, '$[1]') FROM json_each(${rulesJson}) e
                                  WHERE json_extract(e.value, '$[0]') = k.id))
           OR EXISTS (SELECT 1 FROM transaction_splits s
                      JOIN json_each(${rulesJson}) e ON json_extract(e.value, '$[1]') = s.category_id
                        AND json_extract(e.value, '$[0]') = k.id
                      WHERE s.transaction_id = t.id))`;
}

/** The list filter for one tracker: the transactions that are its members. */
export async function trackerMemberFilter(db: Db, userId: string, trackerId: string): Promise<SQL> {
  const rules = await loadRules(db, userId, trackerId);
  return sql`${schema.transactions.id} IN (SELECT transaction_id FROM (${memberQuery(userId, trackerId, rules.json)}))`;
}
