import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, notInArray, or, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';
import { NotFoundError } from '@mt/ledger';
import {
  descendantIds,
  NO_ID,
  PIVOT_MEASURES,
  REPORT_GRANULARITIES,
  reportSummary,
  summarizeList,
  TRANSFER_SCAN_DEFAULT_DAYS,
  TRANSFER_SCAN_MAX_DAYS,
  type ReportPart,
} from '@mt/shared';
import { updateTransferBody } from '@mt/shared/transfers';

import type { AppEnv } from '../env';
import { getDb, type Db } from '../lib/db';
import { refundMarksByTransaction } from '../lib/refund-reads';
import { listedRows } from '../lib/report-list';
import { splitsByTransaction } from '../lib/splits';
import { isCounted } from '../lib/stats';
import { trackerMemberFilter } from '../lib/tracker-members';
import { listRowColumns, tagIdsByTransaction, withRowDetails } from '../lib/transaction-rows';
import { dismissTransferPair, forgetDismissedPair } from '../lib/transfer-dismissals';
import { recommendTransferLegs } from '../lib/transfer-recommendations';
import { scanTransferPairs } from '../lib/transfer-scan';
import { readTransferDto } from '../lib/transfers';
import { isoDateTime, moneyString, positiveAmount, validate } from '../lib/validation';

/** Keeps the `IN (...)` list within D1's bound-parameter limit. */
const MAX_BULK_IDS = 100;

/** Keeps the tag insert within D1's bound-parameter limit. */
const MAX_TAGS_PER_TRANSACTION = 20;

const createBody = z.object({
  accountId: z.string().min(1),
  type: z.enum(schema.TRANSACTION_TYPES),
  /** Unsigned, in the account's currency. */
  amount: moneyString,
  /** Unsigned, the same value in the user's base currency. Computed from the exchange rate when omitted. */
  refAmount: moneyString.optional(),
  time: isoDateTime,
  categoryId: z.string().nullish(),
  note: z.string().max(2048).nullish(),
  /** What was actually paid, in `originalCurrencyCode`; the two go together, and null for both clears them. */
  originalAmount: positiveAmount.nullish(),
  originalCurrencyCode: z.string().min(1).nullish(),
  /** Null clears the payee on edit. */
  payeeId: z.string().min(1).nullish(),
  /** The tags of the transaction as a whole; on edit `[]` clears them. */
  tagIds: z.array(z.string().min(1)).max(MAX_TAGS_PER_TRANSACTION).optional(),
  isPlanned: z.boolean().optional(),
  excludeFromStats: z.boolean().optional(),
});

/** The original amount and its currency are both sent, both null or both left out. */
const originalIsPair = (b: { originalAmount?: string | null; originalCurrencyCode?: string | null }) =>
  b.originalAmount === undefined
    ? b.originalCurrencyCode === undefined
    : b.originalCurrencyCode !== undefined && (b.originalAmount === null) === (b.originalCurrencyCode === null);
const originalPairIssue = {
  message: '`originalAmount` and `originalCurrencyCode` go together',
  path: ['originalAmount'],
};

/** Every field is optional; a different `accountId` moves the transaction to that account. */
const updateBody = createBody.partial().refine(originalIsPair, originalPairIssue);

/**
 * Runs the user's automations on the new row. Off unless asked: a row the user types is never overridden, so the app's
 * form does not send it; a client that creates transactions in bulk or on its own may.
 */
const postBody = createBody
  .extend({ applyAutomations: z.boolean().optional() })
  .refine(originalIsPair, originalPairIssue);

const idsBody = z.object({ ids: z.array(z.string().min(1)).min(1).max(MAX_BULK_IDS) });

/** At least one field must be present; `categoryId` and `note` accept null to clear them. */
const bulkUpdateBody = idsBody
  .extend({
    categoryId: z.string().nullable().optional(),
    note: z.string().max(2048).nullable().optional(),
    excludeFromStats: z.boolean().optional(),
  })
  .refine((b) => b.categoryId !== undefined || b.note !== undefined || b.excludeFromStats !== undefined, {
    message: 'nothing to update',
  });

const transferBody = z.object({
  fromAccountId: z.string().min(1),
  toAccountId: z.string().min(1),
  fromAmount: moneyString,
  toAmount: moneyString,
  /** The transferred value in the base currency, computed from `fromAmount` when omitted. */
  refAmount: moneyString.optional(),
  time: isoDateTime,
  note: z.string().max(2048).nullish(),
});

const transferPairBody = z.object({
  expenseId: z.string().min(1),
  incomeId: z.string().min(1),
});

const recommendationsQuery = z.object({
  transactionId: z.string().min(1),
});

const MS_PER_DAY = 86_400_000;

/** `from` and `to` are UTC days, both included. Without `to` the range ends today; without `from` it is the default length. */
const suggestionsQuery = z
  .object({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .transform(({ from, to, ...page }) => {
    const end = Date.parse(to ?? new Date().toISOString().slice(0, 10));
    const start = from === undefined ? end - (TRANSFER_SCAN_DEFAULT_DAYS - 1) * MS_PER_DAY : Date.parse(from);
    return { ...page, from: new Date(start), to: new Date(end + MS_PER_DAY - 1) };
  })
  .refine(({ from, to }) => from <= to, { message: '`from` must not be after `to`', path: ['from'] })
  // `to` is the last instant of its day, so whole days apart round down.
  .refine(({ from, to }) => Math.floor((to.getTime() - from.getTime()) / MS_PER_DAY) <= TRANSFER_SCAN_MAX_DAYS, {
    message: `the range must be at most ${TRANSFER_SCAN_MAX_DAYS} days`,
    path: ['to'],
  });

const listQuery = z.object({
  accountId: z.string().optional(),
  /** Only the trash when `true`; trashed rows are hidden otherwise. */
  trashed: z.enum(['true', 'false']).default('false'),
  /** Inclusive time range. */
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  type: z.enum(schema.TRANSACTION_TYPES).optional(),
  /** Matches the category and all of its subcategories, or with `none` what has no category. */
  categoryId: z.string().optional(),
  /** The category without its subcategories. */
  categoryOnly: z.enum(['true', 'false']).optional(),
  /** Only what counts in statistics. */
  counted: z.enum(['true', 'false']).optional(),
  /** What a report counts under this measure (`TransactionFilters.measure`). */
  measure: z.enum(PIVOT_MEASURES).optional(),
  netPeriod: z.enum(REPORT_GRANULARITIES).optional(),
  /** Inclusive bounds on the unsigned amount in the account's currency. */
  minAmount: moneyString.optional(),
  maxAmount: moneyString.optional(),
  /** Substring of the note, case-insensitive for ASCII letters (SQLite LIKE). */
  q: z.string().trim().min(1).max(200).optional(),
  /** Only transactions carrying this tag, or with `none` no tag. */
  tagId: z.string().optional(),
  /** `none` is no payee. */
  payeeId: z.string().optional(),
  /** Only the members of this transaction group. */
  groupId: z.string().optional(),
  /** Only the members of this tracker. */
  trackerId: z.string().optional(),
  isPlanned: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  /** Cursor from the previous page's `nextCursor`. */
  cursor: z.string().optional(),
});

/** The list's filters: the summary describes the same rows, so it takes the query minus the paging. */
const summaryQuery = listQuery.omit({ limit: true, cursor: true, trashed: true }).extend({
  /** The trash has no totals. */
  trashed: z.literal('false').optional(),
});

/** The row as the list returns it, tags, splits and refund mark included, so a save answers with what a reload would show. */
async function readTransactionDto(db: Db, userId: string, id: string) {
  const t = schema.transactions;
  const [row] = await db
    .select()
    .from(t)
    .where(and(eq(t.id, id), eq(t.userId, userId)));
  if (!row) throw new NotFoundError(`transaction ${id}`);
  const [tagIds, splits, refunds, [item]] = await Promise.all([
    tagIdsByTransaction(db, [id]),
    splitsByTransaction(db, [id]),
    refundMarksByTransaction(db, userId, [id]),
    db
      .select({ groupId: schema.transactionGroupItems.groupId })
      .from(schema.transactionGroupItems)
      .where(eq(schema.transactionGroupItems.transactionId, id)),
  ]);
  return {
    ...row,
    tagIds: tagIds.get(id) ?? [],
    splits: splits.get(id) ?? [],
    refund: refunds.get(id) ?? null,
    groupId: item?.groupId ?? null,
  };
}

/** Escapes `%`, `_` and the escape character so user text matches literally in a LIKE pattern. */
function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/** Cursor = `<time ms>:<id>` of the last row; pages are ordered by time, then id, descending. */
function decodeCursor(cursor: string | undefined): { time: number; id: string } | null {
  if (!cursor) return null;
  const [time, id] = cursor.split(':');
  const ms = Number(time);
  return id && Number.isFinite(ms) ? { time: ms, id } : null;
}

/**
 * The conditions every list view shares, paging aside: the page and its summary are the same rows. Resolves the
 * category filter to the category and its subcategories, which the summary needs for split shares. Under `measure`,
 * `report` holds what each listed transaction adds to the figure, under the category the reports file it under.
 */
async function listFilter(
  db: Db,
  userId: string,
  query: Omit<z.infer<typeof listQuery>, 'limit' | 'cursor' | 'trashed'> & { trashed?: 'true' | 'false' },
) {
  const t = schema.transactions;
  const s = schema.transactionSplits;
  let categoryIds: (string | null)[] | undefined;
  if (query.categoryId === NO_ID) categoryIds = [null];
  else if (query.categoryId && query.categoryOnly === 'true') categoryIds = [query.categoryId];
  else if (query.categoryId) {
    const nodes = await db
      .select({ id: schema.categories.id, parentId: schema.categories.parentId, type: schema.categories.type })
      .from(schema.categories)
      .where(eq(schema.categories.userId, userId));
    categoryIds = [query.categoryId, ...descendantIds(query.categoryId, nodes)];
  }

  /** A split transaction matches through the categories of its splits. */
  const inCategories = () => {
    if (!categoryIds) return undefined;
    // A new builder for each subquery: `where` changes the builder it is called on.
    const split = () => db.select({ id: s.transactionId }).from(s);
    if (query.categoryId === NO_ID) {
      return or(
        and(isNull(t.categoryId), notInArray(t.id, split())),
        inArray(t.id, split().where(isNull(s.categoryId))),
      );
    }
    const ids = categoryIds as string[];
    return or(inArray(t.categoryId, ids), inArray(t.id, split().where(inArray(s.categoryId, ids))));
  };

  const shared = and(
    eq(t.userId, userId),
    query.accountId ? eq(t.accountId, query.accountId) : undefined,
    query.from ? gte(t.time, new Date(query.from)) : undefined,
    query.to ? lte(t.time, new Date(query.to)) : undefined,
    query.type ? eq(t.type, query.type) : undefined,
    // Amounts are TEXT decimals; the numeric cast is only used to compare against a bound, never to compute.
    query.minAmount ? sql`CAST(${t.amount} AS REAL) >= CAST(${query.minAmount} AS REAL)` : undefined,
    query.maxAmount ? sql`CAST(${t.amount} AS REAL) <= CAST(${query.maxAmount} AS REAL)` : undefined,
    query.q ? sql`${t.note} LIKE ${`%${escapeLike(query.q)}%`} ESCAPE '\\'` : undefined,
    query.isPlanned ? eq(t.isPlanned, query.isPlanned === 'true') : undefined,
    query.counted === 'true' ? isCounted(db, userId) : undefined,
    query.groupId
      ? inArray(
          t.id,
          db
            .select({ id: schema.transactionGroupItems.transactionId })
            .from(schema.transactionGroupItems)
            .where(eq(schema.transactionGroupItems.groupId, query.groupId)),
        )
      : undefined,
    query.trackerId ? await trackerMemberFilter(db, userId, query.trackerId) : undefined,
    query.trashed === 'true' ? isNotNull(t.deletedAt) : isNull(t.deletedAt),
  );

  if (query.measure) {
    const { where, parts } = await listedRows(db, userId, { ...query, measure: query.measure }, categoryIds, shared);
    return { where, categoryIds, report: { measure: query.measure, parts } };
  }

  const tags = schema.transactionTags;
  const tagged = db.select({ id: tags.transactionId }).from(tags);
  const where = and(
    shared,
    inCategories(),
    query.payeeId ? (query.payeeId === NO_ID ? isNull(t.payeeId) : eq(t.payeeId, query.payeeId)) : undefined,
    query.tagId
      ? query.tagId === NO_ID
        ? notInArray(t.id, tagged)
        : inArray(t.id, tagged.where(eq(tags.tagId, query.tagId)))
      : undefined,
  );
  return { where, categoryIds, report: undefined };
}

export const transactionsRoute = new Hono<AppEnv>()
  .get('/transactions', validate('query', listQuery), async (c) => {
    const query = c.req.valid('query');
    const cursor = decodeCursor(query.cursor);
    const t = schema.transactions;
    const db = getDb(c.env.DB);
    const userId = c.get('userId');

    const { where, report } = await listFilter(db, userId, query);
    const cursorCondition = cursor
      ? or(lt(t.time, new Date(cursor.time)), and(eq(t.time, new Date(cursor.time)), lt(t.id, cursor.id)))
      : undefined;

    const rows = await db
      .select(listRowColumns)
      .from(t)
      .where(and(where, cursorCondition))
      .orderBy(desc(t.time), desc(t.id))
      .limit(query.limit + 1);

    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const items = await withRowDetails(db, userId, page);
    const parts = new Map<string, ReportPart[]>();
    for (const { transactionId, ...part } of report?.parts ?? []) {
      const own = parts.get(transactionId);
      if (own) own.push(part);
      else parts.set(transactionId, [part]);
    }

    return c.json({
      items: report ? items.map((item) => ({ ...item, reportParts: parts.get(item.id) })) : items,
      nextCursor: rows.length > query.limit && last ? `${last.time.getTime()}:${last.id}` : null,
    });
  })
  /**
   * The count and sums of every row the list would show for these filters, over all pages: a transfer counts once and
   * apart from income and expense, and under a category filter a split counts only its share in those categories.
   * Under `measure` it is the report's figure instead: what the report counts, netted (`reportSummary`).
   */
  .get('/transactions/summary', validate('query', summaryQuery), async (c) => {
    const userId = c.get('userId');
    const db = getDb(c.env.DB);
    const t = schema.transactions;
    const query = c.req.valid('query');
    const { where, categoryIds, report } = await listFilter(db, userId, query);
    if (report) return c.json(reportSummary(report.parts, report.measure, query.netPeriod));
    const rows = await db
      .select({ id: t.id, type: t.type, amount: t.amount, refAmount: t.refAmount, transferId: t.transferId })
      .from(t)
      .where(where);

    // Only a category filter needs the splits, and one query reads them for every matching row.
    const splits = new Map<string, { categoryId: string | null; amount: string }[]>();
    if (categoryIds) {
      const s = schema.transactionSplits;
      const splitRows = await db
        .select({ transactionId: s.transactionId, categoryId: s.categoryId, amount: s.amount })
        .from(s)
        .where(inArray(s.transactionId, db.select({ id: t.id }).from(t).where(where)))
        .orderBy(asc(s.position));
      for (const { transactionId, ...part } of splitRows)
        splits.set(transactionId, [...(splits.get(transactionId) ?? []), part]);
    }

    return c.json(
      summarizeList(
        rows.map(({ id, ...row }) => ({ ...row, splits: splits.get(id) ?? [] })),
        { categoryIds },
      ),
    );
  })
  /**
   * One request saves the row, its payee and its tags. `LedgerDO` checks ownership and, without `refAmount`, prices the
   * amount inside its write queue, so a concurrent revaluation cannot leave a value in the old base currency.
   */
  .post('/transactions', validate('json', postBody), async (c) => {
    const userId = c.get('userId');
    const { tagIds, ...body } = c.req.valid('json');
    const id = await c.env.LEDGER.getByName(userId).createTransaction({
      ...body,
      ...(tagIds && { tagIds: [...new Set(tagIds)] }),
    });
    return c.json(await readTransactionDto(getDb(c.env.DB), userId, id), 201);
  })
  .patch('/transactions/:id', validate('json', updateBody), async (c) => {
    const userId = c.get('userId');
    const id = c.req.param('id');
    const { tagIds, ...body } = c.req.valid('json');
    const result = await c.env.LEDGER.getByName(userId).updateTransaction({
      id,
      ...body,
      ...(tagIds && { tagIds: [...new Set(tagIds)] }),
    });
    // The splits add up to the amount, so the amount can change only after they are removed.
    if (!result.ok) return c.json({ error: result.error }, result.error === 'planned_flip_not_allowed' ? 422 : 409);
    return c.json(await readTransactionDto(getDb(c.env.DB), userId, id));
  })
  /**
   * Sets a category, a note or the stats flag on many rows. Transfer legs are skipped: a transfer is changed only
   * through `/transfers/:transferId`, which keeps both legs in step.
   */
  .post('/transactions/bulk-update', validate('json', bulkUpdateBody), async (c) => {
    return c.json(await c.env.LEDGER.getByName(c.get('userId')).bulkUpdateTransactions(c.req.valid('json')));
  })
  .post('/transactions/bulk-trash', validate('json', idsBody), async (c) => {
    return c.json(await c.env.LEDGER.getByName(c.get('userId')).trashTransactions(c.req.valid('json').ids));
  })
  .post('/transactions/bulk-restore', validate('json', idsBody), async (c) => {
    return c.json(await c.env.LEDGER.getByName(c.get('userId')).restoreTransactions(c.req.valid('json').ids));
  })
  .post('/transactions/bulk-delete', validate('json', idsBody), async (c) => {
    return c.json(await c.env.LEDGER.getByName(c.get('userId')).deleteTrashedTransactions(c.req.valid('json').ids));
  })
  .post('/transactions/:id/trash', async (c) => {
    await c.env.LEDGER.getByName(c.get('userId')).trashTransaction(c.req.param('id'));
    return c.body(null, 204);
  })
  .post('/transactions/:id/restore', async (c) => {
    await c.env.LEDGER.getByName(c.get('userId')).restoreTransaction(c.req.param('id'));
    return c.body(null, 204);
  })
  /** Without `refAmount`, `LedgerDO` prices the source amount in its write queue, in the base currency current then. */
  .post('/transfers', validate('json', transferBody), async (c) => {
    const result = await c.env.LEDGER.getByName(c.get('userId')).createTransfer(c.req.valid('json'));
    return c.json(result, 201);
  })
  /** Makes an existing expense and income on two accounts the legs of one transfer; answers the transfer. */
  .post('/transfers/link', validate('json', transferPairBody), async (c) => {
    const userId = c.get('userId');
    const { transferId } = await c.env.LEDGER.getByName(userId).linkTransfer(c.req.valid('json'));
    return c.json(await readTransferDto(getDb(c.env.DB), userId, transferId));
  })
  /** Turns a transfer that is not in the trash back into an ordinary expense and income; answers both. */
  .post('/transfers/:transferId/unlink', async (c) => {
    const userId = c.get('userId');
    const { expenseId, incomeId } = await c.env.LEDGER.getByName(userId).unlinkTransfer(c.req.param('transferId'));
    const db = getDb(c.env.DB);
    const [expense, income] = await Promise.all([
      readTransactionDto(db, userId, expenseId),
      readTransactionDto(db, userId, incomeId),
    ]);
    return c.json({ expense, income });
  })
  /** The transfer suggestions for one transaction: the likely other legs of a transfer with it, best first. Reads only. */
  .get('/transfers/recommendations', validate('query', recommendationsQuery), async (c) => {
    const { transactionId } = c.req.valid('query');
    return c.json(await recommendTransferLegs(getDb(c.env.DB), c.get('userId'), transactionId));
  })
  /** Scans a range of days for expense and income pairs that look like transfers, paged by expense. Reads only. */
  .get('/transfers/suggestions', validate('query', suggestionsQuery), async (c) => {
    return c.json(await scanTransferPairs(getDb(c.env.DB), c.get('userId'), c.req.valid('query')));
  })
  /** Remembers that a suggested pair is not a transfer, so it is not suggested again. */
  .post('/transfers/suggestions/dismissals', validate('json', transferPairBody), async (c) => {
    await dismissTransferPair(getDb(c.env.DB), c.get('userId'), c.req.valid('json'));
    return c.body(null, 204);
  })
  .delete('/transfers/suggestions/dismissals', validate('json', transferPairBody), async (c) => {
    await forgetDismissedPair(getDb(c.env.DB), c.get('userId'), c.req.valid('json'));
    return c.body(null, 204);
  })
  .get('/transfers/:transferId', async (c) => {
    return c.json(await readTransferDto(getDb(c.env.DB), c.get('userId'), c.req.param('transferId')));
  })
  /** Edits both legs and every affected account balance in one atomic step; answers the whole transfer. */
  .patch('/transfers/:transferId', validate('json', updateTransferBody), async (c) => {
    const userId = c.get('userId');
    const transferId = c.req.param('transferId');
    const { time, ...body } = c.req.valid('json');
    await c.env.LEDGER.getByName(userId).updateTransfer(transferId, {
      ...body,
      ...(time !== undefined && { time: new Date(time) }),
    });
    return c.json(await readTransferDto(getDb(c.env.DB), userId, transferId));
  })
  /** Deletes a transfer for good; only a transfer in the trash qualifies (409 otherwise). */
  .delete('/transfers/:transferId', async (c) => {
    await c.env.LEDGER.getByName(c.get('userId')).deleteTransfer(c.req.param('transferId'));
    return c.body(null, 204);
  })
  /** A transfer is trashed and restored as a whole: both legs and both balances move together. */
  .post('/transfers/:transferId/trash', async (c) => {
    await c.env.LEDGER.getByName(c.get('userId')).setTransferTrashed(c.req.param('transferId'), true);
    return c.body(null, 204);
  })
  .post('/transfers/:transferId/restore', async (c) => {
    await c.env.LEDGER.getByName(c.get('userId')).setTransferTrashed(c.req.param('transferId'), false);
    return c.body(null, 204);
  });
