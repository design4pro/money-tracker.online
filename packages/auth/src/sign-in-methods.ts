import type { BetterAuthPlugin } from 'better-auth';
import { createAuthEndpoint, freshSessionMiddleware, sensitiveSessionMiddleware, setPassword } from 'better-auth/api';

/** A social provider this app can offer. */
export type SocialProvider = 'google' | 'github';

/**
 * The home of the rules about a user's password, social sign-ins and sessions. `providers` are the ones configured in
 * this deployment: a link to any other provider cannot be used to sign in.
 */
export const signInMethods = (providers: ReadonlySet<SocialProvider>) =>
  ({
    id: 'sign-in-methods',
    options: { providers },
    endpoints: {
      // Better Auth's `setPassword` is server-only, so this is its HTTP route. The length checks and the
      // `PASSWORD_ALREADY_SET` refusal are its own. A first password has no current one to check, so it needs a recent
      // sign-in: a stolen older session cannot add one and keep access.
      setFirstPassword: createAuthEndpoint(
        '/password/set',
        { method: 'POST', use: [sensitiveSessionMiddleware, freshSessionMiddleware] },
        async (ctx) => ctx.json(await setPassword({ body: ctx.body, headers: ctx.headers!, context: ctx.context })),
      ),
    },
  }) satisfies BetterAuthPlugin;
