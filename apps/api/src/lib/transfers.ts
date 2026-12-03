import { and, eq } from 'drizzle-orm';

import { schema } from '@mt/db';
import { NotFoundError } from '@mt/ledger';
import type { TransferDto } from '@mt/shared';

import type { Db } from './db';

/** Both legs of the user's transfer as one object, also when it is in the trash. 404 unless both legs exist. */
export async function readTransferDto(db: Db, userId: string, transferId: string): Promise<TransferDto> {
  const t = schema.transactions;
  const rows = await db
    .select()
    .from(t)
    .where(and(eq(t.transferId, transferId), eq(t.userId, userId)));
  const from = rows.find((row) => row.type === 'expense');
  const to = rows.find((row) => row.type === 'income');
  if (!from || !to) throw new NotFoundError(`transfer ${transferId}`);
  return {
    transferId,
    fromTransactionId: from.id,
    toTransactionId: to.id,
    fromAccountId: from.accountId,
    toAccountId: to.accountId,
    fromCurrencyCode: from.currencyCode,
    toCurrencyCode: to.currencyCode,
    fromAmount: from.amount,
    toAmount: to.amount,
    refAmount: from.refAmount,
    time: from.time.toISOString(),
    note: from.note,
    trashed: from.deletedAt !== null || to.deletedAt !== null,
  };
}
