import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('~/lib/auth-client', () => ({ authClient: {} }));
// The other three stand in as markers to show where each goes.
vi.mock('~/components/password-section', () => ({ PasswordSection: () => <h2>Password</h2> }));
vi.mock('~/components/providers-section', () => ({ ProvidersSection: () => <h2>Google and GitHub</h2> }));
vi.mock('~/components/sessions-section', () => ({ SessionsSection: () => <h2>Where you're signed in</h2> }));

import { SignInSections } from '~/components/sign-in-sections';

const ORDER = ['Password', 'Google and GitHub', 'Passkeys', "Where you're signed in"];

function renderSections(props: Partial<Parameters<typeof SignInSections>[0]> = {}) {
  const onChanged = vi.fn();
  render(
    <SignInSections
      features={{ emailVerification: false, google: true, github: true }}
      accounts={[]}
      passkeys={[]}
      sessions={[]}
      email="ada@example.com"
      demo={false}
      onChanged={onChanged}
      onSignInAgain={vi.fn()}
      {...props}
    />,
  );
  return { onChanged };
}

const headings = () => screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);

beforeEach(() => {
  vi.resetAllMocks();
});

describe('SignInSections', () => {
  it('shows Password, Google and GitHub, Passkeys, then where the user is signed in', () => {
    renderSections();
    expect(headings()).toEqual(ORDER);
  });

  it("shows the passkeys' own error and keeps the other sections", async () => {
    const { onChanged } = renderSections({ passkeys: null });

    expect(headings()).toEqual(ORDER);
    expect(screen.getByRole('alert')).toHaveTextContent('Your passkeys could not be loaded. Try again in a moment.');
    expect(screen.queryByText('No passkeys yet.')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onChanged).toHaveBeenCalled();
  });

  it("shows the sessions' own error and keeps the other sections", async () => {
    const { onChanged } = renderSections({ sessions: null });

    // The stand-in is gone: the heading is the error card's own.
    expect(headings()).toEqual(ORDER);
    expect(screen.getByRole('alert')).toHaveTextContent('Your sessions could not be loaded. Try again in a moment.');

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onChanged).toHaveBeenCalled();
  });

  it('refuses a new passkey in a demo', () => {
    renderSections({ demo: true });
    expect(screen.getByRole('button', { name: 'Add passkey' })).toBeDisabled();
  });
});
