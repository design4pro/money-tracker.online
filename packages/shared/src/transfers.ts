import { z } from 'zod';

/** Unsigned decimal within DECIMAL(36,18). The API normalizes it; the ledger checks it is above zero. */
const unsignedMoney = z
  .string()
  .regex(/^\d{1,18}(\.\d{1,18})?$/, 'must be a decimal string with at most 18 integer and 18 fractional digits');

/**
 * Edit of a whole transfer. Every field is optional; at least one must be present.
 * One currency: the legs always carry the same amount, so one sent amount sets both.
 * Two currencies: changing an amount needs both amounts.
 */
export const updateTransferBody = z
  .object({
    fromAccountId: z.string().min(1).optional(),
    toAccountId: z.string().min(1).optional(),
    fromAmount: unsignedMoney.optional(),
    toAmount: unsignedMoney.optional(),
    /**
     * Base-currency value for both legs. When omitted and the source amount, its currency or a leg's day changes,
     * each leg is priced from the source amount at its own day.
     */
    refAmount: unsignedMoney.optional(),
    time: z.iso.datetime().optional(),
    note: z.string().max(2048).nullable().optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), { message: 'nothing to update' })
  .refine((b) => !b.fromAccountId || b.fromAccountId !== b.toAccountId, {
    message: 'a transfer needs two different accounts',
    path: ['toAccountId'],
  });
export type UpdateTransferBody = z.infer<typeof updateTransferBody>;

/** Both legs of a transfer as one object. Money is a decimal string; `time` is ISO 8601. */
export interface TransferDto {
  transferId: string;
  fromTransactionId: string;
  toTransactionId: string;
  fromAccountId: string;
  toAccountId: string;
  fromCurrencyCode: string;
  toCurrencyCode: string;
  fromAmount: string;
  toAmount: string;
  /** The source leg's amount in the base currency. */
  refAmount: string;
  time: string;
  note: string | null;
  trashed: boolean;
}
