import { Link, useRouterState } from '@tanstack/react-router';
import { isPathActive, isPlanningPath, isTransactionsSubPath, MAIN_NAV } from '~/lib/navigation';
import { cn } from '~/lib/utils';

/**
 * The sidebar's five main destinations on narrow screens; Planning opens Budget and stays current on Goals, Trackers
 * and Recurring. Items are 48px tall (WCAG 2.5.8) and as wide as their label in bold, sharing the spare width, so the
 * bar fits at 320px and the current label's weight never shifts it.
 */
export function BottomNav() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  return (
    <nav
      aria-label="Quick links"
      className="fixed inset-x-0 bottom-0 z-20 flex border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {MAIN_NAV.map(({ to, label, icon: Icon, children }) => {
        const section = Boolean(children);
        const subPage = to === '/transactions' && isTransactionsSubPath(pathname);
        const current = section ? isPlanningPath(pathname) : isPathActive(to, pathname);
        return (
          <Link
            key={label}
            to={to}
            // A section's link is current on every page of the section. The router still marks `aria-current="page"`
            // on its own page (Budget). Transactions is also current on the groups and automations pages, which the router does not
            // count as its own.
            activeOptions={subPage ? { exact: true } : undefined}
            aria-current={(section || subPage) && current ? 'true' : undefined}
            className={cn(
              'flex min-h-12 flex-auto flex-col items-center justify-center gap-0.5 text-xs whitespace-nowrap [&_svg]:size-5',
              current && 'font-semibold text-brand',
            )}
          >
            <Icon aria-hidden="true" />
            <span className="grid">
              <span className="col-start-1 row-start-1">{label}</span>
              <span aria-hidden="true" className="invisible col-start-1 row-start-1 font-semibold">
                {label}
              </span>
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
