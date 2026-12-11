import { Money } from '~/components/money';

import type { TransactionGroupDto } from '@mt/shared';

/**
 * A group's net in a table cell that sets `--amount-box`. The net is in the base currency; without one it cannot be
 * shown.
 */
export function GroupNet({ group, currency }: { group: TransactionGroupDto; currency: string | null }) {
  if (!currency) return '–';
  return (
    <Money
      amount={group.summary.net}
      currency={currency}
      change
      fit="var(--amount-box)"
      wrap
      className="font-medium @3xl:whitespace-nowrap"
    />
  );
}
