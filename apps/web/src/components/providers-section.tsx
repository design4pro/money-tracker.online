import type { PasswordSectionProps } from '~/components/password-section';

import type { AuthFeaturesDto } from '@mt/shared';

export interface ProvidersSectionProps extends PasswordSectionProps {
  /** Which providers are configured; `null` when that could not be read. */
  features: AuthFeaturesDto | null;
}

/** The Google and GitHub section of the Sign-in page; it has no content. */
export function ProvidersSection(_props: ProvidersSectionProps) {
  return null;
}
