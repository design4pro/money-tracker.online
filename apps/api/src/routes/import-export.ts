import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';
import { categoryPath, CSV_IMPORT_FIELDS, guardCell, toCsv } from '@mt/shared';

import type { AppEnv } from '../env';
import { readTransactionCsv } from '../lib/csv-import';
import { getDb } from '../lib/db';
import { refConverter } from '../lib/ref-amount';
import { validate } from '../lib/validation';

/** Names without repeats, compared case-insensitively; the first spelling is kept. */
const distinctNames = (names: string[]) =>
  [...new Map(names.reverse().map((name) => [name.toLowerCase(), name])).values()].reverse();

/** Creates the payees or tags that do not exist yet and returns lowercase name to id. */
async function createNamed(
  db: ReturnType<typeof getDb>,
  table: typeof schema.payees | typeof schema.tags,
  userId: string,
  names: string[],
): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (let i = 0; i < names.length; i += CHUNK) {
    const part = names.slice(i, i + CHUNK);
    await db
      .insert(table)
      .values(part.map((name) => ({ id: crypto.randomUUID().replaceAll('-', ''), userId, name })))
      .onConflictDoNothing();
    const found = await db
      .select({ id: table.id, name: table.name })
      .from(table)
      .where(and(eq(table.userId, userId), inArray(table.name, part)));
    for (const { id, name } of found) ids.set(name.toLowerCase(), id);
  }
  return ids;
}

/** Keeps the `IN (...)` list within D1's bound-parameter limit. */
const CHUNK = 40;
const MAX_CSV_CHARS = 1_000_000;

const exportQuery = z.object({ from: z.iso.datetime().optional(), to: z.iso.datetime().optional() });
const importBody = z.object({
  csv: z.string().max(MAX_CSV_CHARS),
  dryRun: z.boolean().default(false),
  /** Field to the header of its column; fields left out are found by their own name. */
  mapping: z.partialRecord(z.enum(CSV_IMPORT_FIELDS), z.string().max(200)).default({}),
});

const notFound = { error: 'NotFoundError' } as const;

export const importExportRoute = new Hono<AppEnv>()
  /**
   * Every real transaction of the user as CSV, newest first. Transfers are left out: each leg would come back as an
   * ordinary expense or income. Text cells are guarded against spreadsheet formulas.
   */
  .get('/export/transactions.csv', validate('query', exportQuery), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const query = c.req.valid('query');
    const t = schema.transactions;

    const [rows, accounts, categories, payees, tagLinks] = await Promise.all([
      db
        .select()
        .from(t)
        .where(
          and(
            eq(t.userId, userId),
            isNull(t.deletedAt),
            isNull(t.transferId),
            query.from ? gte(t.time, new Date(query.from)) : undefined,
            query.to ? lte(t.time, new Date(query.to)) : undefined,
          ),
        )
        .orderBy(desc(t.time), desc(t.id)),
      db.select().from(schema.accounts).where(eq(schema.accounts.userId, userId)),
      db.select().from(schema.categories).where(eq(schema.categories.userId, userId)),
      db.select().from(schema.payees).where(eq(schema.payees.userId, userId)),
      db
        .select({ transactionId: schema.transactionTags.transactionId, name: schema.tags.name })
        .from(schema.transactionTags)
        .innerJoin(schema.tags, eq(schema.tags.id, schema.transactionTags.tagId))
        .where(eq(schema.tags.userId, userId))
        .orderBy(asc(schema.tags.name)),
    ]);
    const accountName = new Map(accounts.map((a) => [a.id, a.name]));
    const payeeName = new Map(payees.map((p) => [p.id, p.name]));
    const tagNames = new Map<string, string[]>();
    for (const { transactionId, name } of tagLinks)
      tagNames.set(transactionId, [...(tagNames.get(transactionId) ?? []), name]);

    const header = ['date', 'account', 'type', 'amount', 'currency', 'category', 'payee', 'tags', 'note'];
    const body = rows.map((row) => [
      row.time.toISOString(),
      guardCell(accountName.get(row.accountId) ?? ''),
      row.type,
      row.amount,
      row.currencyCode,
      guardCell(row.categoryId ? categoryPath(row.categoryId, categories) : ''),
      guardCell(row.payeeId ? (payeeName.get(row.payeeId) ?? '') : ''),
      guardCell((tagNames.get(row.id) ?? []).join('; ')),
      guardCell(row.note ?? ''),
    ]);
    return new Response(toCsv([header, ...body]), {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': 'attachment; filename="transactions.csv"',
        'cache-control': 'no-store',
      },
    });
  })
  /**
   * Imports transactions from CSV (see `readTransactionCsv` for the columns). Any problem in the file refuses the
   * whole file, so nothing is half imported by mistake; `dryRun` only checks. The import is recorded as a batch that
   * can be undone.
   */
  .post('/import/transactions', validate('json', importBody), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const body = c.req.valid('json');

    const [accounts, categories, payeeRows, aliasRows, tagRows, converter] = await Promise.all([
      db
        .select({ id: schema.accounts.id, name: schema.accounts.name, currencyCode: schema.accounts.currencyCode })
        .from(schema.accounts)
        .where(eq(schema.accounts.userId, userId)),
      db.select().from(schema.categories).where(eq(schema.categories.userId, userId)),
      db
        .select({ id: schema.payees.id, name: schema.payees.name })
        .from(schema.payees)
        .where(eq(schema.payees.userId, userId)),
      db
        .select({ id: schema.payeeAliases.payeeId, name: schema.payeeAliases.alias })
        .from(schema.payeeAliases)
        .where(eq(schema.payeeAliases.userId, userId)),
      db.select({ id: schema.tags.id, name: schema.tags.name }).from(schema.tags).where(eq(schema.tags.userId, userId)),
      refConverter(db, userId),
    ]);
    const { rows, problems, headers, mapping } = readTransactionCsv(
      body.csv,
      // A name wins over an alias of another payee: aliases are listed after the names.
      { accounts, categories, payees: [...payeeRows, ...aliasRows], tags: tagRows },
      body.mapping,
    );

    // Every row is valued in the base currency before anything is written, so a missing exchange rate is a problem
    // of the file like any other.
    const values: string[] = [];
    for (const row of rows) {
      const ref = await converter.convert({ currencyCode: row.currencyCode, amount: row.amount, time: row.time });
      if (ref === null) {
        problems.push({
          row: row.row,
          message: `no exchange rate ${row.currencyCode}/${converter.baseCode} on or before ${row.time.toISOString().slice(0, 10)}`,
        });
      }
      values.push(ref ?? '0');
    }
    if (problems.length > 0) return c.json({ error: 'invalid_csv', problems, headers, mapping }, 422);

    const newPayees = distinctNames(rows.flatMap((row) => (row.newPayee ? [row.newPayee] : [])));
    const newTags = distinctNames(rows.flatMap((row) => row.newTags));
    if (body.dryRun || rows.length === 0) {
      return c.json({
        rows: rows.length,
        imported: 0,
        batchId: null,
        newPayees: newPayees.length,
        newTags: newTags.length,
        headers,
        mapping,
      });
    }

    const payeeIds = await createNamed(db, schema.payees, userId, newPayees);
    const tagIds = await createNamed(db, schema.tags, userId, newTags);

    const ledger = c.env.LEDGER.getByName(userId);
    const batchId = crypto.randomUUID().replaceAll('-', '');
    const created: string[] = [];
    let failure: unknown = null;
    for (const [index, row] of rows.entries()) {
      try {
        const id = await ledger.createTransaction({
          accountId: row.accountId,
          categoryId: row.categoryId,
          type: row.type,
          amount: row.amount,
          refAmount: values[index]!,
          time: row.time,
          note: row.note,
        });
        created.push(id);
        const payeeId = row.payeeId ?? (row.newPayee ? payeeIds.get(row.newPayee.toLowerCase()) : undefined);
        const rowTags = [...row.tagIds, ...row.newTags.flatMap((name) => tagIds.get(name.toLowerCase()) ?? [])];
        const statements = [];
        if (payeeId)
          statements.push(db.update(schema.transactions).set({ payeeId }).where(eq(schema.transactions.id, id)));
        if (rowTags.length > 0) {
          statements.push(
            db.insert(schema.transactionTags).values(rowTags.map((tagId) => ({ transactionId: id, tagId }))),
          );
        }
        if (statements.length > 0) await db.batch(statements as [(typeof statements)[number], ...typeof statements]);
      } catch (error) {
        failure = error;
        break;
      }
    }

    // What was written is recorded even when the run stopped early, so it can still be undone.
    if (created.length > 0) {
      await db.insert(schema.importBatches).values({ id: batchId, userId, rowCount: created.length });
      const links = created.map((transactionId) => ({ batchId, transactionId }));
      const statements = [];
      for (let i = 0; i < links.length; i += CHUNK) {
        statements.push(db.insert(schema.importBatchTransactions).values(links.slice(i, i + CHUNK)));
      }
      await db.batch(statements as [(typeof statements)[number], ...typeof statements]);
    }
    if (failure) {
      console.error('import stopped', failure);
      return c.json(
        { error: 'import_interrupted', imported: created.length, batchId: created.length ? batchId : null },
        502,
      );
    }
    return c.json({ rows: rows.length, imported: created.length, batchId }, 201);
  })
  .get('/import/batches', async (c) => {
    const db = getDb(c.env.DB);
    const b = schema.importBatches;
    const links = schema.importBatchTransactions;
    const rows = await db
      .select({
        id: b.id,
        createdAt: b.createdAt,
        rowCount: b.rowCount,
        active: sql<number>`count(${schema.transactions.id}) filter (where ${schema.transactions.deletedAt} is null)`,
      })
      .from(b)
      .leftJoin(links, eq(links.batchId, b.id))
      .leftJoin(schema.transactions, eq(schema.transactions.id, links.transactionId))
      .where(eq(b.userId, c.get('userId')))
      .groupBy(b.id)
      .orderBy(desc(b.createdAt), desc(b.id));
    return c.json(rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString(), active: Number(row.active) })));
  })
  /** Moves every transaction of the batch that is not in the trash yet to the trash, where it can be restored. */
  .post('/import/batches/:id/undo', async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const [batch] = await db
      .select({ id: schema.importBatches.id })
      .from(schema.importBatches)
      .where(and(eq(schema.importBatches.id, c.req.param('id')), eq(schema.importBatches.userId, userId)));
    if (!batch) return c.json(notFound, 404);

    const live = await db
      .select({ id: schema.transactions.id })
      .from(schema.importBatchTransactions)
      .innerJoin(schema.transactions, eq(schema.transactions.id, schema.importBatchTransactions.transactionId))
      .where(and(eq(schema.importBatchTransactions.batchId, batch.id), isNull(schema.transactions.deletedAt)));
    const ledger = c.env.LEDGER.getByName(userId);
    let trashed = 0;
    for (let i = 0; i < live.length; i += 100) {
      const ids = live.slice(i, i + 100).map((row) => row.id);
      await ledger.trashTransactions(ids);
      trashed += ids.length;
    }
    return c.json({ trashed });
  });
