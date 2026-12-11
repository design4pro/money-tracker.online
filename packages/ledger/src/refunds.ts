// Behaviour follows MoneyMatter's refund links (AGPL-3.0, see NOTICE.md).
import Big from 'big.js';

import { normalizeMoney } from '@mt/db';
import type { RefundLinkDto } from '@mt/shared';

import type { TransactionType } from './amounts';
import { ConcurrencyError, ConflictError, NotFoundError, ValidationError } from './errors';

/** What the refund rules read of a transaction. */
export interface RefundRow {
  id: string;
  type: TransactionType;
  amount: string;
  currencyCode: string;
  isPlanned: boolean;
  trashed: boolean;
  transferId: string | null;
}

/** A refund link: `refundId` gives back `amount` of its own currency to `originalId`; `null` is the whole refund. */
export interface RefundShare {
  originalId: string;
  refundId: string;
  amount: string | null;
}

/**
 * Why `link` cannot be added, or `null` when it can. The one statement of these rules.
 *
 * `links` are the stored links that touch either side of `link`. `rows` holds both sides and the refund of every
 * stored link to the same original. A link counts toward the caps whether or not its rows are in the trash, so a
 * restore never breaks one.
 */
export function refundRefusal(
  link: RefundShare,
  rows: ReadonlyMap<string, RefundRow>,
  links: readonly RefundShare[],
): ValidationError | ConflictError | null {
  const original = rows.get(link.originalId)!;
  const refund = rows.get(link.refundId)!;
  if (original.id === refund.id) return new ValidationError('a transaction cannot refund itself');
  if (original.type === refund.type) return new ValidationError('a refund link needs one income and one expense');
  for (const side of [original, refund]) {
    if (side.isPlanned) return new ValidationError(`transaction ${side.id} is planned`);
    if (side.trashed) return new ValidationError(`transaction ${side.id} is in the trash`);
    if (side.transferId !== null) return new ValidationError(`transaction ${side.id} is part of a transfer`);
  }
  if (links.some((other) => other.originalId === original.id && other.refundId === refund.id)) {
    return new ConflictError('these two transactions are already linked');
  }
  if (links.some((other) => other.refundId === original.id)) {
    return new ValidationError(`transaction ${original.id} is itself a refund`);
  }
  if (links.some((other) => other.originalId === refund.id)) {
    return new ValidationError(`transaction ${refund.id} is itself refunded`);
  }

  const share = new Big(link.amount ?? refund.amount);
  if (share.lte(0) || share.gt(refund.amount)) {
    return new ValidationError(`amount must be above 0 and at most ${refund.amount}, the refund's amount`);
  }
  const ofRefund = links.filter((other) => other.refundId === refund.id);
  if (ofRefund.length > 0 && (link.amount === null || ofRefund.some((other) => other.amount === null))) {
    return new ValidationError('a refund linked as a whole cannot have another link');
  }
  const sum = (shares: readonly RefundShare[]) =>
    shares.reduce((total, other) => total.plus(other.amount ?? rows.get(other.refundId)!.amount), share);
  if (sum(ofRefund).gt(refund.amount)) {
    return new ValidationError("the shares would add up to more than the refund's amount");
  }
  // Amounts in another currency cannot be compared with the original's, so they are never capped on its side.
  if (refund.currencyCode === original.currencyCode) {
    const ofOriginal = links.filter(
      (other) => other.originalId === original.id && rows.get(other.refundId)!.currencyCode === original.currencyCode,
    );
    if (sum(ofOriginal).gt(original.amount)) {
      return new ValidationError("the shares would add up to more than the original's amount");
    }
  }
  return null;
}

/** What an edit can change that a refund link depends on. */
export type EditedRefundRow = Pick<RefundRow, 'id' | 'type' | 'amount' | 'currencyCode'>;

const lowersOrRetypes = (before: EditedRefundRow, after: EditedRefundRow) =>
  after.type !== before.type || new Big(after.amount).lt(before.amount);

/**
 * Why a transaction cannot be edited from `before` to `after` while it has `links`, or `null` when it can. `refunds`
 * holds the refund of every link that has this transaction as its original.
 *
 * A new type is refused, and so is lowering the amount below what the links hold: as a refund, the sum of its shares;
 * as an original, the sum of the shares in its own currency. Stored links can already hold more than the amount (a
 * restored backup is not re-checked), so an edit that does not lower it is not held to them.
 */
export function refundEditRefusal(
  before: EditedRefundRow,
  after: EditedRefundRow,
  links: readonly RefundShare[],
  refunds: ReadonlyMap<string, Pick<RefundRow, 'amount' | 'currencyCode'>>,
): ValidationError | null {
  if (links.length === 0 || !lowersOrRetypes(before, after)) return null;
  if (after.type !== before.type) return new ValidationError('remove its refund links first');

  const given = links.filter((link) => link.refundId === after.id).map((link) => link.amount ?? after.amount);
  const gotBack = links
    .filter((link) => link.originalId === after.id && refunds.get(link.refundId)!.currencyCode === after.currencyCode)
    .map((link) => link.amount ?? refunds.get(link.refundId)!.amount);
  for (const shares of [given, gotBack]) {
    const held = shares.reduce((total, share) => total.plus(share), new Big(0));
    if (held.gt(after.amount)) {
      return new ValidationError(`its refund links hold ${held.toFixed()}; the amount cannot go below that`);
    }
  }
  return null;
}

/**
 * Throws what `refundEditRefusal` answers for the user's stored links. Links whose counterpart is in the trash count
 * too. The caller runs this inside the user's ledger queue, so no link is added between the check and the edit.
 */
export async function assertRefundEdit(
  db: D1Database,
  userId: string,
  before: EditedRefundRow,
  after: EditedRefundRow,
): Promise<void> {
  if (!lowersOrRetypes(before, after)) return;
  const { results } = await db
    .prepare(
      `SELECT l.original_id AS originalId, l.refund_id AS refundId, l.amount, r.amount AS refundAmount,
              r.currency_code AS refundCurrencyCode
       FROM refund_links l JOIN transactions r ON r.id = l.refund_id AND r.user_id = l.user_id
       WHERE l.user_id = ? AND (l.original_id = ? OR l.refund_id = ?)`,
    )
    .bind(userId, before.id, before.id)
    .all<RefundShare & { refundAmount: string; refundCurrencyCode: string }>();
  const refunds = new Map(
    results.map((link) => [link.refundId, { amount: link.refundAmount, currencyCode: link.refundCurrencyCode }]),
  );
  const refusal = refundEditRefusal(before, after, results, refunds);
  if (refusal) throw refusal;
}

interface StoredRow {
  id: string;
  type: TransactionType;
  amount: string;
  currency_code: string;
  is_planned: number;
  deleted_at: number | null;
  transfer_id: string | null;
}

/** Both sides and what `refundRefusal` needs about them, read fresh; `NotFoundError` unless the user has both. */
async function readRefundState(db: D1Database, userId: string, originalId: string, refundId: string) {
  const [found, touching] = await Promise.all([
    db
      .prepare(
        `SELECT id, type, amount, currency_code, is_planned, deleted_at, transfer_id FROM transactions
         WHERE user_id = ?
           AND (id IN (?, ?) OR id IN (SELECT refund_id FROM refund_links WHERE user_id = ? AND original_id = ?))`,
      )
      .bind(userId, originalId, refundId, userId, originalId)
      .all<StoredRow>(),
    db
      .prepare(
        `SELECT original_id AS originalId, refund_id AS refundId, amount FROM refund_links
         WHERE user_id = ? AND (original_id IN (?, ?) OR refund_id IN (?, ?))`,
      )
      .bind(userId, originalId, refundId, originalId, refundId)
      .all<RefundShare>(),
  ]);
  const rows = new Map<string, RefundRow>(
    found.results.map((row) => [
      row.id,
      {
        id: row.id,
        type: row.type,
        amount: row.amount,
        currencyCode: row.currency_code,
        isPlanned: row.is_planned !== 0,
        trashed: row.deleted_at !== null,
        transferId: row.transfer_id,
      },
    ]),
  );
  const original = rows.get(originalId);
  const refund = rows.get(refundId);
  if (!original) throw new NotFoundError(`transaction ${originalId}`);
  if (!refund) throw new NotFoundError(`transaction ${refundId}`);
  return { original, refund, rows, links: touching.results };
}

export interface LinkRefundInput {
  userId: string;
  originalId: string;
  refundId: string;
  /** A decimal string in the refund's currency; left out or null, the whole refund. */
  amount?: string | null;
}

/**
 * Links a refund to its original (see `refundRefusal`). An amount equal to the refund's is stored as the whole
 * refund. The caps are sums of TEXT decimals, which SQL cannot do, so they are checked here and the caller must run
 * this inside the user's ledger queue; the insert still requires both rows to be as they were read. No balance moves.
 */
export async function linkRefund(db: D1Database, input: LinkRefundInput): Promise<RefundLinkDto> {
  const { original, refund, rows, links } = await readRefundState(db, input.userId, input.originalId, input.refundId);
  const sent = input.amount == null ? null : normalizeMoney(input.amount);
  const share: RefundShare = {
    originalId: original.id,
    refundId: refund.id,
    amount: sent !== null && new Big(sent).eq(refund.amount) ? null : sent,
  };
  const refusal = refundRefusal(share, rows, links);
  if (refusal) throw refusal;

  const id = crypto.randomUUID().replaceAll('-', '');
  const asRead = (row: RefundRow) => [row.id, row.type, row.amount, row.currencyCode];
  const { meta } = await db
    .prepare(
      `INSERT INTO refund_links (id, user_id, original_id, refund_id, amount)
       SELECT ?, ?, ?, ?, ?
       WHERE (SELECT COUNT(*) FROM transactions
              WHERE user_id = ? AND deleted_at IS NULL AND is_planned = 0 AND transfer_id IS NULL
                AND ((id = ? AND type = ? AND amount = ? AND currency_code = ?)
                  OR (id = ? AND type = ? AND amount = ? AND currency_code = ?))) = 2`,
    )
    .bind(id, input.userId, original.id, refund.id, share.amount, input.userId, ...asRead(original), ...asRead(refund))
    .run();
  if (meta.changes === 0) throw new ConcurrencyError('a linked transaction changed during the link');
  return { id, ...share };
}

/** Removes a refund link. Both transactions stay as they are, and no balance moves. */
export async function unlinkRefund(db: D1Database, p: { userId: string; linkId: string }): Promise<void> {
  const { meta } = await db
    .prepare('DELETE FROM refund_links WHERE id = ? AND user_id = ?')
    .bind(p.linkId, p.userId)
    .run();
  if (meta.changes === 0) throw new NotFoundError(`refund link ${p.linkId}`);
}
