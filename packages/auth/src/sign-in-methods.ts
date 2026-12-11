import { BASE_ERROR_CODES, type BetterAuthPlugin } from 'better-auth';
import {
  APIError,
  createAuthEndpoint,
  createAuthMiddleware,
  freshSessionMiddleware,
  isAPIError,
  sensitiveSessionMiddleware,
  setPassword,
} from 'better-auth/api';
import { and, eq, exists, inArray, isNotNull, ne, or } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { alias } from 'drizzle-orm/sqlite-core';
import { z } from 'zod';

import { schema } from '@mt/db';

/** A social provider this app can offer. */
export type SocialProvider = 'google' | 'github';

/** A change to how an account is signed in to, which its owner is told about. */
export type SignInEvent =
  | { type: 'password-changed' }
  | { type: 'password-set' }
  | { type: 'provider-connected'; provider: SocialProvider };

/** The endpoints that store a password, and what each one did when it succeeds. */
const PASSWORD_EVENTS = new Map<string, 'password-changed' | 'password-set'>([
  ['/change-password', 'password-changed'],
  ['/password/set', 'password-set'],
]);

/** The `providerId` of the account row that holds a user's password. */
const PASSWORD_PROVIDER = 'credential';

/**
 * Deletes a provider link, but only while the user keeps another way to sign in: a password, or a link to a configured
 * provider. A passkey is not one. The check is part of the delete, one statement, so two requests at the same moment
 * cannot each count on the link the other is removing. Answers whether the link was deleted.
 */
async function deleteLinkUnlessLast(db: D1Database, userId: string, id: string, providers: SocialProvider[]) {
  const orm = drizzle(db);
  const { account } = schema;
  const other = alias(account, 'other');
  const anotherWayIn = orm
    .select({ id: other.id })
    .from(other)
    .where(
      and(
        eq(other.userId, userId),
        ne(other.id, id),
        or(
          and(eq(other.providerId, PASSWORD_PROVIDER), isNotNull(other.password)),
          inArray(other.providerId, providers),
        ),
      ),
    );
  const deleted = await orm
    .delete(account)
    .where(and(eq(account.id, id), eq(account.userId, userId), exists(anotherWayIn)))
    .returning({ id: account.id });
  return deleted.length > 0;
}

/**
 * The home of the rules about a user's password, social sign-ins and sessions. `providers` are the ones configured in
 * this deployment: a link to any other provider cannot be used to sign in. `notify` hears of a password changed or set
 * and of a provider connected, so the account's owner can be told; disconnecting a provider sends nothing.
 */
export const signInMethods = (
  db: D1Database,
  providers: ReadonlySet<SocialProvider>,
  notify: (user: { email: string }, event: SignInEvent) => void,
) => {
  // The users stored by this instance whose first account row is still to come: that one is a sign-up, not a connection.
  // An in-memory set is safe only because `createAuth` builds a new instance per request.
  const signingUp = new Set<string>();
  return {
    id: 'sign-in-methods',
    options: { providers },
    // A link is seen where its row is stored: the provider's callback answers a redirect whether it linked or not.
    init: () => ({
      options: {
        databaseHooks: {
          user: { create: { after: async (user) => void signingUp.add(user.id) } },
          account: {
            create: {
              after: async (account, ctx) => {
                if (signingUp.delete(account.userId) || !ctx) return;
                const provider = account.providerId as SocialProvider;
                if (!providers.has(provider)) return;
                // The link is stored by now, so a failure here must not fail the request.
                try {
                  const user = await ctx.context.internalAdapter.findUserById(account.userId);
                  if (user) notify(user, { type: 'provider-connected', provider });
                } catch (error) {
                  console.error('sign-in notice failed', error instanceof Error ? error.message : 'unknown error');
                }
              },
            },
          },
        },
      },
    }),
    hooks: {
      after: [
        {
          matcher: (context) => PASSWORD_EVENTS.has(context.path ?? ''),
          handler: createAuthMiddleware(async (ctx) => {
            const returned = ctx.context.returned;
            if (!returned || isAPIError(returned)) return;
            // Set by the session middleware of both endpoints.
            const user = ctx.context.session?.user;
            if (user) notify(user, { type: PASSWORD_EVENTS.get(ctx.path)! });
          }),
        },
      ],
    },
    endpoints: {
      // Better Auth's `/list-sessions` needs a recent sign-in and answers with every session's token, which is all it
      // takes to use one. This route needs a session only, and names the fields it returns so that no token or IP
      // address can slip in.
      listSignInSessions: createAuthEndpoint(
        '/session/list',
        { method: 'GET', use: [sensitiveSessionMiddleware] },
        async (ctx) => {
          const { session: current, user } = ctx.context.session;
          // `internalAdapter.listSessions` reads 100 rows at most, so the table is read directly, with no such limit.
          const sessions = await ctx.context.adapter.findMany<typeof current>({
            model: 'session',
            where: [
              { field: 'userId', value: user.id },
              { field: 'expiresAt', operator: 'gt', value: new Date() },
            ],
            sortBy: { field: 'updatedAt', direction: 'desc' },
            limit: Number.MAX_SAFE_INTEGER,
          });
          // The caller's session goes first; the sort keeps the others in the order they were read.
          sessions.sort((a, b) => Number(b.id === current.id) - Number(a.id === current.id));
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
      // Better Auth ends one session by its token, which the browser never gets, so this route takes the id from
      // `/session/list`. The delete is scoped by user, and another user's id gets the same 404 as one that does not exist.
      // The current session ends through Sign out only.
      revokeSignInSession: createAuthEndpoint(
        '/session/revoke',
        { method: 'POST', requireHeaders: true, use: [sensitiveSessionMiddleware] },
        async (ctx) => {
          const { user, session: current } = ctx.context.session;
          const id = (ctx.body as { id?: unknown } | undefined)?.id;
          if (typeof id !== 'string' || !id) {
            throw new APIError('BAD_REQUEST', { message: 'A session id is required.', code: 'SESSION_ID_REQUIRED' });
          }
          if (id === current.id) {
            throw new APIError('BAD_REQUEST', {
              message: 'This is your current session. Use Sign out instead.',
              code: 'CURRENT_SESSION',
            });
          }
          const deleted = await ctx.context.adapter.deleteMany({
            model: 'session',
            where: [
              { field: 'id', value: id },
              { field: 'userId', value: user.id },
            ],
          });
          if (!deleted) {
            throw new APIError('NOT_FOUND', { message: 'Session not found.', code: 'SESSION_NOT_FOUND' });
          }
          return ctx.json({ status: true });
        },
      ),
      // Replaces Better Auth's endpoint of this name, which reads the sessions before deleting them and gets 100 rows at
      // most. One delete by user has no such limit. It skips session delete hooks and clears only D1, which is enough
      // while there are no such hooks, no secondary storage and no cookie cache.
      revokeOtherSessions: createAuthEndpoint(
        '/revoke-other-sessions',
        { method: 'POST', requireHeaders: true, use: [sensitiveSessionMiddleware] },
        async (ctx) => {
          const { user, session } = ctx.context.session;
          await ctx.context.adapter.deleteMany({
            model: 'session',
            where: [
              { field: 'userId', value: user.id },
              { field: 'token', operator: 'ne', value: session.token },
            ],
          });
          return ctx.json({ status: true });
        },
      ),
      // Replaces Better Auth's endpoint of this name, which only keeps the last account row, whether or not it can sign
      // the user in, and checks that before a separate delete. It skips account delete hooks, and there are none.
      unlinkAccount: createAuthEndpoint(
        '/unlink-account',
        {
          method: 'POST',
          body: z.object({ accountId: z.string() }),
          use: [sensitiveSessionMiddleware, freshSessionMiddleware],
        },
        async (ctx) => {
          const userId = ctx.context.session.user.id;
          // `accountId` is the id of the account row, not the user's id at the provider.
          const find = async () =>
            (await ctx.context.internalAdapter.findAccounts(userId)).find(({ id }) => id === ctx.body.accountId);
          const link = await find();
          if (!link) throw APIError.from('BAD_REQUEST', BASE_ERROR_CODES.ACCOUNT_NOT_FOUND);
          if (link.providerId === PASSWORD_PROVIDER) {
            throw new APIError('BAD_REQUEST', {
              code: 'PASSWORD_NOT_REMOVABLE',
              message: 'A password cannot be removed',
            });
          }
          if (!(await deleteLinkUnlessLast(db, userId, link.id, [...providers]))) {
            // Nothing was deleted: either another request removed this link first, or it is the last way in.
            if (!(await find())) throw APIError.from('BAD_REQUEST', BASE_ERROR_CODES.ACCOUNT_NOT_FOUND);
            throw new APIError('BAD_REQUEST', {
              code: 'LAST_SIGN_IN_METHOD',
              message: 'This is the last way to sign in',
            });
          }
          return ctx.json({ status: true });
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
  } satisfies BetterAuthPlugin;
};
