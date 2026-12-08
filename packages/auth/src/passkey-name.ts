import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';

import { PASSKEY_NAME_MAX_LENGTH } from '@mt/shared';

/** The paths that store a passkey's name. */
const NAMING = new Set(['/passkey/verify-registration', '/passkey/update-passkey']);

/**
 * Refuses a passkey name longer than the field of the Sign-in page takes. A missing name, or one that is not text, is
 * left to the endpoint's own body validation.
 */
export const passkeyName = () =>
  ({
    id: 'passkey-name',
    hooks: {
      before: [
        {
          matcher: (context) => NAMING.has(context.path ?? ''),
          handler: createAuthMiddleware(async (ctx) => {
            const name = (ctx.body as { name?: unknown } | undefined)?.name;
            if (typeof name === 'string' && name.trim().length > PASSKEY_NAME_MAX_LENGTH) {
              throw new APIError('BAD_REQUEST', {
                message: `A passkey name has at most ${PASSKEY_NAME_MAX_LENGTH} characters.`,
                code: 'PASSKEY_NAME_TOO_LONG',
              });
            }
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin;
