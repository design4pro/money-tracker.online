import type { SignInSectionProps } from '~/lib/sign-in-settings';

import type { SignInAccountDto } from '@mt/shared';

interface Props extends SignInSectionProps {
  /** `null` when they could not be read. */
  accounts: SignInAccountDto[] | null;
}

/** The Password section of the Sign-in page; it has no content. */
export function PasswordSection(_props: Props) {
  return null;
}
