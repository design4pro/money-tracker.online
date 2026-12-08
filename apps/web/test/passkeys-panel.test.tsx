import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const passkey = vi.hoisted(() => ({ addPasskey: vi.fn(), updatePasskey: vi.fn(), deletePasskey: vi.fn() }));
vi.mock('~/lib/auth-client', () => ({ authClient: { passkey } }));

import { PasskeysPanel } from '~/components/passkeys-panel';

const laptop = { id: 'pk1', name: 'Chrome on Mac', createdAt: '2026-12-08T10:00:00.000Z' };

const failure = (code: string, status = 400) => ({ data: null, error: { code, status, message: code } });

function renderPanel(props: Partial<Parameters<typeof PasskeysPanel>[0]> = {}) {
  const onChanged = vi.fn();
  const onSignInAgain = vi.fn();
  render(<PasskeysPanel passkeys={[laptop]} onChanged={onChanged} onSignInAgain={onSignInAgain} {...props} />);
  return { onChanged, onSignInAgain };
}

const add = () => userEvent.click(screen.getByRole('button', { name: 'Add passkey' }));

beforeEach(() => {
  vi.resetAllMocks();
});

describe('PasskeysPanel', () => {
  it('lists each passkey with its name and when it was added', () => {
    renderPanel();
    const item = within(screen.getByRole('list', { name: 'Passkeys' })).getByRole('listitem');
    expect(item).toHaveTextContent('Chrome on Mac');
    expect(item).toHaveTextContent('Added');
    expect(item.querySelector('time')).toHaveAttribute('dateTime', laptop.createdAt);
  });

  it('says so when there are none', () => {
    renderPanel({ passkeys: [] });
    expect(screen.getByText('No passkeys yet.')).toBeVisible();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('adds a passkey named after the browser and device, then reloads the list', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Macintosh) Chrome/140.0 Safari/537.36');
    passkey.addPasskey.mockResolvedValue({ data: laptop, error: null });
    const { onChanged } = renderPanel();

    await add();

    expect(passkey.addPasskey).toHaveBeenCalledWith({ name: 'Chrome on Mac' });
    expect(onChanged).toHaveBeenCalled();
  });

  it('asks the user to sign in again when the sign-in is not recent', async () => {
    passkey.addPasskey.mockResolvedValue(failure('SESSION_NOT_FRESH', 403));
    const { onSignInAgain } = renderPanel();

    await add();

    const dialog = await screen.findByRole('dialog', { name: 'Sign in again to add a passkey' });
    expect(dialog).toHaveTextContent('Adding a passkey needs a sign-in from the last 24 hours.');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sign in again' }));
    expect(onSignInAgain).toHaveBeenCalled();
  });

  it.each(['ERROR_CEREMONY_ABORTED', 'ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY'])(
    'shows no error when the browser prompt is closed (%s)',
    async (code) => {
      passkey.addPasskey.mockResolvedValue(failure(code));
      const { onChanged } = renderPanel();

      await add();

      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Add passkey' })).toBeEnabled();
      expect(onChanged).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED', 'This device already has a passkey for your account.'],
    ['FAILED_TO_VERIFY_REGISTRATION', 'The passkey could not be added. Try again.'],
  ])('says what went wrong for %s', async (code, message) => {
    passkey.addPasskey.mockResolvedValue(failure(code));
    renderPanel();

    await add();

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('asks for a name instead of saving a blank one', async () => {
    renderPanel();

    await userEvent.click(screen.getByRole('button', { name: 'Rename passkey Chrome on Mac' }));
    const dialog = screen.getByRole('dialog', { name: 'Rename passkey' });
    await userEvent.clear(within(dialog).getByLabelText('Name'));
    await userEvent.type(within(dialog).getByLabelText('Name'), '   ');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save name' }));

    expect(within(dialog).getByRole('alert')).toHaveTextContent('Enter a name for the passkey.');
    expect(passkey.updatePasskey).not.toHaveBeenCalled();
  });

  it('keeps the remove dialog open and says so when removing fails', async () => {
    passkey.deletePasskey.mockResolvedValue(failure('INTERNAL', 500));
    const { onChanged } = renderPanel();

    await userEvent.click(screen.getByRole('button', { name: 'More actions for passkey Chrome on Mac' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    const dialog = screen.getByRole('dialog', { name: 'Remove passkey Chrome on Mac?' });
    expect(dialog).toHaveTextContent('Also delete it from your device or password manager');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove passkey' }));

    expect(within(dialog).getByRole('alert')).toHaveTextContent('The passkey could not be removed. Try again.');
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('shows adding disabled in a demo, with the reason the button points at', () => {
    renderPanel({ passkeys: [], refusal: 'Adding a passkey is not available in the demo.' });
    const button = screen.getByRole('button', { name: 'Add passkey' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription('Adding a passkey is not available in the demo.');
  });
});
