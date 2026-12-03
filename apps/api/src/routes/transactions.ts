import { and, desc, eq, getTableColumns, gte, inArray, isNotNull, isNull, lt, lte, or, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';
import { NotFoundError } from '@mt/ledger';
import { descendantIds } from '@mt/shared';
import { updateTransferBody } from '@mt/shared/transfers';

import type { AppEnv } from '../env';
import { getDb, type Db } from '../lib/db';
import { assertOwnCategory } from '../lib/ownership';
import { accountCurrency, computeRefAmount } from '../lib/ref-amount';
import { hasSplits, splitsByTransaction } from '../lib/splits';
import { readTransferDto } from '../lib/transfers';
import { isoDateTime, moneyString, validate } from '../lib/validation';

/** Keeps the `IN (...)` list within D1's bound-parameter limit. */
const MAX_BULK_IDS = 100;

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
  isPlanned: z.boolean().optional(),
});

/** Every field is optional; a different `accountId` moves the transaction to that account. */
const updateBody = createBody.partial();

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

const listQuery = z.object({
  accountId: z.string().optional(),
  /** Only the trash when `true`; trashed rows are hidden otherwise. */
  trashed: z.enum(['true', 'false']).default('false'),
  /** Inclusive time range. */
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  type: z.enum(schema.TRANSACTION_TYPES).optional(),
  /** Matches the category and all of its subcategories. */
  categoryId: z.string().optional(),
  /** Inclusive bounds on the unsigned amount in the account's currency. */
  minAmount: moneyString.optional(),
  maxAmount: moneyString.optional(),
  /** Substring of the note, case-insensitive for ASCII letters (SQLite LIKE). */
  q: z.string().trim().min(1).max(200).optional(),
  /** Only transactions carrying this tag. */
  tagId: z.string().optional(),
  payeeId: z.string().optional(),
  isPlanned: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  /** Cursor from the previous page's `nextCursor`. */
  cursor: z.string().optional(),
});

/** Tag ids per transaction for one page of rows; the ids are looked up in chunks within D1's bound-parameter limit. */
async function tagIdsByTransaction(db: Db, ids: string[]): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>();
  for (let i = 0; i < ids.length; i += MAX_BULK_IDS) {
    const rows = await db
      .select()
      .from(schema.transactionTags)
      .where(inArray(schema.transactionTags.transactionId, ids.slice(i, i + MAX_BULK_IDS)));
    for (const { transactionId, tagId } of rows)
      result.set(transactionId, [...(result.get(transactionId) ?? []), tagId]);
  }
  return result;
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

export const transactionsRoute = new Hono<AppEnv>()
  .get('/transactions', validate('query', listQuery), async (c) => {
    const query = c.req.valid('query');
    const cursor = decodeCursor(query.cursor);
    const t = schema.transactions;
    const db = getDb(c.env.DB);
    const userId = c.get('userId');

    let categoryIds: string[] | undefined;
    if (query.categoryId) {
      const nodes = await db
        .select({ id: schema.categories.id, parentId: schema.categories.parentId, type: schema.categories.type })
        .from(schema.categories)
        .where(eq(schema.categories.userId, userId));
      categoryIds = [query.categoryId, ...descendantIds(query.categoryId, nodes)];
    }

    const rows = await db
      .select({
        ...getTableColumns(t),
        // The currency of the transfer's other leg, read through the transfer index; null on ordinary rows. The outer
        // columns are qualified by hand: drizzle leaves them bare in a one-table select, where they would bind to `other`.
        transferCurrencyCode: sql<string | null>`(SELECT other.currency_code FROM transactions AS other
          WHERE other.transfer_id = "transactions"."transfer_id" AND other.user_id = "transactions"."user_id"
          AND other.id <> "transactions"."id" LIMIT 1)`,
      })
      .from(t)
      .where(
        and(
          eq(t.userId, userId),
          query.accountId ? eq(t.accountId, query.accountId) : undefined,
          query.from ? gte(t.time, new Date(query.from)) : undefined,
          query.to ? lte(t.time, new Date(query.to)) : undefined,
          query.type ? eq(t.type, query.type) : undefined,
          // A split transaction matches through the categories of its splits.
          categoryIds
            ? or(
                inArray(t.categoryId, categoryIds),
                inArray(
                  t.id,
                  db
                    .select({ id: schema.transactionSplits.transactionId })
                    .from(schema.transactionSplits)
                    .where(inArray(schema.transactionSplits.categoryId, categoryIds)),
                ),
              )
            : undefined,
          // Amounts are TEXT decimals; the numeric cast is only used to compare against a bound, never to compute.
          query.minAmount ? sql`CAST(${t.amount} AS REAL) >= CAST(${query.minAmount} AS REAL)` : undefined,
          query.maxAmount ? sql`CAST(${t.amount} AS REAL) <= CAST(${query.maxAmount} AS REAL)` : undefined,
          query.q ? sql`${t.note} LIKE ${`%${escapeLike(query.q)}%`} ESCAPE '\\'` : undefined,
          query.payeeId ? eq(t.payeeId, query.payeeId) : undefined,
          query.isPlanned ? eq(t.isPlanned, query.isPlanned === 'true') : undefined,
          query.tagId
            ? inArray(
                t.id,
                db
                  .select({ id: schema.transactionTags.transactionId })
                  .from(schema.transactionTags)
                  .where(eq(schema.transactionTags.tagId, query.tagId)),
              )
            : undefined,
          query.trashed === 'true' ? isNotNull(t.deletedAt) : isNull(t.deletedAt),
          cursor
            ? or(lt(t.time, new Date(cursor.time)), and(eq(t.time, new Date(cursor.time)), lt(t.id, cursor.id)))
            : undefined,
        ),
      )
      .orderBy(desc(t.time), desc(t.id))
      .limit(query.limit + 1);

    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const tagIds = await tagIdsByTransaction(
      db,
      page.map((row) => row.id),
    );
    const splits = await splitsByTransaction(
      db,
      page.map((row) => row.id),
    );
    return c.json({
      items: page.map((row) => ({ ...row, tagIds: tagIds.get(row.id) ?? [], splits: splits.get(row.id) ?? [] })),
      nextCursor: rows.length > query.limit && last ? `${last.time.getTime()}:${last.id}` : null,
    });
  })
  .post('/transactions', validate('json', createBody), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const body = c.req.valid('json');
    await assertOwnCategory(db, userId, body.categoryId);
    const refAmount =
      body.refAmount ??
      (await computeRefAmount(db, {
        userId,
        currencyCode: await accountCurrency(db, userId, body.accountId),
        amount: body.amount,
        time: body.time,
      }));
    const id = await c.env.LEDGER.getByName(userId).createTransaction({ ...body, refAmount });
    const [row] = await db.select().from(schema.transactions).where(eq(schema.transactions.id, id));
    return c.json(row, 201);
  })
  .patch('/transactions/:id', validate('json', updateBody), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const id = c.req.param('id');
    const body = c.req.valid('json');
    const t = schema.transactions;
    await assertOwnCategory(db, userId, body.categoryId);
    // The splits add up to the amount, so the amount can change only after they are removed.
    if (body.amount !== undefined && (await hasSplits(db, userId, id)))
      return c.json({ error: 'transaction_has_splits' }, 409);
    const newCurrency = body.accountId ? await accountCurrency(db, userId, body.accountId) : undefined;

    let refAmount = body.refAmount;
    // A new amount or day changes the base-currency value, so it is recomputed unless the client sends one.
    if (refAmount === undefined && (body.amount !== undefined || body.time !== undefined)) {
      const [current] = await db
        .select()
        .from(t)
        .where(and(eq(t.id, id), eq(t.userId, userId)));
      if (!current) throw new NotFoundError(`transaction ${id}`);
      refAmount = await computeRefAmount(db, {
        userId,
        currencyCode: newCurrency ?? current.currencyCode,
        amount: body.amount ?? current.amount,
        time: body.time ?? current.time,
      });
    }
    await c.env.LEDGER.getByName(userId).updateTransaction({ id, ...body, refAmount });
    const [row] = await db.select().from(t).where(eq(t.id, id));
    return c.json(row);
  })
  /**
   * Sets a category, a note or the stats flag on many rows. Transfer legs are skipped: a transfer is changed only
   * through `/transfers/:transferId`, which keeps both legs in step.
   */
  .post('/transactions/bulk-update', validate('json', bulkUpdateBody), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const { ids, categoryId, note, excludeFromStats } = c.req.valid('json');
    await assertOwnCategory(db, userId, categoryId);
    const t = schema.transactions;
    const updated = await db
      .update(t)
      .set({
        ...(categoryId !== undefined && { categoryId }),
        ...(note !== undefined && { note }),
        ...(excludeFromStats !== undefined && { excludeFromStats }),
        updatedAt: new Date(),
      })
      .where(and(eq(t.userId, userId), inArray(t.id, ids), isNull(t.transferId)))
      .returning({ id: t.id });
    const done = new Set(updated.map((row) => row.id));
    return c.json({ processed: done.size, skipped: ids.filter((id) => !done.has(id)) });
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
