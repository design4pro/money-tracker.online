import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { revokeOtherSessions } = vi.hoisted(() => ({ revokeOtherSessions: vi.fn() }));
vi.mock('~/lib/auth-client', () => ({ authClient: { revokeOtherSessions } }));

import { SessionsSection } from '~/components/sessions-section';

import type { SignInSessionDto } from '@mt/shared';

const CHROME_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const FIREFOX_WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:143.0) Gecko/20100101 Firefox/143.0';

const session = (over: Partial<SignInSessionDto> & { id: string }): SignInSessionDto => ({
  userAgent: CHROME_MAC,
  createdAt: '2026-12-01T09:00:00.000Z',
  updatedAt: '2026-12-01T09:00:00.000Z',
  expiresAt: '2026-12-20T09:00:00.000Z',
  current: false,
  ...over,
});

function renderSection(sessions: SignInSessionDto[] = [session({ id: 'here', current: true })]) {
  const onChanged = vi.fn();
  render(<SessionsSection sessions={sessions} onChanged={onChanged} />);
  return { onChanged };
}

const open = () => userEvent.click(screen.getByRole('button', { name: 'Sign out of all other sessions' }));
const confirm = () => userEvent.click(screen.getByRole('button', { name: 'Sign out other sessions' }));

beforeEach(() => {
  vi.resetAllMocks();
  revokeOtherSessions.mockResolvedValue({ error: null });
});

const rows = () => within(screen.getByRole('list', { name: 'Sessions' })).getAllByRole('listitem');

describe('SessionsSection', () => {
  it('lists this device first, then the others by last activity', () => {
    renderSection([
      session({ id: 'older', userAgent: FIREFOX_WINDOWS, updatedAt: '2026-12-02T09:00:00.000Z' }),
      session({ id: 'here', current: true, updatedAt: '2026-12-01T09:00:00.000Z' }),
      session({ id: 'newer', userAgent: null, updatedAt: '2026-12-05T09:00:00.000Z' }),
    ]);

    const [first, second, third] = rows();
    expect(first).toHaveTextContent('Chrome on Mac');
    expect(first).toHaveTextContent('This device');
    expect(second).toHaveTextContent('Unknown device');
    expect(second).not.toHaveTextContent('This device');
    expect(third).toHaveTextContent('Firefox on Windows');
    expect(third).not.toHaveTextContent('This device');
  });

  it('shows the day each session signed in and was last active, and no control on a row', () => {
    renderSection([
      session({
        id: 'here',
        current: true,
        createdAt: '2026-11-28T09:30:00.000Z',
        updatedAt: '2026-12-03T17:45:00.000Z',
      }),
    ]);

    // What the reader sees, without the invisible copies that hold each date's width before hydration.
    rows()[0]!
      .querySelectorAll('[aria-hidden="true"]')
      .forEach((sizer) => sizer.remove());
    expect(rows()[0]).toHaveTextContent('Signed in 28 Nov 2026 · Last active 3 Dec 2026');
    expect(within(rows()[0]!).queryByRole('button')).not.toBeInTheDocument();
  });

  it('asks before signing anything out', async () => {
    renderSection();
    expect(screen.getByRole('heading', { level: 2, name: "Where you're signed in" })).toBeInTheDocument();

    await open();
    expect(screen.getByRole('dialog', { name: 'Sign out of all other sessions?' })).toHaveAccessibleDescription(
      'Every other browser and device will have to sign in again. This one stays signed in.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(revokeOtherSessions).not.toHaveBeenCalled();
  });

  it('signs out the other sessions once confirmed, says so and reloads', async () => {
    const { onChanged } = renderSection();
    await open();
    await confirm();

    expect(revokeOtherSessions).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('All other sessions were signed out.');
    expect(onChanged).toHaveBeenCalled();
  });

  it('still reports success when only the reload afterwards fails', async () => {
    const { onChanged } = renderSection();
    onChanged.mockRejectedValue(new TypeError('Failed to fetch'));
    await open();
    await confirm();

    expect(onChanged).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('All other sessions were signed out.');

    await open();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    ['the server refuses', () => revokeOtherSessions.mockResolvedValue({ error: { status: 500 } })],
    ['the request fails', () => revokeOtherSessions.mockRejectedValue(new TypeError('Failed to fetch'))],
  ])('keeps the dialog open and says so when %s', async (_, fail) => {
    fail();
    const { onChanged } = renderSection();
    await open();
    await confirm();

    expect(screen.getByRole('alert')).toHaveTextContent('The other sessions could not be signed out. Try again.');
    expect(screen.getByRole('button', { name: 'Sign out other sessions' })).toBeEnabled();
    expect(onChanged).not.toHaveBeenCalled();

    // Closing the dialog drops the failure with it.
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await open();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
