import { createFileRoute, Outlet } from '@tanstack/react-router';
import { SectionNav } from '~/components/section-nav';
import { SETTINGS_LINKS } from '~/lib/navigation';

/** Settings and its sub-pages: each page keeps its own heading, below the section nav. */
export const Route = createFileRoute('/_app/settings')({
  component: SettingsLayout,
});

function SettingsLayout() {
  return (
    <>
      <SectionNav label="Settings" links={SETTINGS_LINKS} />
      <Outlet />
    </>
  );
}
