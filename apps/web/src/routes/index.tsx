import { createFileRoute, redirect } from '@tanstack/react-router';

// The signed-in area guards itself and sends visitors without a session to /login.
export const Route = createFileRoute('/')({
  beforeLoad: () => {
    throw redirect({ to: '/accounts' });
  },
});
