import { createFileRoute, redirect } from '@tanstack/react-router';

/** The page moved under Settings. Inside `_app`, so a signed-out visitor signs in first and then lands there. */
export const Route = createFileRoute('/_app/payees')({
  beforeLoad: () => {
    throw redirect({ to: '/settings/payees', statusCode: 301 });
  },
});
