import { oauthErrorURL, type Auth } from '@mt/auth';

/** How long an OAuth callback may wait for the provider's token and profile endpoints. */
const PROVIDER_DEADLINE_MS = 10_000;

/**
 * Answers an OAuth callback within the deadline: Better Auth's response as it is, or a redirect with
 * `error=provider_timeout` and the provider's id to the flow's error URL, `/login` when it has none.
 */
export async function handleOAuthCallback(request: Request, auth: Auth, appOrigin: string): Promise<Response> {
  const url = new URL(request.url);
  const provider = url.pathname.split('/').pop()!;
  const state = url.searchParams.get('state');
  const errorURL = state ? await oauthErrorURL(auth, state) : undefined;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<Response>((resolve) => {
    timer = setTimeout(() => {
      console.error('oauth callback timed out', provider);
      const target = new URL(errorURL ?? '/login', appOrigin);
      target.searchParams.set('error', 'provider_timeout');
      target.searchParams.set('provider', provider);
      resolve(new Response(null, { status: 302, headers: { location: target.href } }));
    }, PROVIDER_DEADLINE_MS);
  });
  try {
    return await Promise.race([auth.handler(request), deadline]);
  } finally {
    clearTimeout(timer);
  }
}
