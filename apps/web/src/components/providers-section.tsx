import type { SignInSectionProps } from '~/lib/sign-in-settings';

import type { AuthFeaturesDto, SignInAccountDto } from '@mt/shared';

interface Props extends SignInSectionProps {
  /** `null` when they could not be read. */
  accounts: SignInAccountDto[] | null;
  /** Which providers are configured; `null` when that could not be read. */
  features: AuthFeaturesDto | null;
}

/** The Google and GitHub section of the Sign-in page; it has no content. */
export function ProvidersSection(_props: Props) {
  return null;
}
