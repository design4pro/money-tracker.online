import { ReceiptText, Undo2 } from 'lucide-react';
import { Badge } from '~/components/ui/badge';
import { cn } from '~/lib/utils';

import type { RefundMarkDto } from '@mt/shared';

/**
 * Says that a transaction row gives money back ("Refund") or got some back ("Refunded"). It names no amount:
 * `refundedAmount` leaves out refunds in another currency, so it can be 0 on a refunded transaction.
 */
export function RefundMarker({ role, className }: { role: RefundMarkDto['role']; className?: string }) {
  const Icon = role === 'refund' ? Undo2 : ReceiptText;
  return (
    <Badge variant="outline" className={cn(className)}>
      <Icon aria-hidden />
      {role === 'refund' ? 'Refund' : 'Refunded'}
    </Badge>
  );
}
