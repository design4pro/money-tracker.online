import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthEndpoint, createAuthMiddleware, getSessionFromCtx, isAPIError } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';

/** How long a demo account, and its session, live before the account's `LedgerDO` removes it. */
export const DEMO_LIFETIME_MS = 4 * 60 * 60 * 1000;

/** The domain is reserved (RFC 2606), so no mail can ever reach a demo account. */
const DEMO_EMAIL_DOMAIN = 'demo.invalid';

/**
 * The only way to create a demo account: `auth.api.startDemo`, called by `POST /api/demo`. The endpoint is
 * `SERVER_ONLY`, so Better Auth's HTTP router never mounts it and no request to `/api/auth/*` can reach it. It creates
 * the user (email verified, `demoExpiresAt` set) and a session that ends at the same moment, and sets the session
 * cookie, which lives as long as the session.
 */
export const demo = () =>
  ({
    id: 'demo',
    endpoints: {
      startDemo: createAuthEndpoint('/demo/start', { method: 'POST', metadata: { SERVER_ONLY: true } }, async (ctx) => {
        const now = new Date();
        const expiresAt = new Date(now.getTime() + DEMO_LIFETIME_MS);
        const email = `demo-${crypto.randomUUID()}@${DEMO_EMAIL_DOMAIN}`;
        const user = await ctx.context.internalAdapter.createUser(
          { email, emailVerified: true, name: 'Demo', demoExpiresAt: expiresAt, createdAt: now, updatedAt: now },
          { method: 'demo' },
        );
        const session = await ctx.context.internalAdapter.createSession(user.id, false, { expiresAt }, true);
        await setSessionCookie(ctx, { session, user }, false, { maxAge: Math.floor(DEMO_LIFETIME_MS / 1000) });
        return ctx.json({ userId: user.id, email, expiresAt: expiresAt.toISOString() });
      }),
    },
  }) satisfies BetterAuthPlugin;

/** Better Auth endpoints a demo account may not call: they tie the account to a person or a login. */
const RESTRICTED = new Set([
  '/change-email',
  '/change-password',
  '/delete-user',
  '/delete-user/callback',
  '/link-social',
  '/password/set',
  '/unlink-account',
  '/passkey/generate-register-options',
  '/passkey/verify-registration',
]);

/** Whether a user is a demo account: only the demo plugin writes `demoExpiresAt`. */
export const isDemoUser = (user: object): boolean => Boolean((user as { demoExpiresAt?: Date | null }).demoExpiresAt);

/** Signing out ends a demo at once. */
const SIGN_OUT = '/sign-out';

/** Signing up replaces a demo, but only once the new account exists. */
const SIGN_UP = '/sign-up/email';

/** What the guard asks of the application, which owns the ledger writer and the log. */
export interface DemoHooks {
  /** Removes the account at once (its `LedgerDO` does, so the ledger goes with the user). */
  remove: (user: { id: string; email: string }) => Promise<void>;
  /** A restricted endpoint was refused. */
  refused: (userId: string) => void;
  /** Removing the account on sign out failed; the sign out still goes through and the sweep removes the account. */
  removeFailed?: (userId: string, error: unknown) => void;
}

/** The demo accounts whose sign up is in flight, keyed by request, for the `after` hook. */
const signingUp = new WeakMap<object, { id: string; email: string }>();

/**
 * Hooks on every Better Auth endpoint. `before`: a session whose user has `demoExpiresAt` gets 403 `demo_restricted` on
 * the restricted endpoints, and its account is removed on sign out. A sign up from a demo notes the demo account, and
 * `after` removes it only when the sign up stored a new account, so a failed one (short password, taken email, including
 * the 200 a taken email gets under email verification) keeps the demo.
 * Other sessions pass untouched.
 */
export const demoGuard = (hooks: DemoHooks) => {
  const removeSafely = async (user: { id: string; email: string }) => {
    try {
      await hooks.remove(user);
    } catch (error) {
      hooks.removeFailed?.(user.id, error);
    }
  };
  return {
    before: createAuthMiddleware(async (ctx) => {
      const restricted = RESTRICTED.has(ctx.path);
      if (!restricted && ctx.path !== SIGN_OUT && ctx.path !== SIGN_UP) return;
      const session = await getSessionFromCtx(ctx, { disableRefresh: true });
      if (!session || !isDemoUser(session.user)) return;
      if (restricted) {
        hooks.refused(session.user.id);
        throw new APIError('FORBIDDEN', { message: 'demo_restricted', code: 'DEMO_RESTRICTED' });
      }
      if (ctx.path === SIGN_OUT) await removeSafely(session.user);
      else if (ctx.request) signingUp.set(ctx.request, session.user);
    }),
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== SIGN_UP || !ctx.request) return;
      const demoUser = signingUp.get(ctx.request);
      if (!demoUser) return;
      signingUp.delete(ctx.request);
      const returned = ctx.context.returned;
      if (isAPIError(returned)) return;
      // With email verification on, Better Auth answers a taken email with 200 and a made-up user that was never
      // stored, so the demo goes only when the returned user exists and is not the demo itself.
      const created = (returned as { user?: { id?: string } } | undefined)?.user?.id;
      if (!created || created === demoUser.id) return;
      if (await ctx.context.internalAdapter.findUserById(created)) await removeSafely(demoUser);
    }),
  };
};
