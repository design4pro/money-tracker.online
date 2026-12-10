import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { changePassword, post } = vi.hoisted(() => ({ changePassword: vi.fn(), post: vi.fn() }));
vi.mock('~/lib/auth-client', () => ({ authClient: { changePassword, $fetch: post } }));

import { PasswordSection } from '~/components/password-section';

const CREDENTIAL = { id: '1', providerId: 'credential', accountId: 'u1' };
const GITHUB = { id: '2', providerId: 'github', accountId: '42' };

function renderSection(props: Partial<Parameters<typeof PasswordSection>[0]> = {}) {
  const onChanged = vi.fn();
  const onSignInAgain = vi.fn();
  render(
    <PasswordSection
      accounts={[CREDENTIAL]}
      demo={false}
      onChanged={onChanged}
      onSignInAgain={onSignInAgain}
      {...props}
    />,
  );
  return { onChanged, onSignInAgain };
}

async function fill(label: string, value: string) {
  await userEvent.type(screen.getByLabelText(label), value);
}

const submit = (name: string) => userEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  vi.resetAllMocks();
  changePassword.mockResolvedValue({ error: null });
  post.mockResolvedValue({ error: null });
});

describe('PasswordSection for a user with a password', () => {
  it('changes it, signing out other sessions, then clears the form and says so', async () => {
    const { onChanged } = renderSection();
    await fill('Current password', 'correct horse battery');
    await fill('New password', 'staple battery horse');
    await fill('Confirm new password', 'staple battery horse');
    await submit('Change password');

    expect(changePassword).toHaveBeenCalledWith({
      currentPassword: 'correct horse battery',
      newPassword: 'staple battery horse',
      revokeOtherSessions: true,
    });
    expect(screen.getByRole('status')).toHaveTextContent('Your password was changed.');
    expect(screen.getByLabelText('Current password')).toHaveValue('');
    expect(screen.getByLabelText('New password')).toHaveValue('');
    expect(screen.getByLabelText('Confirm new password')).toHaveValue('');
    // The sessions on the page are out of date now.
    expect(onChanged).toHaveBeenCalled();
  });

  it('says that the current password is wrong', async () => {
    changePassword.mockResolvedValue({ error: { code: 'INVALID_PASSWORD', message: 'Invalid password' } });
    renderSection();
    await fill('Current password', 'not my password');
    await fill('New password', 'staple battery horse');
    await fill('Confirm new password', 'staple battery horse');
    await submit('Change password');

    expect(screen.getByRole('alert')).toHaveTextContent('Current password is incorrect.');
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it.each([
    ['the server refuses', () => changePassword.mockResolvedValue({ error: { status: 500 } })],
    ['the request fails', () => changePassword.mockRejectedValue(new TypeError('Failed to fetch'))],
  ])('says that nothing was saved when %s', async (_, fail) => {
    fail();
    renderSection();
    await fill('Current password', 'correct horse battery');
    await fill('New password', 'staple battery horse');
    await fill('Confirm new password', 'staple battery horse');
    await submit('Change password');

    expect(screen.getByRole('alert')).toHaveTextContent('Your password could not be saved. Try again.');
    expect(screen.getByRole('button', { name: 'Change password' })).toBeEnabled();
  });
});

describe('PasswordSection for a user without a password', () => {
  it('sets one without asking for a current one', async () => {
    const { onChanged } = renderSection({ accounts: [GITHUB] });
    expect(screen.queryByLabelText('Current password')).not.toBeInTheDocument();

    await fill('New password', 'staple battery horse');
    await fill('Confirm new password', 'staple battery horse');
    await submit('Set password');

    expect(post).toHaveBeenCalledWith('/password/set', {
      method: 'POST',
      body: { newPassword: 'staple battery horse' },
    });
    expect(screen.getByRole('status')).toHaveTextContent('Your password is set.');
    expect(onChanged).toHaveBeenCalled();
  });

  it('asks the user to sign in again when the sign-in is not recent', async () => {
    post.mockResolvedValue({ error: { code: 'SESSION_NOT_FRESH', status: 403 } });
    const { onChanged, onSignInAgain } = renderSection({ accounts: [GITHUB] });
    await fill('New password', 'staple battery horse');
    await fill('Confirm new password', 'staple battery horse');
    await submit('Set password');

    const dialog = await screen.findByRole('dialog', { name: 'Sign in again to set a password' });
    expect(dialog).toHaveTextContent('Setting a password needs a sign-in from the last 24 hours.');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(onChanged).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sign in again' }));
    expect(onSignInAgain).toHaveBeenCalled();
  });

  it('refuses two passwords that differ, without calling the server', async () => {
    renderSection({ accounts: [GITHUB] });
    await fill('New password', 'staple battery horse');
    await fill('Confirm new password', 'staple battery house');
    await submit('Set password');

    expect(screen.getByRole('alert')).toHaveTextContent('Passwords do not match.');
    expect(post).not.toHaveBeenCalled();
  });

  it('switches to changing the password when the account already has one', async () => {
    post.mockResolvedValue({ error: { code: 'PASSWORD_ALREADY_SET' } });
    renderSection({ accounts: [GITHUB] });
    await fill('New password', 'staple battery horse');
    await fill('Confirm new password', 'staple battery horse');
    await submit('Set password');

    expect(screen.getByLabelText('Current password')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change password' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('This account already has a password.');
  });
});

describe('PasswordSection', () => {
  it.each([
    ['Change password', [CREDENTIAL], 'Changing the password is not available in the demo.'],
    ['Set password', [], 'Setting a password is not available in the demo.'],
  ])('disables %s in a demo and says why', (name, accounts, reason) => {
    renderSection({ demo: true, accounts });

    const button = screen.getByRole('button', { name });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(reason);
    expect(screen.getByLabelText('New password')).toBeDisabled();
  });

  it('offers to reload when the sign-in methods could not be read', async () => {
    const { onChanged } = renderSection({ accounts: null });

    expect(screen.getByRole('alert')).toHaveTextContent('Your password settings could not be loaded.');
    await submit('Try again');
    expect(onChanged).toHaveBeenCalled();
  });
});
