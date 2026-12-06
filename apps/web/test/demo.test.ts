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
    [404, 'not available'],
    [429, 'Too many'],
    [503, 'full'],
  ])('explains %i and lets the visitor retry only when it can help', (status, text) => {
    const failure = demoStartFailure(status);
    expect(failure.message).toContain(text);
    expect(failure.canRetry).toBe(status !== 404);
  });

  it('gives any other failure, or none at all, the generic reason', () => {
    expect(demoStartFailure(500).message).toContain('could not be started');
    expect(demoStartFailure(undefined).message).toContain('could not be started');
  });
});
