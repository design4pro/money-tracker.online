import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { passkey, cancelCeremony } = vi.hoisted(() => ({ passkey: vi.fn(), cancelCeremony: vi.fn() }));
vi.mock('~/lib/auth-client', () => ({ authClient: { signIn: { passkey } } }));
vi.mock('@simplewebauthn/browser', () => ({ WebAuthnAbortService: { cancelCeremony } }));

import { LoginForm } from '~/components/login-form';

const signedIn = { data: { session: {} }, error: null };
const failure = (code: string) => ({ data: null, error: { code, status: 400, message: code } });
/** An autofill suggestion nobody has picked yet. */
const waiting = () => new Promise(() => {});

/** Whether the browser can offer passkeys in the email field's autofill. */
function conditionalMediation(available: boolean) {
  vi.stubGlobal('PublicKeyCredential', { isConditionalMediationAvailable: async () => available });
}

const passkeyButton = () => screen.queryByRole('button', { name: 'Sign in with passkey' });
const autofillRequests = () => passkey.mock.calls.filter(([options]) => options?.autoFill).length;

beforeEach(() => {
  vi.resetAllMocks();
  passkey.mockImplementation(waiting);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('signing in with a passkey', () => {
  it('is offered by the button and the email autofill when signing in, never when signing up', async () => {
    conditionalMediation(true);
    render(<LoginForm onSuccess={vi.fn()} />);
    expect(passkeyButton()).toBeVisible();
    expect(screen.getByLabelText('Email')).toHaveAttribute('autocomplete', 'username webauthn');
    await vi.waitFor(() => expect(autofillRequests()).toBe(1));

    await userEvent.click(screen.getByRole('button', { name: 'No account yet? Create one' }));

    expect(passkeyButton()).not.toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('autocomplete', 'email');
    expect(cancelCeremony).toHaveBeenCalled();
    expect(autofillRequests()).toBe(1);
  });

  it('asks for no autofill suggestion in a browser without it', async () => {
    conditionalMediation(false);
    render(<LoginForm onSuccess={vi.fn()} />);
    await act(async () => {});
    expect(passkey).not.toHaveBeenCalled();
    expect(passkeyButton()).toBeVisible();
  });

  it('signs in when the user picks the suggestion', async () => {
    conditionalMediation(true);
    passkey.mockResolvedValue(signedIn);
    const onSuccess = vi.fn();
    render(<LoginForm onSuccess={onSuccess} />);
    await vi.waitFor(() => expect(onSuccess).toHaveBeenCalledOnce());
  });

  it('stays quiet when the suggestion cannot be asked for', async () => {
    conditionalMediation(true);
    passkey.mockRejectedValue(new TypeError('Failed to fetch'));
    render(<LoginForm onSuccess={vi.fn()} />);
    await vi.waitFor(() => expect(autofillRequests()).toBe(1));
    await act(async () => {});
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('stays quiet when the server refuses the options before the user did anything', async () => {
    conditionalMediation(true);
    passkey.mockResolvedValue({ data: null, error: { status: 429, message: 'Too many requests' } });
    render(<LoginForm onSuccess={vi.fn()} />);
    await vi.waitFor(() => expect(autofillRequests()).toBe(1));
    await act(async () => {});
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says so when the picked suggestion is refused', async () => {
    conditionalMediation(true);
    // The client passes `fetchOptions` to the verification only, which follows the user's pick.
    passkey.mockImplementation(async (options) => {
      options.fetchOptions.onRequest();
      return failure('PASSKEY_NOT_FOUND');
    });
    render(<LoginForm onSuccess={vi.fn()} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('That passkey did not work.');
  });

  it('renews the waiting suggestion before its five-minute challenge runs out', async () => {
    vi.useFakeTimers();
    conditionalMediation(true);
    render(<LoginForm onSuccess={vi.fn()} />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(autofillRequests()).toBe(1);

    await act(() => vi.advanceTimersByTimeAsync(5 * 60_000 - 1));

    expect(autofillRequests()).toBe(2);
  });

  it('signs in from the button', async () => {
    passkey.mockResolvedValue(signedIn);
    const onSuccess = vi.fn();
    render(<LoginForm onSuccess={onSuccess} />);
    await userEvent.click(passkeyButton()!);
    expect(passkey).toHaveBeenCalledWith();
    expect(onSuccess).toHaveBeenCalledOnce();
  });

  it('offers the suggestion again after the button prompt is closed, and shows no error', async () => {
    conditionalMediation(true);
    passkey.mockImplementation(async (options) => (options?.autoFill ? waiting() : failure('AUTH_CANCELLED')));
    render(<LoginForm onSuccess={vi.fn()} />);
    await vi.waitFor(() => expect(autofillRequests()).toBe(1));

    await userEvent.click(passkeyButton()!);

    await vi.waitFor(() => expect(autofillRequests()).toBe(2));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(passkeyButton()).toBeEnabled();
  });

  it('says so when the passkey is refused', async () => {
    passkey.mockResolvedValue(failure('PASSKEY_NOT_FOUND'));
    const onSuccess = vi.fn();
    render(<LoginForm onSuccess={onSuccess} />);
    await userEvent.click(passkeyButton()!);
    expect(await screen.findByRole('alert')).toHaveTextContent('That passkey did not work.');
    expect(onSuccess).not.toHaveBeenCalled();
  });
});
