import { Link } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { buttonVariants } from '~/components/ui/button';
import { monthLabel, shiftMonth } from '~/lib/months';

/**
 * Previous and next month links for a page whose `month` search parameter picks the month shown. The arrows are
 * icon buttons so the control fits beside a page title on a phone; their names stay "Previous month" and "Next month".
 * The page's other search parameters stay as they are.
 */
export function MonthNav({ to, month }: { to: '/budget' | '/dashboard' | '/analytics'; month: string }) {
  return (
    <nav aria-label="Month" className="flex items-center gap-1">
      <Link
        to={to}
        search={(prev) => ({ ...prev, month: shiftMonth(month, -1) })}
        aria-label="Previous month"
        title="Previous month"
        className={buttonVariants({ variant: 'outline', size: 'icon-sm' })}
      >
        <ChevronLeft aria-hidden="true" />
      </Link>
      <span aria-live="polite" className="min-w-32 text-center font-medium tabular-nums">
        {monthLabel(month)}
      </span>
      <Link
        to={to}
        search={(prev) => ({ ...prev, month: shiftMonth(month, 1) })}
        aria-label="Next month"
        title="Next month"
        className={buttonVariants({ variant: 'outline', size: 'icon-sm' })}
      >
        <ChevronRight aria-hidden="true" />
      </Link>
    </nav>
  );
}
