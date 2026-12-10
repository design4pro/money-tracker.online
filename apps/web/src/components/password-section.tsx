import type { SignInAccountDto } from '@mt/shared';

export interface PasswordSectionProps {
  /** `null` when they could not be read. */
  accounts: SignInAccountDto[] | null;
  demo: boolean;
  /** Reloads the page's data. */
  onChanged: () => void | Promise<void>;
  /** Signs the user out and brings them back here after they sign in. */
  onSignInAgain: () => void | Promise<void>;
}

/** The Password section of the Sign-in page; it has no content. */
export function PasswordSection(_props: PasswordSectionProps) {
  return null;
}
