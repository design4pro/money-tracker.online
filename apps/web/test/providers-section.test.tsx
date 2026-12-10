import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { linkSocial } = vi.hoisted(() => ({ linkSocial: vi.fn() }));
vi.mock('~/lib/auth-client', () => ({ authClient: { linkSocial } }));

import { ProvidersSection } from '~/components/providers-section';

const BOTH = { emailVerification: false, google: true, github: true };
const NONE = { emailVerification: false, google: false, github: false };
const GITHUB = { id: '2', providerId: 'github', accountId: '42' };

function renderSection(props: Partial<Parameters<typeof ProvidersSection>[0]> = {}) {
  const onChanged = vi.fn();
  const view = render(
    <ProvidersSection
      features={BOTH}
      accounts={[]}
      email="ada@example.com"
      demo={false}
      onChanged={onChanged}
      onSignInAgain={vi.fn()}
      {...props}
    />,
  );
  return { ...view, onChanged };
}

const row = (name: string) => within(screen.getByRole('listitem', { name }));

beforeEach(() => {
  vi.resetAllMocks();
  linkSocial.mockResolvedValue({ error: null });
  sessionStorage.clear();
  window.history.replaceState(null, '', '/settings/sign-in');
});

describe('the Google and GitHub section', () => {
  it('says which provider is connected, and offers to connect the other', () => {
    renderSection({ accounts: [GITHUB] });

    expect(screen.getByRole('heading', { level: 2, name: 'Google and GitHub' })).toBeInTheDocument();
    expect(row('GitHub').getByText('Connected as ada@example.com')).toBeInTheDocument();
    expect(row('GitHub').queryByRole('button')).not.toBeInTheDocument();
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
