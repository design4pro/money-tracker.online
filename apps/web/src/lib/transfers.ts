import { formatMoney } from '~/lib/format';

import type { TransactionDto } from '@mt/shared';

/**
 * The title of the dialog that deletes a transfer for good. It names the transfer as every delete does (DESIGN.md,
 * Row actions): by its note when it has one, otherwise by the amount sent and both accounts.
 *
 * `legs` are the transfer's legs that are on screen. The sending leg is the expense, the receiving leg the income.
 * Both legs are usually listed together; when only one is, the title names the account that one knows.
 */
export function deleteTransferTitle(legs: TransactionDto[], accountName: (accountId: string) => string): string {
  const from = legs.find((leg) => leg.type === 'expense');
  const to = legs.find((leg) => leg.type === 'income');
  const note = (from ?? to)?.note;
  if (note) return `Delete transfer “${note}”?`;
  const shown = from ?? to;
  if (!shown) return 'Delete this transfer?';
  const amount = formatMoney({ amount: shown.amount, currency: shown.currencyCode });
  const route = [from && `from ${accountName(from.accountId)}`, to && `to ${accountName(to.accountId)}`]
    .filter(Boolean)
    .join(' ');
  return `Delete the ${amount} transfer ${route}?`;
}
