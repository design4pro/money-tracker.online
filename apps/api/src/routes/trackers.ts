// Follows MoneyMatter's trackers (AGPL-3.0, see NOTICE.md).
import { asc, eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Context } from 'hono';

import { schema } from '@mt/db';
import { NotFoundError } from '@mt/ledger';
import {
  trackerBody,
  trackerFigures,
  trackerMemberRows,
  trackerPatchBody,
  trackerProblem,
  trackerTransactionsBody,
  type SplitPart,
  type TrackerDto,
  type TrackerMember,
} from '@mt/shared';

import type { AppEnv } from '../env';
import { getDb, type Db } from '../lib/db';
import { findRate } from '../lib/rates';
import { loadRules, memberQuery } from '../lib/tracker-members';
import { validate } from '../lib/validation';

/** A refusal with a stable code. */
class Refusal extends Error {
  constructor(readonly body: { error: string } & Record<string, unknown>) {
    super(body.error);
  }
}

/** Runs a handler and turns its refusals into 422 responses; every other error goes to the app's error handler. */
async function refusing(c: Context<AppEnv>, run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Refusal) return c.json(error.body, 422);
    throw error;
  }
}

const newId = () => crypto.randomUUID().replaceAll('-', '');
const json = (values: readonly string[]) => JSON.stringify(values);
const nowMs = () => Date.now();

interface MemberRow {
  tracker_id: string;
  picked: number;
  id: string;
  type: 'income' | 'expense';
  amount: string;
  ref_amount: string;
  is_planned: number;
  exclude_from_stats: number;
  account_excluded: number;
  split_category_id: string | null;
  split_amount: string | null;
}

/** The members of the user's trackers (or one), live and not a transfer leg, one row per split part. */
async function readMemberRows(db: Db, userId: string, trackerId: string | undefined, rulesJson: string) {
  return db.all<MemberRow>(sql`
    WITH member AS (${memberQuery(userId, trackerId, rulesJson)})
    SELECT m.tracker_id, m.picked, t.id, t.type, t.amount, t.ref_amount, t.is_planned, t.exclude_from_stats,
           a.exclude_from_stats AS account_excluded, s.category_id AS split_category_id, s.amount AS split_amount
    FROM member m
    JOIN transactions t ON t.id = m.transaction_id AND t.user_id = ${userId}
      AND t.deleted_at IS NULL AND t.transfer_id IS NULL
    JOIN accounts a ON a.id = t.account_id
    LEFT JOIN transaction_splits s ON s.transaction_id = t.id
    ORDER BY m.tracker_id, t.id, s.position`);
}

/** The user's trackers (or one) with the figures of their members, oldest first. */
async function readTrackers(db: Db, userId: string, isDemo: boolean, trackerId?: string): Promise<TrackerDto[]> {
  const k = schema.trackers;
  const [rows, rules, [settings]] = await Promise.all([
    db
      .select()
      .from(k)
      .where(trackerId ? sql`${k.userId} = ${userId} AND ${k.id} = ${trackerId}` : eq(k.userId, userId))
      .orderBy(asc(k.createdAt), asc(k.id)),
    loadRules(db, userId, trackerId),
    db
      .select({ code: schema.userSettings.baseCurrencyCode })
      .from(schema.userSettings)
      .where(eq(schema.userSettings.userId, userId)),
  ]);
  if (rows.length === 0) return [];
  const baseCode = settings?.code ?? null;
  const [base] = baseCode
    ? await db
        .select({ decimals: schema.currencies.decimals })
        .from(schema.currencies)
        .where(eq(schema.currencies.code, baseCode))
    : [undefined];

  const memberRows = await readMemberRows(db, userId, trackerId, rules.json);
  const byTracker = new Map<string, Map<string, { counted: boolean; member: TrackerMember }>>();
  for (const row of memberRows) {
    const transactions = byTracker.get(row.tracker_id) ?? new Map();
    byTracker.set(row.tracker_id, transactions);
    let entry = transactions.get(row.id);
    if (!entry) {
      entry = {
        counted: !row.is_planned && !row.exclude_from_stats && !row.account_excluded,
        member: {
          type: row.type,
          amount: row.amount,
          refAmount: row.ref_amount,
          handPicked: row.picked === 1,
          splits: [],
        },
      };
      transactions.set(row.id, entry);
    }
    if (row.split_amount !== null) {
      entry.member.splits.push({ categoryId: row.split_category_id, amount: row.split_amount } satisfies SplitPart);
    }
  }

  // A limit in another currency is converted at the newest stored rate, looked up once per currency.
  const today = new Date().toISOString().slice(0, 10);
  const rateOf = new Map<string, Promise<string | null>>();
  const rateFor = (currencyCode: string) => {
    if (!baseCode || currencyCode === baseCode) return Promise.resolve('1');
    if (!rateOf.has(currencyCode)) {
      rateOf.set(
        currencyCode,
        findRate(db, currencyCode, baseCode, today, { includeSample: isDemo }).then((quote) => quote?.rate ?? null),
      );
    }
    return rateOf.get(currencyCode)!;
  };

  return Promise.all(
    rows.map(async (row) => {
      const entries = [...(byTracker.get(row.id)?.values() ?? [])];
      const counted = entries.filter((entry) => entry.counted).map((entry) => entry.member);
      const limit =
        row.limitAmount !== null && row.limitCurrencyCode !== null
          ? { amount: row.limitAmount, currencyCode: row.limitCurrencyCode }
          : null;
      const figures = trackerFigures({
        rows: trackerMemberRows(counted, rules.followed.get(row.id) ?? new Set()),
        limit: limit?.amount ?? null,
        rate: limit ? await rateFor(limit.currencyCode) : null,
        decimals: base?.decimals ?? 2,
      });
      return {
        id: row.id,
        name: row.name,
        autoAdd: row.autoAdd,
        categoryIds: rules.listed.get(row.id) ?? [],
        startDate: row.startDate,
        endDate: row.endDate,
        limit,
        archived: row.archivedAt !== null,
        count: entries.length,
        ...figures,
        baseCurrencyCode: baseCode,
      } satisfies TrackerDto;
    }),
  );
}

async function readTracker(db: Db, userId: string, isDemo: boolean, trackerId: string): Promise<TrackerDto> {
  const [tracker] = await readTrackers(db, userId, isDemo, trackerId);
  if (!tracker) throw new NotFoundError(`tracker ${trackerId}`);
  return tracker;
}

/** The categories must all be the user's, else `NotFoundError`; returns them without duplicates. */
async function requireCategories(db: D1Database, userId: string, categoryIds: readonly string[]): Promise<string[]> {
  const unique = [...new Set(categoryIds)];
  if (unique.length === 0) return unique;
  const row = await db
    .prepare('SELECT COUNT(*) AS n FROM categories WHERE user_id = ? AND id IN (SELECT value FROM json_each(?))')
    .bind(userId, json(unique))
    .first<{ n: number }>();
  if ((row?.n ?? 0) !== unique.length) throw new NotFoundError('category');
  return unique;
}

async function requireCurrency(db: D1Database, code: string): Promise<void> {
  const row = await db.prepare('SELECT 1 AS found FROM currencies WHERE code = ?').bind(code).first();
  if (!row) throw new Refusal({ error: 'unknown_currency' });
}

/** Every id must be one of the user's transactions and none a transfer leg; the ids without duplicates. */
async function requireTransactions(db: D1Database, userId: string, requested: readonly string[]): Promise<string[]> {
  const unique = [...new Set(requested)];
  const { results } = await db
    .prepare('SELECT id, transfer_id FROM transactions WHERE user_id = ? AND id IN (SELECT value FROM json_each(?))')
    .bind(userId, json(unique))
    .all<{ id: string; transfer_id: string | null }>();
  if (results.length !== unique.length) throw new NotFoundError('transaction');
  if (results.some((row) => row.transfer_id !== null)) throw new Refusal({ error: 'transfer_not_allowed' });
  return unique;
}

/** The user's tracker with what the writes need to know about it, or `NotFoundError`. */
async function requireTracker(db: D1Database, userId: string, trackerId: string) {
  const row = await db
    .prepare(
      `SELECT id, name, auto_add, start_date, end_date, limit_amount, limit_currency_code, archived_at
       FROM trackers WHERE id = ? AND user_id = ?`,
    )
    .bind(trackerId, userId)
    .first<{
      id: string;
      name: string;
      auto_add: number;
      start_date: string | null;
      end_date: string | null;
      limit_amount: string | null;
      limit_currency_code: string | null;
      archived_at: number | null;
    }>();
  if (!row) throw new NotFoundError(`tracker ${trackerId}`);
  return row;
}

const insertCategories = (db: D1Database, userId: string, trackerId: string, categoryIds: readonly string[]) =>
  db
    .prepare(
      `INSERT INTO tracker_categories (tracker_id, category_id)
       SELECT ?1, id FROM categories WHERE user_id = ?2 AND id IN (SELECT value FROM json_each(?3))
         AND EXISTS (SELECT 1 FROM trackers WHERE id = ?1 AND user_id = ?2)`,
    )
    .bind(trackerId, userId, json(categoryIds));

const touch = (db: D1Database, userId: string, trackerId: string) =>
  db
    .prepare("UPDATE trackers SET updated_at = unixepoch('subsec') * 1000 WHERE id = ? AND user_id = ?")
    .bind(trackerId, userId);

export const trackersRoute = new Hono<AppEnv>()
  .get('/trackers', async (c) => c.json(await readTrackers(getDb(c.env.DB), c.get('userId'), c.get('isDemo'))))
  .get('/trackers/:id', async (c) =>
    c.json(await readTracker(getDb(c.env.DB), c.get('userId'), c.get('isDemo'), c.req.param('id'))),
  )
  /**
   * Tracker writes change no amount or balance, so they are plain D1 batches rather than `LedgerDO` tasks; each
   * insert re-checks ownership in SQL, so a category or transaction deleted in between is skipped, never a foreign
   * key error.
   */
  .post('/trackers', validate('json', trackerBody), (c) =>
    refusing(c, async () => {
      const db = c.env.DB;
      const userId = c.get('userId');
      const body = c.req.valid('json');
      const problem = trackerProblem(body);
      if (problem) throw new Refusal({ error: problem });
      if (body.limit) await requireCurrency(db, body.limit.currencyCode);
      const categoryIds = await requireCategories(db, userId, body.categoryIds);

      const trackerId = newId();
      await db.batch([
        db
          .prepare(
            `INSERT INTO trackers (id, user_id, name, auto_add, start_date, end_date, limit_amount, limit_currency_code)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            trackerId,
            userId,
            body.name,
            body.autoAdd ? 1 : 0,
            body.startDate,
            body.endDate,
            body.limit?.amount ?? null,
            body.limit?.currencyCode ?? null,
          ),
        insertCategories(db, userId, trackerId, categoryIds),
      ]);
      return c.json(await readTracker(getDb(db), userId, c.get('isDemo'), trackerId), 201);
    }),
  )
  .patch('/trackers/:id', validate('json', trackerPatchBody), (c) =>
    refusing(c, async () => {
      const db = c.env.DB;
      const userId = c.get('userId');
      const trackerId = c.req.param('id');
      const body = c.req.valid('json');
      const existing = await requireTracker(db, userId, trackerId);
      const stored = (await loadRules(getDb(db), userId, trackerId)).listed.get(trackerId) ?? [];

      const merged = {
        autoAdd: body.autoAdd ?? existing.auto_add === 1,
        categoryIds: body.categoryIds ?? stored,
        startDate: body.startDate !== undefined ? body.startDate : existing.start_date,
        endDate: body.endDate !== undefined ? body.endDate : existing.end_date,
      };
      const problem = trackerProblem(merged);
      if (problem) throw new Refusal({ error: problem });
      if (body.limit) await requireCurrency(db, body.limit.currencyCode);
      const categoryIds = body.categoryIds ? await requireCategories(db, userId, body.categoryIds) : null;

      const sets: [string, unknown][] = [
        ...(body.name !== undefined ? [['name', body.name] as [string, unknown]] : []),
        ...(body.autoAdd !== undefined ? [['auto_add', body.autoAdd ? 1 : 0] as [string, unknown]] : []),
        ...(body.startDate !== undefined ? [['start_date', body.startDate] as [string, unknown]] : []),
        ...(body.endDate !== undefined ? [['end_date', body.endDate] as [string, unknown]] : []),
        ...(body.limit !== undefined
          ? [
              ['limit_amount', body.limit?.amount ?? null] as [string, unknown],
              ['limit_currency_code', body.limit?.currencyCode ?? null] as [string, unknown],
            ]
          : []),
        ...(body.archived !== undefined
          ? [['archived_at', body.archived ? (existing.archived_at ?? nowMs()) : null] as [string, unknown]]
          : []),
      ];
      await db.batch([
        db
          .prepare(
            `UPDATE trackers SET ${[...sets.map(([column]) => `${column} = ?`), "updated_at = unixepoch('subsec') * 1000"].join(', ')}
             WHERE id = ? AND user_id = ?`,
          )
          .bind(...sets.map(([, value]) => value), trackerId, userId),
        ...(categoryIds
          ? [
              db
                .prepare(
                  'DELETE FROM tracker_categories WHERE tracker_id = ? AND EXISTS (SELECT 1 FROM trackers WHERE id = ? AND user_id = ?)',
                )
                .bind(trackerId, trackerId, userId),
              insertCategories(db, userId, trackerId, categoryIds),
            ]
          : []),
      ]);
      return c.json(await readTracker(getDb(db), userId, c.get('isDemo'), trackerId));
    }),
  )
  /** Deleting a tracker removes its categories and links (cascade); the transactions stay. */
  .delete('/trackers/:id', async (c) => {
    const deleted = await c.env.DB.prepare('DELETE FROM trackers WHERE id = ? AND user_id = ? RETURNING id')
      .bind(c.req.param('id'), c.get('userId'))
      .first();
    if (!deleted) throw new NotFoundError(`tracker ${c.req.param('id')}`);
    return c.body(null, 204);
  })
  /** Hand-picks transactions; adding one that was removed from an auto-add tracker clears its exclusion. */
  .post('/trackers/:id/add', validate('json', trackerTransactionsBody), (c) =>
    refusing(c, async () => {
      const db = c.env.DB;
      const userId = c.get('userId');
      const trackerId = c.req.param('id');
      await requireTracker(db, userId, trackerId);
      const ids = await requireTransactions(db, userId, c.req.valid('json').transactionIds);
      await db.batch([
        db
          .prepare(
            `INSERT INTO tracker_transactions (tracker_id, transaction_id, excluded)
             SELECT ?1, id, 0 FROM transactions WHERE user_id = ?2 AND transfer_id IS NULL
               AND id IN (SELECT value FROM json_each(?3))
               AND EXISTS (SELECT 1 FROM trackers WHERE id = ?1 AND user_id = ?2)
             ON CONFLICT (tracker_id, transaction_id) DO UPDATE SET excluded = 0`,
          )
          .bind(trackerId, userId, json(ids)),
        touch(db, userId, trackerId),
      ]);
      return c.json(await readTracker(getDb(db), userId, c.get('isDemo'), trackerId));
    }),
  )
  /**
   * Takes transactions out. An auto-add tracker stores an exclusion, so auto-add never brings them back; a
   * hand-picked tracker just forgets them.
   */
  .post('/trackers/:id/remove', validate('json', trackerTransactionsBody), (c) =>
    refusing(c, async () => {
      const db = c.env.DB;
      const userId = c.get('userId');
      const trackerId = c.req.param('id');
      const tracker = await requireTracker(db, userId, trackerId);
      const ids = await requireTransactions(db, userId, c.req.valid('json').transactionIds);
      await db.batch([
        tracker.auto_add === 1
          ? db
              .prepare(
                `INSERT INTO tracker_transactions (tracker_id, transaction_id, excluded)
                 SELECT ?1, id, 1 FROM transactions WHERE user_id = ?2 AND transfer_id IS NULL
                   AND id IN (SELECT value FROM json_each(?3))
                   AND EXISTS (SELECT 1 FROM trackers WHERE id = ?1 AND user_id = ?2)
                 ON CONFLICT (tracker_id, transaction_id) DO UPDATE SET excluded = 1`,
              )
              .bind(trackerId, userId, json(ids))
          : db
              .prepare(
                `DELETE FROM tracker_transactions
                 WHERE tracker_id = ?1 AND transaction_id IN (SELECT value FROM json_each(?3))
                   AND EXISTS (SELECT 1 FROM trackers WHERE id = ?1 AND user_id = ?2)`,
              )
              .bind(trackerId, userId, json(ids)),
        touch(db, userId, trackerId),
      ]);
      return c.json(await readTracker(getDb(db), userId, c.get('isDemo'), trackerId));
    }),
  );
