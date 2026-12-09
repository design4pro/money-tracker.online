import { Link } from '@tanstack/react-router';
import { Button } from '~/components/ui/button';
import type { NavLink } from '~/lib/navigation';

/**
 * The pages of one section (Settings, Planning, Transactions) as a wrapping row of links above the page heading. Each
 * is its own page, so these are links rather than tabs. `Link` sets `aria-current="page"` on the open one, and that
 * attribute alone draws the current style. `sectionOnly` names the link whose page is open but is not the current
 * page, because the sidebar's account row is (Transactions filtered to an account). That link only marks its section
 * with `aria-current="true"`, drawn with the same style, and matches its path exactly.
 */
export function SectionNav({ label, links, sectionOnly }: { label: string; links: NavLink[]; sectionOnly?: string }) {
  return (
    <nav aria-label={label} className="mb-3">
      <ul className="flex flex-wrap gap-1">
        {links.map(({ to, label: text }) => (
          <li key={to}>
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="font-normal hover:bg-fill/50 aria-[current=page]:bg-fill aria-[current=page]:font-medium aria-[current=true]:bg-fill aria-[current=true]:font-medium"
            >
              <Link
                to={to}
                activeOptions={{ exact: to === '/settings' || to === '/transactions' || to === sectionOnly }}
                aria-current={to === sectionOnly ? 'true' : undefined}
              >
                {text}
              </Link>
            </Button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
