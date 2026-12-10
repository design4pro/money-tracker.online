import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { revokeOtherSessions } = vi.hoisted(() => ({ revokeOtherSessions: vi.fn() }));
vi.mock('~/lib/auth-client', () => ({ authClient: { revokeOtherSessions } }));

import { SessionsSection } from '~/components/sessions-section';

function renderSection() {
  const onChanged = vi.fn();
  render(<SessionsSection onChanged={onChanged} />);
  return { onChanged };
}

const open = () => userEvent.click(screen.getByRole('button', { name: 'Sign out of all other sessions' }));
const confirm = () => userEvent.click(screen.getByRole('button', { name: 'Sign out other sessions' }));

beforeEach(() => {
  vi.resetAllMocks();
  revokeOtherSessions.mockResolvedValue({ error: null });
});

describe('SessionsSection', () => {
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
