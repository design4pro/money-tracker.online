import type { BetterAuthPlugin } from 'better-auth';
import { createAuthMiddleware, isAPIError } from 'better-auth/api';

/** The path that stores a new passkey; it answers with the stored row. */
const VERIFY_REGISTRATION = '/passkey/verify-registration';

interface StoredPasskey {
  userId: string;
  name?: string | null;
  createdAt: Date;
}

/** Tells `notify` about every passkey that was stored, so the account's owner hears of a new way in. */
export const passkeyNotice = (notify: (user: { email: string; name: string }, passkey: StoredPasskey) => void) =>
  ({
    id: 'passkey-notice',
    hooks: {
      after: [
        {
          matcher: (context) => context.path === VERIFY_REGISTRATION,
          handler: createAuthMiddleware(async (ctx) => {
            const returned = ctx.context.returned;
            if (!returned || isAPIError(returned)) return;
            const passkey = returned as StoredPasskey;
            const user = await ctx.context.internalAdapter.findUserById(passkey.userId);
            if (user) notify(user, passkey);
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin;
