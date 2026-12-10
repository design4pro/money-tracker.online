import type { BetterAuthPlugin } from 'better-auth';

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
  }) satisfies BetterAuthPlugin;
