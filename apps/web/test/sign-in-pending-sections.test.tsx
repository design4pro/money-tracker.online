import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('~/lib/auth-client', () => ({ authClient: {} }));

import { SignInSections } from '~/components/sign-in-sections';

describe('the Sign-in sections that have no content yet', () => {
  it('render nothing, so Passkeys is the only one', () => {
    render(
      <SignInSections
        features={null}
        accounts={null}
        passkeys={[]}
        demo={false}
        onChanged={vi.fn()}
        onSignInAgain={vi.fn()}
      />,
    );

    expect(screen.getAllByRole('heading').map((heading) => heading.textContent)).toEqual(['Passkeys']);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
