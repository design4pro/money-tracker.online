import { getAuthStateVerificationIdentifier } from 'better-auth';

import type { Auth } from './auth';

/**
 * The `errorCallbackURL` an OAuth flow was started with, found by the `state` its callback carries. Better Auth
 * validated its origin then. The callback deletes the stored flow, so read this before handling the request.
 */
export async function oauthErrorURL(auth: Auth, state: string): Promise<string | undefined> {
  const { internalAdapter } = await auth.$context;
  const flow = await internalAdapter.findVerificationValue(getAuthStateVerificationIdentifier(state));
  return flow ? (JSON.parse(flow.value) as { errorURL?: string }).errorURL : undefined;
}
