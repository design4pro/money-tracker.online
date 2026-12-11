import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('~/lib/auth-client', () => ({ authClient: {} }));

import { SignInSections } from '~/components/sign-in-sections';

describe('the Sign-in sections', () => {
  it('show Password, Passkeys and where the user is signed in when no provider is configured', () => {
    render(
      <SignInSections
        features={{ emailVerification: false, google: false, github: false }}
        accounts={[]}
        passkeys={[]}
        sessions={[]}
        email="ada@example.com"
        demo={false}
        onChanged={vi.fn()}
        onSignInAgain={vi.fn()}
      />,
    );

    expect(screen.getAllByRole('heading').map((heading) => heading.textContent)).toEqual([
      'Password',
      'Passkeys',
      "Where you're signed in",
    ]);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
