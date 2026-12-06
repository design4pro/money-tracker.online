import type { BetterAuthPlugin } from 'better-auth';
import { createAuthEndpoint } from 'better-auth/api';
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
