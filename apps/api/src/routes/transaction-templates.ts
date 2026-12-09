// Behaviour follows MoneyMatter's transaction templates (AGPL-3.0, see NOTICE.md).
import Big from 'big.js';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { normalizeMoney, schema } from '@mt/db';
import type { TransactionTemplateDto } from '@mt/shared';

import type { AppEnv } from '../env';
import { getDb, type Db } from '../lib/db';
import { assertOwnAccount, assertOwnCategory, assertOwnPayee, assertOwnTags } from '../lib/ownership';
import { moneyString, validate } from '../lib/validation';

/** The note limit of the transaction form. */
const MAX_NOTE_LENGTH = 2048;
/** The tag limit of a transaction; it also keeps the link inserts within D1's bound-parameter limit. */
const MAX_TAGS = 20;

const positiveAmount = moneyString
  .transform(normalizeMoney)
  .refine((value) => new Big(value).gt(0), { message: 'must be greater than zero' });

const fields = {
  name: z.string().trim().min(1).max(100),
  type: z.enum(schema.TRANSACTION_TYPES),
  accountId: z.string().min(1).nullable(),
  amount: positiveAmount.nullable(),
  categoryId: z.string().min(1).nullable(),
  payeeId: z.string().min(1).nullable(),
  note: z.string().max(MAX_NOTE_LENGTH).nullable(),
  tagIds: z.array(z.string().min(1)).max(MAX_TAGS),
};

const createBody = z.object({
  name: fields.name,
  type: fields.type,
  accountId: fields.accountId.optional(),
  amount: fields.amount.optional(),
  categoryId: fields.categoryId.optional(),
  payeeId: fields.payeeId.optional(),
  note: fields.note.optional(),
  tagIds: fields.tagIds.optional(),
});
const patchBody = z
  .object({
    name: fields.name,
    type: fields.type,
    accountId: fields.accountId,
    amount: fields.amount,
    categoryId: fields.categoryId,
    payeeId: fields.payeeId,
    note: fields.note,
    tagIds: fields.tagIds,
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, { message: 'nothing to update' });

const newId = () => crypto.randomUUID().replaceAll('-', '');
const isUniqueViolation = (error: unknown) => String((error as { cause?: unknown })?.cause ?? error).includes('UNIQUE');

const refusal = (error: 'template_name_taken' | 'amount_requires_account' | 'account_archived') => ({ error });

/** The column each writable field is stored in. */
const COLUMNS = {
  name: 'name',
  type: 'type',
  accountId: 'account_id',
  amount: 'amount',
  categoryId: 'category_id',
  payeeId: 'payee_id',
  note: 'note',
} as const;

type TemplateRow = typeof schema.transactionTemplates.$inferSelect;

/** An amount only means something in its account's currency, so a template without an account has none. */
const toDto = (row: TemplateRow, tagIds: string[]): TransactionTemplateDto => ({
  id: row.id,
  name: row.name,
  type: row.type,
  accountId: row.accountId,
  amount: row.accountId === null ? null : row.amount,
  categoryId: row.categoryId,
  payeeId: row.payeeId,
  note: row.note,
  tagIds,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

async function readTemplate(db: Db, userId: string, id: string): Promise<TransactionTemplateDto | undefined> {
  const { transactionTemplates: t, transactionTemplateTags: link } = schema;
  const [row] = await db
    .select()
    .from(t)
    .where(and(eq(t.id, id), eq(t.userId, userId)));
  if (!row) return undefined;
  const tags = await db
    .select({ tagId: link.tagId })
    .from(link)
    .where(eq(link.templateId, id))
    .orderBy(asc(link.tagId));
  return toDto(
    row,
    tags.map((r) => r.tagId),
  );
}

/** Replaces the tags of a template; skipped when the template is gone, so a racing delete cannot trip a foreign key. */
const setTagStatements = (d1: D1Database, userId: string, id: string, tagIds: readonly string[]) => [
  d1
    .prepare(
      `DELETE FROM transaction_template_tags
       WHERE template_id = ?1 AND EXISTS (SELECT 1 FROM transaction_templates WHERE id = ?1 AND user_id = ?2)`,
    )
    .bind(id, userId),
  d1
    .prepare(
      `INSERT INTO transaction_template_tags (template_id, tag_id)
       SELECT ?1, value FROM json_each(?2)
       WHERE EXISTS (SELECT 1 FROM transaction_templates WHERE id = ?1 AND user_id = ?3)`,
    )
    .bind(id, JSON.stringify([...new Set(tagIds)]), userId),
];

type Checked = { accountId?: string | null; categoryId?: string | null; payeeId?: string | null; tagIds?: string[] };

/** Every reference must be the user's own (`NotFoundError`), and a new account must not be archived. */
async function refusalFor(db: Db, userId: string, body: Checked) {
  if (body.accountId && (await assertOwnAccount(db, userId, body.accountId)) === 'archived') {
    return refusal('account_archived');
  }
  await assertOwnCategory(db, userId, body.categoryId);
  await assertOwnPayee(db, userId, body.payeeId);
  await assertOwnTags(db, userId, body.tagIds);
  return undefined;
}

export const transactionTemplatesRoute = new Hono<AppEnv>()
  /** Every template of the user by name, with its tag ids. */
  .get('/transaction-templates', async (c) => {
    const { transactionTemplates: t, transactionTemplateTags: link } = schema;
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const rows = await db.select().from(t).where(eq(t.userId, userId)).orderBy(asc(t.name), asc(t.id));
    const links = rows.length
      ? await db
          .select({ templateId: link.templateId, tagId: link.tagId })
          .from(link)
          .where(inArray(link.templateId, db.select({ id: t.id }).from(t).where(eq(t.userId, userId))))
          .orderBy(asc(link.tagId))
      : [];
    const tagsOf = new Map<string, string[]>();
    for (const l of links) tagsOf.set(l.templateId, [...(tagsOf.get(l.templateId) ?? []), l.tagId]);
    return c.json(rows.map((row) => toDto(row, tagsOf.get(row.id) ?? [])));
  })
  .post('/transaction-templates', validate('json', createBody), async (c) => {
    const body = c.req.valid('json');
    const userId = c.get('userId');
    const db = getDb(c.env.DB);
    if (body.amount != null && !body.accountId) return c.json(refusal('amount_requires_account'), 422);
    const refused = await refusalFor(db, userId, body);
    if (refused) return c.json(refused, 422);

    const id = newId();
    try {
      await c.env.DB.batch([
        c.env.DB.prepare(
          `INSERT INTO transaction_templates (id, user_id, name, type, account_id, amount, category_id, payee_id, note)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          id,
          userId,
          body.name,
          body.type,
          body.accountId ?? null,
          body.amount ?? null,
          body.categoryId ?? null,
          body.payeeId ?? null,
          body.note ?? null,
        ),
        ...setTagStatements(c.env.DB, userId, id, body.tagIds ?? []),
      ]);
    } catch (error) {
      if (isUniqueViolation(error)) return c.json(refusal('template_name_taken'), 409);
      throw error;
    }
    return c.json(await readTemplate(db, userId, id), 201);
  })
  /** Partial: `null` clears a field and `tagIds` replaces the set. The merged row must still be valid. */
  .patch('/transaction-templates/:id', validate('json', patchBody), async (c) => {
    const body = c.req.valid('json');
    const userId = c.get('userId');
    const id = c.req.param('id');
    const db = getDb(c.env.DB);
    const existing = await readTemplate(db, userId, id);
    if (!existing) return c.json({ error: 'NotFoundError' }, 404);

    const accountId = body.accountId !== undefined ? body.accountId : existing.accountId;
    const amount = body.amount !== undefined ? body.amount : existing.amount;
    if (amount !== null && accountId === null) return c.json(refusal('amount_requires_account'), 422);
    const refused = await refusalFor(db, userId, body);
    if (refused) return c.json(refused, 422);

    const changed = (Object.keys(COLUMNS) as (keyof typeof COLUMNS)[]).filter((key) => body[key] !== undefined);
    const assignments = [...changed.map((key) => `${COLUMNS[key]} = ?`), "updated_at = unixepoch('subsec') * 1000"];
    try {
      await c.env.DB.batch([
        c.env.DB.prepare(
          `UPDATE transaction_templates SET ${assignments.join(', ')} WHERE id = ? AND user_id = ?`,
        ).bind(...changed.map((key) => body[key] ?? null), id, userId),
        ...(body.tagIds ? setTagStatements(c.env.DB, userId, id, body.tagIds) : []),
      ]);
    } catch (error) {
      if (isUniqueViolation(error)) return c.json(refusal('template_name_taken'), 409);
      throw error;
    }
    const updated = await readTemplate(db, userId, id);
    return updated ? c.json(updated) : c.json({ error: 'NotFoundError' }, 404);
  })
  /** The template only; transactions made from it are not linked to it and stay as they are. */
  .delete('/transaction-templates/:id', async (c) => {
    const t = schema.transactionTemplates;
    const deleted = await getDb(c.env.DB)
      .delete(t)
      .where(and(eq(t.id, c.req.param('id')), eq(t.userId, c.get('userId'))))
      .returning({ id: t.id });
    return deleted.length ? c.body(null, 204) : c.json({ error: 'NotFoundError' }, 404);
  });
