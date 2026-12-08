const MINUTE_MS = 60_000;

/** Why a control is disabled in a demo; the demo guard of the API refuses the same actions with 403 `demo_restricted`. */
export const DEMO_REFUSAL = {
  addPasskey: 'Adding a passkey is not available in the demo.',
  restore: 'Restoring a backup is not available in the demo.',
  deleteAccount: 'Deleting the account is not available in the demo. The demo and its data are removed when it ends.',
} as const;

/** Whether the session belongs to a demo account: only those carry an expiry. */
export function isDemoUser(user: { demoExpiresAt?: string | null }): boolean {
  return Boolean(user.demoExpiresAt);
}

/**
 * The time left as `4 h 0 min`, or `59 min` below an hour. A started minute counts as a whole one, so the text never
 * says `0 min` while time is left.
 */
export function formatRemaining(ms: number): string {
  const minutes = Math.max(0, Math.ceil(ms / MINUTE_MS));
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}

/** When the banner next has something new to say: the next change of its text, or the expiry, whichever is first. */
export function nextTickDelay(remainingMs: number): number {
  // One millisecond below the next whole minute left, so the text has changed when the timer fires.
  return Math.min(remainingMs, ((remainingMs - 1) % MINUTE_MS) + 2);
}

export interface DemoStartFailure {
  message: string;
  /** Whether trying again can help; a switched-off demo stays off. */
  canRetry: boolean;
}

/** What `/demo` tells the visitor when `POST /api/demo` fails; `status` is undefined when the request got no answer. */
export function demoStartFailure(status: number | undefined): DemoStartFailure {
  switch (status) {
    case 404:
      return { message: 'The demo is not available right now.', canRetry: false };
    case 429:
      return {
        message: 'Too many demos were started from your network. Wait a minute, then try again.',
        canRetry: true,
      };
    case 503:
      return { message: 'The demo is full right now. Try again in a few minutes.', canRetry: true };
    default:
      return { message: 'The demo could not be started. Try again.', canRetry: true };
  }
}
