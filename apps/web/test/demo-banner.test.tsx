import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { signOut, navigate } = vi.hoisted(() => ({ signOut: vi.fn(), navigate: vi.fn() }));
vi.mock('~/lib/auth-client', () => ({ authClient: { signOut } }));
vi.mock('@tanstack/react-router', () => ({ useRouter: () => ({ navigate }) }));

import { DemoBanner } from '~/components/demo-banner';

const START = Date.parse('2026-12-06T10:00:00.000Z');
const HOUR = 60 * 60_000;
const expiresAt = new Date(START + 4 * HOUR).toISOString();

/** Moves the clock as a sleeping laptop does: the time jumps, then the pending timer fires once, `offsetMs` after the start. */
const TICK = 60_001;
const jumpTo = (offsetMs: number) =>
  act(async () => {
    vi.setSystemTime(START + offsetMs - TICK);
    vi.advanceTimersByTime(TICK);
  });

describe('DemoBanner', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: START });
    signOut.mockReset().mockResolvedValue({ data: { success: true }, error: null });
    navigate.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => vi.useRealTimers());

  it('says the account is a demo with sample data and how long is left', () => {
    render(<DemoBanner expiresAt={expiresAt} />);
    const banner = screen.getByRole('region', { name: "You're exploring a demo with sample data." });
    expect(banner).toHaveTextContent('It resets in 4 h 0 min.');
  });

  it('is not a live region, so the minute countdown is not announced', () => {
    render(<DemoBanner expiresAt={expiresAt} />);
    const banner = screen.getByRole('region', { name: /demo with sample data/ });
    expect(banner.closest('[aria-live]')).toBeNull();
    expect(banner.querySelector('[role="status"], [role="alert"], [aria-live]')).toBeNull();
  });

  it('announces the end only at 10 minutes and 1 minute, in a separate status', async () => {
    render(<DemoBanner expiresAt={expiresAt} />);
    const status = screen.getByRole('status');
    expect(status).toBeEmptyDOMElement();
    await jumpTo(4 * HOUR - 30 * 60_000);
    expect(status).toBeEmptyDOMElement();
    await jumpTo(4 * HOUR - 10 * 60_000);
    expect(status).toHaveTextContent('The demo ends in 10 minutes.');
    await jumpTo(4 * HOUR - 5 * 60_000);
    expect(status).toHaveTextContent('The demo ends in 10 minutes.');
    await jumpTo(4 * HOUR - 60_000);
    expect(status).toHaveTextContent('The demo ends in 1 minute.');
  });

  it('counts down on the client', async () => {
    render(<DemoBanner expiresAt={expiresAt} />);
    await jumpTo(HOUR + 30 * 60_000);
    expect(screen.getByRole('region', { name: /demo with sample data/ })).toHaveTextContent('It resets in 2 h 30 min.');
  });

  it('signs out and lands on the sign-in notice at the expiry', async () => {
    render(<DemoBanner expiresAt={expiresAt} />);
    await jumpTo(4 * HOUR);
    expect(signOut).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith({ to: '/login', search: { demo: 'ended' } });
  });

  it('still lands on the notice when the sign out fails', async () => {
    signOut.mockRejectedValue(new Error('offline'));
    render(<DemoBanner expiresAt={new Date(START - 1000).toISOString()} />);
    await act(async () => void vi.advanceTimersByTime(1));
    expect(navigate).toHaveBeenCalledWith({ to: '/login', search: { demo: 'ended' } });
  });

  it('"Sign up" removes the demo by signing out, then opens the sign-up form', async () => {
    render(<DemoBanner expiresAt={expiresAt} />);
    expect(screen.getByText(/new account starts empty/i)).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sign up' })));
    expect(signOut).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith({ to: '/login', search: { mode: 'sign-up' } });
  });
});
