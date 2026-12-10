import { ChangeBadge } from '~/components/dashboard/net-worth-widget';
import { spendingChange } from '~/lib/dashboard-figures';

/**
 * How spending compares with the previous month or report range, as a badge: a rise is red (↗), a fall green (↘), and `New` is plain
 * when nothing was spent before. With no spending in either month there is nothing to compare: `none` says so ("—"
 * to the eye, "no spending in either month" to a screen reader) and the badge is left out when `none` is false.
 */
export function SpendingChangeBadge({
  current,
  previous,
  none = true,
  className,
}: {
  current: string;
  previous: string;
  /** Show "—" when both months are 0, instead of nothing. */
  none?: boolean;
  className?: string;
}) {
  const change = spendingChange(current, previous);
  if (change === null) {
    if (!none) return null;
    return (
      <span className={className}>
        <span aria-hidden="true">—</span>
        <span className="sr-only">no spending in either month</span>
      </span>
    );
  }
  return <ChangeBadge percent={'isNew' in change ? 'new' : change.percent} tone="cost" className={className} />;
}
