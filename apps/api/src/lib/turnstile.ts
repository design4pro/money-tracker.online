const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const SITEVERIFY_TIMEOUT_MS = 5000;

export type TurnstileVerdict = 'passed' | 'failed' | 'unavailable';

/**
 * Asks Cloudflare whether a Turnstile token is good (ADR-0011). `unavailable` means there is no verdict: siteverify
 * could not be reached, did not answer in time, or answered something unreadable or not 200. Only `success` is read;
 * the widget's allowed hostnames stand in for a `hostname` check, which test keys cannot exercise.
 */
export async function verifyTurnstile({
  secret,
  token,
  remoteip,
}: {
  secret: string;
  token: string;
  remoteip?: string;
}): Promise<TurnstileVerdict> {
  const body = new URLSearchParams({ secret, response: token });
  if (remoteip) body.set('remoteip', remoteip);
  try {
    const response = await fetch(SITEVERIFY_URL, {
      method: 'POST',
      body,
      signal: AbortSignal.timeout(SITEVERIFY_TIMEOUT_MS),
    });
    if (response.status !== 200) return 'unavailable';
    const result = await response.json<{ success?: unknown }>();
    return result.success === true ? 'passed' : 'failed';
  } catch (error) {
    console.error('turnstile siteverify failed', error);
    return 'unavailable';
  }
}
