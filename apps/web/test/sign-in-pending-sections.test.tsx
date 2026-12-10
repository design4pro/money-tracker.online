import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('~/lib/auth-client', () => ({ authClient: {} }));

import { SignInSections } from '~/components/sign-in-sections';

describe('the Sign-in sections', () => {
  it('show Password and Passkeys, and nothing for the two that have no content yet', () => {
    render(
      <SignInSections
        features={null}
        accounts={[]}
        passkeys={[]}
        demo={false}
        onChanged={vi.fn()}
        onSignInAgain={vi.fn()}
      />,
    );

    expect(screen.getAllByRole('heading').map((heading) => heading.textContent)).toEqual(['Password', 'Passkeys']);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
