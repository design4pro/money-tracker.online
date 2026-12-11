import type { AuthFeaturesDto, PasskeyDto, SignInAccountDto, SignInSessionDto } from '@mt/shared';

/** What the Sign-in page shows; each value is `null` when it could not be read. */
export interface SignInSettings {
  features: AuthFeaturesDto | null;
  accounts: SignInAccountDto[] | null;
  passkeys: PasskeyDto[] | null;
  sessions: SignInSessionDto[] | null;
}

/** What every section of the Sign-in page gets besides its data. */
export interface SignInSectionProps {
  demo: boolean;
  /** Reloads the page's data. */
  onChanged: () => void | Promise<void>;
  /** Signs the user out and brings them back here after they sign in. */
  onSignInAgain: () => void | Promise<void>;
}

type Readers = { [Key in keyof SignInSettings]: () => Promise<SignInSettings[Key]> };

/** A reader that throws, say on a dropped connection, takes down its own section only. */
const orNull = <T>(read: () => Promise<T>) => read().catch(() => null);

/** Reads everything the Sign-in page shows, all at once. */
export async function loadSignInSettings(read: Readers): Promise<SignInSettings> {
  const [features, accounts, passkeys, sessions] = await Promise.all([
    orNull(read.features),
    orNull(read.accounts),
    orNull(read.passkeys),
    orNull(read.sessions),
  ]);
  return { features, accounts, passkeys, sessions };
}
