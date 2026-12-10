/** The social providers a user can sign in with, in the order they are listed. */
export const PROVIDERS = [
  { id: 'google', name: 'Google' },
  { id: 'github', name: 'GitHub' },
] as const;

export type ProviderId = (typeof PROVIDERS)[number]['id'];

/** The provider with this id; `undefined` for anything else, such as a made-up value from an address. */
export const findProvider = (id: string | null | undefined) => PROVIDERS.find((provider) => provider.id === id);

/** What the user reads when a sign-in or a connect gave up waiting for the provider (`error=provider_timeout`). */
export const noAnswerMessage = (name: string) => `${name} didn't answer. Try again.`;
