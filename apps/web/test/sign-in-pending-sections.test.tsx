import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('~/lib/auth-client', () => ({ authClient: {} }));

import { SignInSections } from '~/components/sign-in-sections';

describe('the Sign-in sections', () => {
  it('show Password and Passkeys when no provider is configured, and nothing for the section without content', () => {
    render(
      <SignInSections
        features={{ emailVerification: false, google: false, github: false }}
        accounts={[]}
        passkeys={[]}
        email="ada@example.com"
        demo={false}
        onChanged={vi.fn()}
        onSignInAgain={vi.fn()}
      />,
    );

    expect(screen.getAllByRole('heading').map((heading) => heading.textContent)).toEqual(['Password', 'Passkeys']);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
