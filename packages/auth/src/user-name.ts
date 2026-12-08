import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';

import { USER_NAME_MAX_LENGTH } from '@mt/shared';

/** The paths where the caller types the user's name. */
const NAMING = new Set(['/sign-up/email', '/update-user']);

/**
 * Refuses a typed user name that is too long, or not text (`/update-user` does not check that itself). Only a write
 * is checked, so a user who already has a longer name keeps it and signs in as before.
 */
export const userName = () =>
  ({
    id: 'user-name',
    hooks: {
      before: [
        {
          matcher: (context) => NAMING.has(context.path ?? ''),
          handler: createAuthMiddleware(async (ctx) => {
            const name = (ctx.body as { name?: unknown } | undefined)?.name;
            if (name === undefined) return;
            if (typeof name !== 'string' || name.length > USER_NAME_MAX_LENGTH) {
              throw new APIError('BAD_REQUEST', {
                message: `A name has at most ${USER_NAME_MAX_LENGTH} characters.`,
                code: 'NAME_TOO_LONG',
              });
            }
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin;

/**
 * Cuts a name the user did not type here, such as a social provider's, between whole characters. A value that is not
 * text, which a provider may send whatever the types say, gives an empty name.
 */
export function truncateUserName(name: unknown): string {
  if (typeof name !== 'string') return '';
  let kept = '';
  for (const character of name) {
    if (kept.length + character.length > USER_NAME_MAX_LENGTH) break;
    kept += character;
  }
  return kept;
}
