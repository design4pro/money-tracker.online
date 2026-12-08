import type { BetterAuthPlugin } from 'better-auth';
import { createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';

/**
 * Keeps a new passkey filed on the device under the account's email, which is what its autofill list shows. The passkey
 * plugin lets a `name` query parameter replace it, and its browser client puts the passkey's own name there ("Chrome on
 * Mac"). Without a session the endpoint refuses the request itself.
 */
export const passkeyAccountName = () =>
  ({
    id: 'passkey-account-name',
    hooks: {
      before: [
        {
          matcher: (context) => context.path === '/passkey/generate-register-options',
          handler: createAuthMiddleware(async (ctx) => {
            const session = await getSessionFromCtx(ctx);
            if (session) return { context: { query: { name: session.user.email } } };
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin;
