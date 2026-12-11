const MINUTE_MS = 60_000;

/** Why a control is disabled in a demo; the demo guard of the API refuses the same actions with 403 `demo_restricted`. */
export const DEMO_REFUSAL = {
  addPasskey: 'Adding a passkey is not available in the demo.',
  setPassword: 'Setting a password is not available in the demo.',
  changePassword: 'Changing the password is not available in the demo.',
  connectProvider: 'Connecting Google or GitHub is not available in the demo.',
  disconnectProvider: 'Disconnecting Google or GitHub is not available in the demo.',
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

/** The `code` for a Turnstile widget that failed or never loaded; the API has no part in it. */
export const CHALLENGE_NOT_LOADED = 'challenge_not_loaded';

const START_FAILURES: Record<string, DemoStartFailure> = {
  not_found: { message: 'The demo is not available right now.', canRetry: false },
  rate_limited: {
    message: 'Too many demos were started from your network. Wait a minute, then try again.',
    canRetry: true,
  },
  demo_capacity: { message: 'The demo is full right now. Try again in a few minutes.', canRetry: true },
  challenge_failed: { message: 'The security check did not pass. Try again.', canRetry: true },
  challenge_unavailable: {
    message: 'The security check is not available right now. Try again in a few minutes.',
    canRetry: true,
  },
  demo_address_daily_limit: {
    message: 'Your network has started the most demos allowed for today. Try again tomorrow, or create an account.',
    canRetry: false,
  },
  demo_daily_limit: {
    message: "Today's demos have all been used. Try again tomorrow, or create an account.",
    canRetry: false,
  },
  [CHALLENGE_NOT_LOADED]: {
    message: 'The security check could not load. Check that nothing blocks challenges.cloudflare.com, then try again.',
    canRetry: true,
  },
};

/**
 * What `/demo` tells the visitor when a demo does not start, by the `error` code of the answer, since two refusals can
 * share a status. An unknown code, or no answer at all, gets the generic reason.
 */
export function demoStartFailure({ code }: { status?: number; code?: string }): DemoStartFailure {
  const known = code !== undefined && Object.hasOwn(START_FAILURES, code) ? START_FAILURES[code] : undefined;
  return known ?? { message: 'The demo could not be started. Try again.', canRetry: true };
}
