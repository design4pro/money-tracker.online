import { createAuthClient } from 'better-auth/react';

/** Same origin as the web app: `/api/auth/*` is forwarded to the API Worker by the server route. */
export const authClient = createAuthClient();
