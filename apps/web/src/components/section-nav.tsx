import { Link } from '@tanstack/react-router';
import { Button } from '~/components/ui/button';
import type { NavLink } from '~/lib/navigation';

/**
 * The pages of one section (Settings, Planning) as a wrapping row of links above the page heading. Each is its own
 * page, so these are links rather than tabs. `Link` sets `aria-current="page"` on the open one, and that attribute
 * alone draws the current style.
 */
export function SectionNav({ label, links }: { label: string; links: NavLink[] }) {
  return (
    <nav aria-label={label} className="mb-3">
      <ul className="flex flex-wrap gap-1">
        {links.map(({ to, label: text }) => (
          <li key={to}>
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="font-normal hover:bg-fill/50 aria-[current=page]:bg-fill aria-[current=page]:font-medium"
            >
              <Link to={to} activeOptions={{ exact: to === '/settings' }}>
                {text}
              </Link>
            </Button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
