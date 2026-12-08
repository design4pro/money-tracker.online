import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';

import { ACCOUNT_NAME_MAX_LENGTH } from '@mt/shared';

/** The paths where the caller types the account's name. */
const NAMING = new Set(['/sign-up/email', '/update-user']);

/**
 * Refuses a typed account name that is too long, or not text (`/update-user` does not check that itself). Only a write
 * is checked, so an account that already has a longer name keeps it and signs in as before.
 */
export const accountName = () =>
  ({
    id: 'account-name',
    hooks: {
      before: [
        {
          matcher: (context) => NAMING.has(context.path ?? ''),
          handler: createAuthMiddleware(async (ctx) => {
            const name = (ctx.body as { name?: unknown } | undefined)?.name;
            if (name === undefined) return;
            if (typeof name !== 'string' || name.length > ACCOUNT_NAME_MAX_LENGTH) {
              throw new APIError('BAD_REQUEST', {
                message: `A name has at most ${ACCOUNT_NAME_MAX_LENGTH} characters.`,
                code: 'NAME_TOO_LONG',
              });
            }
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin;

/** Cuts a name the user did not type here, such as a social provider's, between whole characters. */
export function truncateAccountName(name: string): string {
  let kept = '';
  for (const character of name) {
    if (kept.length + character.length > ACCOUNT_NAME_MAX_LENGTH) break;
    kept += character;
  }
  return kept;
}
