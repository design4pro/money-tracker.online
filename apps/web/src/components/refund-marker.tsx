import { ReceiptText, Undo2 } from 'lucide-react';
import { Badge } from '~/components/ui/badge';

import type { RefundMarkDto } from '@mt/shared';

const MARKS = {
  refund: { label: 'Refund', Icon: Undo2 },
  refunded: { label: 'Refunded', Icon: ReceiptText },
};

/**
 * Says that a transaction row gives money back ("Refund") or got some back ("Refunded"). It names no amount:
 * `refundedAmount` leaves out refunds in another currency, so it can be 0 on a refunded transaction.
 */
export function RefundMarker({ role, className }: { role: RefundMarkDto['role']; className?: string }) {
  const { label, Icon } = MARKS[role];
  return (
    <Badge variant="outline" className={className}>
      <Icon aria-hidden />
      {label}
    </Badge>
  );
}
