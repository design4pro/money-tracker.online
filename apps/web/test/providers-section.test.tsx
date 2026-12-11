import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { linkSocial, unlinkAccount } = vi.hoisted(() => ({ linkSocial: vi.fn(), unlinkAccount: vi.fn() }));
vi.mock('~/lib/auth-client', () => ({ authClient: { linkSocial, unlinkAccount } }));

import { ProvidersSection } from '~/components/providers-section';

const BOTH = { emailVerification: false, google: true, github: true };
const NONE = { emailVerification: false, google: false, github: false };
const PASSWORD = { id: '1', providerId: 'credential', accountId: 'ada' };
const GITHUB = { id: '2', providerId: 'github', accountId: '42' };
const GOOGLE = { id: '3', providerId: 'google', accountId: '99' };

function renderSection(props: Partial<Parameters<typeof ProvidersSection>[0]> = {}) {
  const onChanged = vi.fn();
  const onSignInAgain = vi.fn();
  const view = render(
    <ProvidersSection
      features={BOTH}
      accounts={[]}
      email="ada@example.com"
      demo={false}
      onChanged={onChanged}
      onSignInAgain={onSignInAgain}
      {...props}
    />,
  );
  return { ...view, onChanged, onSignInAgain };
}

const row = (name: string) => within(screen.getByRole('listitem', { name }));

beforeEach(() => {
  vi.resetAllMocks();
  linkSocial.mockResolvedValue({ error: null });
  unlinkAccount.mockResolvedValue({ error: null });
  sessionStorage.clear();
  window.history.replaceState(null, '', '/settings/sign-in');
});

describe('the Google and GitHub section', () => {
  it('says which provider is connected, and offers to connect the other', () => {
    renderSection({ accounts: [GITHUB] });

    expect(screen.getByRole('heading', { level: 2, name: 'Google and GitHub' })).toBeInTheDocument();
    expect(row('GitHub').getByText('Connected as ada@example.com')).toBeInTheDocument();
    expect(row('GitHub').queryByRole('button', { name: 'Connect GitHub' })).not.toBeInTheDocument();
    expect(row('Google').queryByRole('button', { name: 'Disconnect Google' })).not.toBeInTheDocument();
    expect(row('Google').getByText('Not connected')).toBeInTheDocument();
    expect(row('Google').getByRole('button', { name: 'Connect Google' })).toBeEnabled();
  });

  it.each([
    ['Google', { ...NONE, google: true }, 'GitHub'],
    ['GitHub', { ...NONE, github: true }, 'Google'],
  ])('shows only %s when only it is configured', (shown, features, hidden) => {
    renderSection({ features });

    expect(screen.getByRole('listitem', { name: shown })).toBeInTheDocument();
    expect(screen.queryByRole('listitem', { name: hidden })).not.toBeInTheDocument();
  });

  it('is absent when no provider is configured, even if the accounts could not be read', () => {
    const { container } = renderSection({ features: NONE, accounts: null });

    expect(container).toBeEmptyDOMElement();
  });

  it.each([
    ['the configured providers', { features: null }],
    ['the accounts', { accounts: null }],
  ])('shows its own error when %s cannot be read', async (_, props) => {
    const { onChanged } = renderSection(props);

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Your Google and GitHub connections could not be loaded. Try again in a moment.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onChanged).toHaveBeenCalled();
  });
});

const connect = (name: string) => userEvent.click(screen.getByRole('button', { name: `Connect ${name}` }));

describe('Connect', () => {
  it.each([
    ['Google', 'google'],
    ['GitHub', 'github'],
  ])('links %s and comes back to this page, whether it works or not', async (name, provider) => {
    renderSection();
    await connect(name);

    expect(linkSocial).toHaveBeenCalledWith({
      provider,
      callbackURL: '/settings/sign-in',
      errorCallbackURL: '/settings/sign-in',
    });
  });

  it.each([
    ['the server refuses', () => linkSocial.mockResolvedValue({ error: { status: 500 } })],
    ['the request fails', () => linkSocial.mockRejectedValue(new TypeError('Failed to fetch'))],
  ])('says so, and can be tried again, when %s', async (_, fail) => {
    fail();
    renderSection();
    await connect('GitHub');

    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't connect GitHub. Try again.");
    expect(screen.getByRole('button', { name: 'Connect GitHub' })).toBeEnabled();
  });

  it('is disabled in a demo, with the reason', () => {
    renderSection({ demo: true });

    for (const name of ['Connect Google', 'Connect GitHub']) {
      const button = screen.getByRole('button', { name });
      expect(button).toBeDisabled();
      expect(button).toHaveAccessibleDescription('Connecting Google or GitHub is not available in the demo.');
    }
  });
});

const disconnect = (name: string) => userEvent.click(screen.getByRole('button', { name: `Disconnect ${name}` }));

const confirm = () => userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Disconnect' }));

const LAST_METHOD = 'Set a password or connect another provider before disconnecting GitHub.';

/** The section as the page holds it: reloading takes a moment, then shows `reloaded`. */
function renderReloading(reloaded: (typeof PASSWORD)[]) {
  function Page() {
    const [accounts, setAccounts] = useState([PASSWORD, GITHUB]);
    return (
      <ProvidersSection
        features={BOTH}
        accounts={accounts}
        email="ada@example.com"
        demo={false}
        onChanged={async () => {
          await new Promise((resolve) => setTimeout(resolve, 20));
          setAccounts(reloaded);
        }}
        onSignInAgain={vi.fn()}
      />
    );
  }
  render(<Page />);
}

describe('Disconnect', () => {
  it.each([
    ['there is no other sign-in method', { accounts: [GITHUB] }],
    [
      'the other link is to a provider that is not configured',
      {
        accounts: [GITHUB, GOOGLE],
        features: { ...NONE, github: true },
      },
    ],
  ])('is disabled, with the reason, when %s', (_, props) => {
    renderSection(props);

    const button = screen.getByRole('button', { name: 'Disconnect GitHub' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(LAST_METHOD);
    expect(screen.getByText(LAST_METHOD)).toBeVisible();
  });

  it.each([
    ['a password', [GITHUB, PASSWORD]],
    ['the other provider', [GITHUB, GOOGLE]],
  ])('is offered when the user also has %s', (_, accounts) => {
    renderSection({ accounts });

    expect(screen.getByRole('button', { name: 'Disconnect GitHub' })).toBeEnabled();
    expect(screen.queryByText(LAST_METHOD)).not.toBeInTheDocument();
  });

  it('asks first, and does nothing on Cancel', async () => {
    renderSection({ accounts: [PASSWORD, GITHUB] });
    await disconnect('GitHub');

    const dialog = screen.getByRole('dialog', { name: 'Disconnect GitHub?' });
    expect(dialog).toHaveAccessibleDescription(
      "You won't be able to sign in with this GitHub account any more. You can connect it again at any time.",
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(unlinkAccount).not.toHaveBeenCalled();
  });

  it('removes the link of that provider and reloads the section', async () => {
    const { onChanged } = renderSection({ accounts: [PASSWORD, GITHUB] });
    await disconnect('GitHub');
    await confirm();

    expect(unlinkAccount).toHaveBeenCalledWith({ accountId: GITHUB.id });
    expect(onChanged).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('GitHub was disconnected.');
  });

  it("leaves focus on the row's Connect button", async () => {
    renderReloading([PASSWORD]);
    await disconnect('GitHub');
    await confirm();

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Connect GitHub' })).toHaveFocus());
  });

  it('moves focus to the heading when Cancel leaves the opener disabled', async () => {
    unlinkAccount.mockResolvedValue({ error: { status: 400, code: 'LAST_SIGN_IN_METHOD' } });
    renderReloading([GITHUB]);
    await disconnect('GitHub');
    await confirm();
    const dialog = within(screen.getByRole('dialog'));
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Disconnect' })).toBeEnabled());
    await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.getByRole('heading', { name: 'Google and GitHub' })).toHaveFocus());
  });

  it('asks for a new sign-in when the last one is not recent', async () => {
    unlinkAccount.mockResolvedValue({ error: { status: 403, code: 'SESSION_NOT_FRESH' } });
    const { onSignInAgain } = renderSection({ accounts: [PASSWORD, GITHUB] });
    await disconnect('GitHub');
    await confirm();

    const dialog = screen.getByRole('dialog', { name: 'Sign in again to disconnect GitHub' });
    expect(dialog).toHaveAccessibleDescription(
      'Disconnecting GitHub needs a sign-in from the last 24 hours. Sign in again and you will come back to this page.',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sign in again' }));
    expect(onSignInAgain).toHaveBeenCalled();
  });

  it('explains a refusal of the last method, and reloads what the page had out of date', async () => {
    unlinkAccount.mockResolvedValue({ error: { status: 400, code: 'LAST_SIGN_IN_METHOD' } });
    const { onChanged } = renderSection({ accounts: [PASSWORD, GITHUB] });
    await disconnect('GitHub');
    await confirm();

    expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent(LAST_METHOD);
    expect(onChanged).toHaveBeenCalled();
  });

  it('only reloads when the link is already gone', async () => {
    unlinkAccount.mockResolvedValue({ error: { status: 400, code: 'ACCOUNT_NOT_FOUND' } });
    const { onChanged } = renderSection({ accounts: [PASSWORD, GITHUB] });
    await disconnect('GitHub');
    await confirm();

    expect(onChanged).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it.each([
    ['the server fails', () => unlinkAccount.mockResolvedValue({ error: { status: 500 } })],
    ['the request fails', () => unlinkAccount.mockRejectedValue(new TypeError('Failed to fetch'))],
  ])('says so in the dialog, and can be tried again, when %s', async (_, fail) => {
    fail();
    renderSection({ accounts: [PASSWORD, GITHUB] });
    await disconnect('GitHub');
    await confirm();

    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('alert')).toHaveTextContent("Couldn't disconnect GitHub. Try again.");
    expect(dialog.getByRole('button', { name: 'Disconnect' })).toBeEnabled();
  });

  it('is disabled in a demo, with the reason', () => {
    renderSection({ demo: true, accounts: [PASSWORD, GITHUB] });

    const button = screen.getByRole('button', { name: 'Disconnect GitHub' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription('Disconnecting Google or GitHub is not available in the demo.');
  });
});

describe('coming back from a provider with an error', () => {
  /** Clicks Connect, leaves for the provider, and lands on the page again with the given query. */
  async function comeBack(name: string, query: string) {
    const before = renderSection();
    await connect(name);
    before.unmount();
    window.history.replaceState(null, '', `/settings/sign-in?${query}`);
    return renderSection();
  }

  it.each([
    [
      'email_does_not_match',
      'This GitHub account uses a different email address. Connect the GitHub account that uses ada@example.com.',
    ],
    ['account_already_linked_to_different_user', 'This GitHub account is already connected to another user.'],
    ['unable_to_link_account', "GitHub hasn't confirmed this email address, so it can't be connected."],
    ['provider_timeout', "GitHub didn't answer. Try again."],
    ['invalid_code', "Couldn't connect GitHub. Try again."],
    ['unable_to_get_user_info', "Couldn't connect GitHub. Try again."],
  ])('explains %s, then takes it out of the address', async (code, message) => {
    await comeBack('GitHub', `error=${code}&error_description=from+the+server`);

    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(window.location.pathname).toBe('/settings/sign-in');
    expect(window.location.search).toBe('');
  });

  it.each(['<img src=x onerror=alert(1)>', 'toString', '__proto__'])(
    'never shows the code or the description from the address: %s',
    async (code) => {
      await comeBack('Google', new URLSearchParams({ error: code, error_description: 'Call this number' }).toString());

      expect(screen.getByRole('alert').textContent).toBe("Couldn't connect Google. Try again.");
    },
  );

  it('shows nothing when the user cancelled at the provider', async () => {
    await comeBack('GitHub', 'error=access_denied');

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(window.location.search).toBe('');
  });

  it('takes the provider the server names over the one that was clicked', async () => {
    await comeBack('GitHub', 'error=provider_timeout&provider=google');

    expect(screen.getByRole('alert')).toHaveTextContent("Google didn't answer. Try again.");
    expect(window.location.search).toBe('');
  });

  it('names both providers when it cannot tell which one it was', () => {
    window.history.replaceState(null, '', '/settings/sign-in?error=invalid_code&provider=evil');
    renderSection();

    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't connect Google or GitHub. Try again.");
  });

  it('keeps the rest of the query', async () => {
    await comeBack('GitHub', 'tab=1&error=invalid_code');

    expect(window.location.search).toBe('?tab=1');
  });

  it('leaves the address alone without an error', () => {
    window.history.replaceState(null, '', '/settings/sign-in?provider=github');
    renderSection();

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(window.location.search).toBe('?provider=github');
  });
});
