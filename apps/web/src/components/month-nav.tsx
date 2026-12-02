import { Link } from '@tanstack/react-router';
import { buttonVariants } from '~/components/ui/button';
import { monthLabel, shiftMonth } from '~/lib/months';

/** Previous and next month links for a page whose `month` search parameter picks the month shown. */
export function MonthNav({ to, month }: { to: '/budget' | '/dashboard'; month: string }) {
  return (
    <nav aria-label="Month" className="flex items-center gap-2">
      <Link
        to={to}
        search={{ month: shiftMonth(month, -1) }}
        className={buttonVariants({ variant: 'outline', size: 'sm' })}
      >
        Previous month
      </Link>
      <span aria-live="polite" className="min-w-36 text-center font-medium">
        {monthLabel(month)}
      </span>
      <Link
        to={to}
        search={{ month: shiftMonth(month, 1) }}
        className={buttonVariants({ variant: 'outline', size: 'sm' })}
      >
        Next month
      </Link>
    </nav>
  );
}
