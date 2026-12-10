import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

/**
 * A widget with nothing to show: one sentence that says what is missing, then at most one link to where it is fixed,
 * centred in the panel, 44px tall on a touch screen. No icon and no button; the card's header already links to the
 * page.
 */
export function WidgetEmpty({
  children,
  link,
}: {
  children: ReactNode;
  link?: {
    to: '/accounts' | '/transactions' | '/recurring' | '/budget' | '/goals' | '/trackers';
    search?: { month: string };
    label: string;
  };
}) {
  return (
    <div className="flex min-h-32 flex-col items-center justify-center gap-1 text-center">
      <p className="text-sm text-muted-foreground">{children}</p>
      {link && (
        <Link
          to={link.to}
          search={link.search}
          className="text-sm text-link underline underline-offset-4 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
        >
          {link.label}
        </Link>
      )}
    </div>
  );
}

/** "{n} more on {Page}", the link under a capped list, 44px tall on a touch screen. */
export function WidgetMore({
  count,
  page,
  to,
  search,
}: {
  count: number;
  page: string;
  to: '/recurring' | '/budget' | '/goals' | '/trackers';
  search?: { month: string };
}) {
  if (count <= 0) return null;
  return (
    <Link
      to={to}
      search={search}
      className="text-sm text-link underline underline-offset-4 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
    >
      {count} more on {page}
    </Link>
  );
}
