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
      // Better Auth's `/list-sessions` needs a recent sign-in and answers with every session's token, which is all it
      // takes to use one. This route needs a session only, and names the fields it returns so that no token or IP
      // address can slip in.
      listSignInSessions: createAuthEndpoint(
        '/session/list',
        { method: 'GET', use: [sensitiveSessionMiddleware] },
        async (ctx) => {
          const { session: current, user } = ctx.context.session;
          const active = await ctx.context.internalAdapter.listSessions(user.id, { onlyActiveSessions: true });
          // One read returns a limited number of rows, and the caller's session must be among them.
          const sessions = active.some(({ id }) => id === current.id) ? active : [current, ...active];
          return ctx.json(
            sessions.map(({ id, userAgent, createdAt, updatedAt, expiresAt }) => ({
              id,
              userAgent: userAgent ?? null,
              createdAt,
              updatedAt,
              expiresAt,
              current: id === current.id,
            })),
          );
        },
      ),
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
