// Behaviour follows MoneyMatter's transaction groups (AGPL-3.0, see NOTICE.md).
import { Hono } from 'hono';
import type { Context } from 'hono';
import { z } from 'zod';

import { abortUnless, ConflictError, isBatchAbort, MAX_GROUP_SIZE, NotFoundError, type CasGuard } from '@mt/ledger';
import { summarizeList, type SummaryRow, type TransactionGroupDto } from '@mt/shared';

import type { AppEnv } from '../env';
import { validate } from '../lib/validation';

/** A request carries at most this many ids: the bulk limit, which keeps the bound parameters few. */
const MAX_REQUEST_IDS = 100;
/** A group needs this many transactions to exist. */
const MIN_GROUP_SIZE = 2;

const name = z.string().trim().min(1).max(100);
const note = z.string().max(500);
const ids = z.array(z.string().min(1)).max(MAX_REQUEST_IDS);

const createBody = z.object({ name, note: note.nullish(), transactionIds: ids });
const patchBody = z
  .object({ name: name.optional(), note: note.nullable().optional() })
  .refine((b) => Object.keys(b).length > 0, { message: 'nothing to update' });
const addBody = z.object({ transactionIds: ids.min(1) });
const removeBody = z.object({ transactionIds: ids.min(1), force: z.boolean().optional() });

/** A refusal with a stable code and the details a client needs to explain it. */
class Refusal extends Error {
  constructor(
    readonly status: 409 | 422,
    readonly body: { error: string } & Record<string, unknown>,
  ) {
    super(body.error);
  }
}

/** Runs a handler and turns its refusals into responses; every other error goes to the app's error handler. */
async function refusing(c: Context<AppEnv>, run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Refusal) return c.json(error.body, error.status);
    throw error;
  }
}

const newId = () => crypto.randomUUID().replaceAll('-', '');
const json = (values: readonly string[]) => JSON.stringify(values);

/** The user's group, or `NotFoundError` for an unknown id and for another user's. */
async function requireGroup(db: D1Database, userId: string, groupId: string): Promise<void> {
  const row = await db
    .prepare('SELECT 1 AS found FROM transaction_groups WHERE id = ? AND user_id = ?')
    .bind(groupId, userId)
    .first();
  if (!row) throw new NotFoundError(`transaction group ${groupId}`);
}

/**
 * The requested transactions plus the other leg of every transfer among them. Every id must be one of the user's
 * transactions outside the trash, else `transactions_not_found`.
 */
async function resolveMembers(db: D1Database, userId: string, requested: readonly string[]) {
  const unique = [...new Set(requested)];
  const { results } = await db
    .prepare(
      `SELECT id, transfer_id AS transferId FROM transactions
       WHERE user_id = ?1 AND deleted_at IS NULL
         AND (id IN (SELECT value FROM json_each(?2))
              OR transfer_id IN (SELECT transfer_id FROM transactions
                                 WHERE user_id = ?1 AND id IN (SELECT value FROM json_each(?2))))`,
    )
    .bind(userId, json(unique))
    .all<{ id: string; transferId: string | null }>();
  const found = new Set(results.map((r) => r.id));
  const missing = unique.filter((id) => !found.has(id));
  if (missing.length > 0) throw new Refusal(422, { error: 'transactions_not_found', ids: missing });
  return results;
}

/** Which group each of these transactions is in, as `{ transactionId, groupId, groupName }`. */
async function groupsOf(db: D1Database, userId: string, memberIds: readonly string[]) {
  const { results } = await db
    .prepare(
      `SELECT i.transaction_id AS transactionId, g.id AS groupId, g.name AS groupName
       FROM transaction_group_items i JOIN transaction_groups g ON g.id = i.group_id
       WHERE g.user_id = ? AND i.transaction_id IN (SELECT value FROM json_each(?))`,
    )
    .bind(userId, json(memberIds))
    .all<{ transactionId: string; groupId: string; groupName: string }>();
  return results;
}

const alreadyInGroup = (taken: { groupId: string; groupName: string }[]) =>
  new Refusal(409, {
    error: 'already_in_group',
    groups: [...new Map(taken.map((t) => [t.groupId, { id: t.groupId, name: t.groupName }])).values()],
  });

/** Holds while every id is a transaction of the user outside the trash and none is in a group. */
function freeMembers(userId: string, memberIds: readonly string[]): CasGuard {
  return {
    sql: `(SELECT COUNT(*) FROM transactions
           WHERE user_id = ? AND deleted_at IS NULL AND id IN (SELECT value FROM json_each(?))) = ?
          AND NOT EXISTS (SELECT 1 FROM transaction_group_items i JOIN transaction_groups g ON g.id = i.group_id
                          WHERE g.user_id = ? AND i.transaction_id IN (SELECT value FROM json_each(?)))`,
    params: [userId, json(memberIds), memberIds.length, userId, json(memberIds)],
  };
}

interface GroupRow {
  id: string;
  name: string;
  note: string | null;
  created_at: number;
  type: SummaryRow['type'] | null;
  amount: string | null;
  ref_amount: string | null;
  transfer_id: string | null;
  time: number | null;
}

/** The user's groups (or one) with the figures of their live members, newest end date first. */
async function readGroups(db: D1Database, userId: string, groupId?: string): Promise<TransactionGroupDto[]> {
  const { results } = await db
    .prepare(
      `SELECT g.id, g.name, g.note, g.created_at, t.type, t.amount, t.ref_amount, t.transfer_id, t.time
       FROM transaction_groups g
       LEFT JOIN transaction_group_items i ON i.group_id = g.id
       LEFT JOIN transactions t ON t.id = i.transaction_id AND t.user_id = g.user_id AND t.deleted_at IS NULL
       WHERE g.user_id = ?1 AND (?2 IS NULL OR g.id = ?2)`,
    )
    .bind(userId, groupId ?? null)
    .all<GroupRow>();

  const groups = new Map<string, { row: GroupRow; rows: SummaryRow[]; times: number[] }>();
  for (const row of results) {
    const group = groups.get(row.id) ?? { row, rows: [], times: [] };
    groups.set(row.id, group);
    if (row.type && row.amount !== null && row.ref_amount !== null && row.time !== null) {
      group.rows.push({
        type: row.type,
        amount: row.amount,
        refAmount: row.ref_amount,
        transferId: row.transfer_id,
        splits: [],
      });
      group.times.push(row.time);
    }
  }

  return [...groups.values()]
    .map(({ row, rows, times }) => {
      const from = times.length ? Math.min(...times) : null;
      const to = times.length ? Math.max(...times) : null;
      return {
        sortKey: to ?? row.created_at,
        dto: {
          id: row.id,
          name: row.name,
          note: row.note,
          createdAt: new Date(row.created_at).toISOString(),
          dateFrom: from === null ? null : new Date(from).toISOString(),
          dateTo: to === null ? null : new Date(to).toISOString(),
          summary: summarizeList(rows),
        } satisfies TransactionGroupDto,
      };
    })
    .sort((a, b) => b.sortKey - a.sortKey)
    .map(({ dto }) => dto);
}

async function readGroup(db: D1Database, userId: string, groupId: string): Promise<TransactionGroupDto> {
  const [group] = await readGroups(db, userId, groupId);
  if (!group) throw new NotFoundError(`transaction group ${groupId}`);
  return group;
}

const isUniqueViolation = (error: unknown) => String((error as { cause?: unknown })?.cause ?? error).includes('UNIQUE');

/** After a batch failed on its guard or on the primary key, finds the refusal that explains it. */
async function explainRace(error: unknown, recheck: () => Promise<void>): Promise<never> {
  if (!isBatchAbort(error) && !isUniqueViolation(error)) throw error;
  await recheck();
  throw new ConflictError('the transactions changed while the group was saved; try again');
}

/** Fails with the refusal for these members joining a group of `size` more members, or returns the ids to insert. */
async function checkJoin(
  db: D1Database,
  userId: string,
  requested: readonly string[],
  into: { groupId: string | null; size: number },
): Promise<string[]> {
  const memberIds = (await resolveMembers(db, userId, requested)).map((m) => m.id);
  const taken = await groupsOf(db, userId, memberIds);
  const elsewhere = taken.filter((t) => t.groupId !== into.groupId);
  if (elsewhere.length > 0) throw alreadyInGroup(elsewhere);
  const joined = new Set(taken.map((t) => t.transactionId));
  const fresh = memberIds.filter((id) => !joined.has(id));
  const total = into.size + fresh.length;
  if (total > MAX_GROUP_SIZE)
    throw new Refusal(422, { error: 'group_too_large', maxSize: MAX_GROUP_SIZE, count: total });
  return fresh;
}

async function itemCount(db: D1Database, userId: string, groupId: string): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM transaction_group_items i JOIN transaction_groups g ON g.id = i.group_id
       WHERE i.group_id = ? AND g.user_id = ?`,
    )
    .bind(groupId, userId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

const insertItems = (db: D1Database, userId: string, groupId: string, memberIds: readonly string[]) =>
  db
    .prepare(
      `INSERT INTO transaction_group_items (transaction_id, group_id)
       SELECT value, ?1 FROM json_each(?2)
       WHERE EXISTS (SELECT 1 FROM transaction_groups WHERE id = ?1 AND user_id = ?3)`,
    )
    .bind(groupId, json(memberIds), userId);

/** How many live members of a group stay if the given ids leave: `(user, group, leaving ids)` in that order. */
const LIVE_REMAINING_SQL = `(SELECT COUNT(*) FROM transaction_group_items i
   JOIN transactions t ON t.id = i.transaction_id AND t.user_id = ?
   WHERE i.group_id = ? AND t.deleted_at IS NULL AND t.id NOT IN (SELECT value FROM json_each(?)))`;
const liveRemainingParams = (userId: string, groupId: string, leaving: readonly string[]) => [
  userId,
  groupId,
  json(leaving),
];

export const groupsRoute = new Hono<AppEnv>()
  .get('/transaction-groups', async (c) => c.json(await readGroups(c.env.DB, c.get('userId'))))
  .get('/transaction-groups/:id', async (c) => c.json(await readGroup(c.env.DB, c.get('userId'), c.req.param('id'))))
  /**
   * Group writes change no amount or balance, so they are plain D1 batches rather than `LedgerDO` tasks: a guard
   * statement first, so the batch rolls back if a transaction was trashed or grouped since it was read, and the
   * primary key on `transaction_id` as the last word on "one group per transaction".
   */
  .post('/transaction-groups', validate('json', createBody), (c) =>
    refusing(c, async () => {
      const db = c.env.DB;
      const userId = c.get('userId');
      const body = c.req.valid('json');
      const check = () => checkJoin(db, userId, body.transactionIds, { groupId: null, size: 0 });
      const memberIds = await check();
      if (memberIds.length < MIN_GROUP_SIZE)
        throw new Refusal(422, { error: 'group_too_small', minSize: MIN_GROUP_SIZE });

      const groupId = newId();
      try {
        await db.batch([
          abortUnless(db, freeMembers(userId, memberIds)),
          db
            .prepare('INSERT INTO transaction_groups (id, user_id, name, note) VALUES (?, ?, ?, ?)')
            .bind(groupId, userId, body.name, body.note ?? null),
          insertItems(db, userId, groupId, memberIds),
        ]);
      } catch (error) {
        await explainRace(error, async () => void (await check()));
      }
      return c.json(await readGroup(db, userId, groupId), 201);
    }),
  )
  .patch('/transaction-groups/:id', validate('json', patchBody), async (c) => {
    const userId = c.get('userId');
    const groupId = c.req.param('id');
    const body = c.req.valid('json');
    const sets = [
      ...(body.name !== undefined ? [['name', body.name] as const] : []),
      ...(body.note !== undefined ? [['note', body.note] as const] : []),
    ];
    const updated = await c.env.DB.prepare(
      `UPDATE transaction_groups SET ${sets.map(([column]) => `${column} = ?`).join(', ')},
         updated_at = unixepoch('subsec') * 1000
       WHERE id = ? AND user_id = ? RETURNING id`,
    )
      .bind(...sets.map(([, value]) => value), groupId, userId)
      .first();
    if (!updated) throw new NotFoundError(`transaction group ${groupId}`);
    return c.json(await readGroup(c.env.DB, userId, groupId));
  })
  /** Deleting a group removes its items (cascade); the transactions stay. */
  .delete('/transaction-groups/:id', async (c) => {
    const deleted = await c.env.DB.prepare('DELETE FROM transaction_groups WHERE id = ? AND user_id = ? RETURNING id')
      .bind(c.req.param('id'), c.get('userId'))
      .first();
    if (!deleted) throw new NotFoundError(`transaction group ${c.req.param('id')}`);
    return c.body(null, 204);
  })
  .post('/transaction-groups/:id/add', validate('json', addBody), (c) =>
    refusing(c, async () => {
      const db = c.env.DB;
      const userId = c.get('userId');
      const groupId = c.req.param('id');
      await requireGroup(db, userId, groupId);
      const body = c.req.valid('json');
      const check = async () =>
        checkJoin(db, userId, body.transactionIds, { groupId, size: await itemCount(db, userId, groupId) });
      const fresh = await check();
      if (fresh.length > 0) {
        try {
          await db.batch([
            abortUnless(db, {
              sql: `EXISTS (SELECT 1 FROM transaction_groups WHERE id = ? AND user_id = ?)
                    AND (SELECT COUNT(*) FROM transaction_group_items WHERE group_id = ?) + ? <= ?
                    AND ${freeMembers(userId, fresh).sql}`,
              params: [groupId, userId, groupId, fresh.length, MAX_GROUP_SIZE, ...freeMembers(userId, fresh).params],
            }),
            insertItems(db, userId, groupId, fresh),
            db
              .prepare(
                "UPDATE transaction_groups SET updated_at = unixepoch('subsec') * 1000 WHERE id = ? AND user_id = ?",
              )
              .bind(groupId, userId),
          ]);
        } catch (error) {
          await explainRace(error, async () => {
            await requireGroup(db, userId, groupId);
            await check();
          });
        }
      }
      return c.json(await readGroup(db, userId, groupId));
    }),
  )
  .post('/transaction-groups/:id/remove', validate('json', removeBody), (c) =>
    refusing(c, async () => {
      const db = c.env.DB;
      const userId = c.get('userId');
      const groupId = c.req.param('id');
      const { transactionIds, force } = c.req.valid('json');
      await requireGroup(db, userId, groupId);

      const check = async () => {
        const members = await resolveMembers(db, userId, transactionIds);
        const memberIds = members.map((m) => m.id);
        const taken = await groupsOf(db, userId, memberIds);
        const groupedHere = new Set(taken.filter((t) => t.groupId === groupId).map((t) => t.transactionId));
        // A transfer is in the group when either leg is, so one whose legs are grouped differently can still leave.
        const transferKey = (m: (typeof members)[number]) => m.transferId ?? m.id;
        const inGroup = new Set(members.filter((m) => groupedHere.has(m.id)).map(transferKey));
        if (!members.every((m) => inGroup.has(transferKey(m)))) throw new Refusal(422, { error: 'not_in_group' });
        const live = await db
          .prepare(`SELECT ${LIVE_REMAINING_SQL} AS n`)
          .bind(...liveRemainingParams(userId, groupId, memberIds))
          .first<{ n: number }>();
        const remaining = live?.n ?? 0;
        if (remaining < MIN_GROUP_SIZE && !force) throw new Refusal(409, { error: 'group_would_dissolve', remaining });
        return { memberIds, remaining };
      };

      const { memberIds, remaining } = await check();
      const dissolve = remaining < MIN_GROUP_SIZE;
      try {
        await db.batch([
          abortUnless(db, {
            sql: dissolve
              ? 'EXISTS (SELECT 1 FROM transaction_groups WHERE id = ? AND user_id = ?)'
              : `EXISTS (SELECT 1 FROM transaction_groups WHERE id = ? AND user_id = ?)
                 AND ${LIVE_REMAINING_SQL} >= ${MIN_GROUP_SIZE}`,
            params: dissolve
              ? [groupId, userId]
              : [groupId, userId, ...liveRemainingParams(userId, groupId, memberIds)],
          }),
          dissolve
            ? db.prepare('DELETE FROM transaction_groups WHERE id = ? AND user_id = ?').bind(groupId, userId)
            : db
                .prepare(
                  'DELETE FROM transaction_group_items WHERE group_id = ? AND transaction_id IN (SELECT value FROM json_each(?))',
                )
                .bind(groupId, json(memberIds)),
        ]);
      } catch (error) {
        await explainRace(error, async () => {
          await requireGroup(db, userId, groupId);
          await check();
        });
      }
      return dissolve ? c.json({ dissolved: true }) : c.json(await readGroup(db, userId, groupId));
    }),
  );
