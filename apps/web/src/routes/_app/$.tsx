import { createFileRoute } from '@tanstack/react-router';
import { NotFound } from '~/components/route-status';

// Any address the app does not know lands here, inside the shell, so the navigation stays at hand.
export const Route = createFileRoute('/_app/$')({
  head: () => ({ meta: [{ title: 'Page not found - money-tracker.online' }] }),
  component: NotFound,
});
