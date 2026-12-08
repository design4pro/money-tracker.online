import { describe, expect, it } from 'vitest';
import { demoStartFailure, formatRemaining, isDemoUser, nextTickDelay } from '~/lib/demo';

const MIN = 60_000;
const HOUR = 60 * MIN;

describe('formatRemaining', () => {
  it('says hours and minutes, rounding a started minute up', () => {
    expect(formatRemaining(4 * HOUR)).toBe('4 h 0 min');
    expect(formatRemaining(3 * HOUR + 59 * MIN + 1)).toBe('4 h 0 min');
    expect(formatRemaining(2 * HOUR + 5 * MIN)).toBe('2 h 5 min');
  });

  it('leaves the hours out below one hour and never says 0 min while time is left', () => {
    expect(formatRemaining(59 * MIN)).toBe('59 min');
    expect(formatRemaining(1)).toBe('1 min');
  });

  it('says 0 min at and after the expiry', () => {
    expect(formatRemaining(0)).toBe('0 min');
    expect(formatRemaining(-5 * MIN)).toBe('0 min');
  });
});

describe('nextTickDelay', () => {
  it('fires just after the text changes, and never later than the expiry', () => {
    expect(nextTickDelay(2 * MIN)).toBe(MIN + 1);
    expect(nextTickDelay(90_000)).toBe(30_001);
    expect(nextTickDelay(30_000)).toBe(30_000);
    expect(nextTickDelay(1)).toBe(1);
  });
});

describe('isDemoUser', () => {
  it('is true only for a user with an expiry', () => {
    expect(isDemoUser({ demoExpiresAt: '2026-12-06T14:00:00.000Z' })).toBe(true);
    expect(isDemoUser({ demoExpiresAt: null })).toBe(false);
    expect(isDemoUser({})).toBe(false);
  });
});

describe('demoStartFailure', () => {
  it.each([
    [404, 'not_found', 'The demo is not available right now.', false],
    [429, 'rate_limited', 'Too many demos were started from your network. Wait a minute, then try again.', true],
    [503, 'demo_capacity', 'The demo is full right now. Try again in a few minutes.', true],
    [403, 'challenge_failed', 'The security check did not pass. Try again.', true],
    [503, 'challenge_unavailable', 'The security check is not available right now. Try again in a few minutes.', true],
    [
      429,
      'demo_address_daily_limit',
      'Your network has started the most demos allowed for today. Try again tomorrow, or create an account.',
      false,
    ],
    [503, 'demo_daily_limit', "Today's demos have all been used. Try again tomorrow, or create an account.", false],
    [
      undefined,
      'challenge_not_loaded',
      'The security check could not load. Check that nothing blocks challenges.cloudflare.com, then try again.',
      true,
    ],
  ])('explains %s %s and offers a retry only when it can help', (status, code, message, canRetry) => {
    expect(demoStartFailure({ status, code })).toEqual({ message, canRetry });
  });

  it.each([
    ['an unknown code', { status: 503, code: 'something_else' }],
    ['a status without a code', { status: 429 }],
    ['no answer at all', {}],
  ])('gives %s the generic reason', (_case, error) => {
    expect(demoStartFailure(error)).toEqual({ message: 'The demo could not be started. Try again.', canRetry: true });
  });
});
