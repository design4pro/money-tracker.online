import { findProvider, noAnswerMessage, type ProviderId } from '~/lib/providers';

/** The provider the user left for: the redirect back from it carries only an error code. */
const CLICKED_KEY = 'mt.connecting-provider';

/** What the user reads for each `error` code; any other code reads as `connectFailedMessage`. */
const MESSAGES: Record<string, (name: string, email: string) => string | null> = {
  email_does_not_match: (name, email) =>
    `This ${name} account uses a different email address. Connect the ${name} account that uses ${email}.`,
  account_already_linked_to_different_user: (name) => `This ${name} account is already connected to another user.`,
  unable_to_link_account: (name) => `${name} hasn't confirmed this email address, so it can't be connected.`,
  provider_timeout: noAnswerMessage,
  // The user cancelled at the provider.
  access_denied: () => null,
};

export const connectFailedMessage = (name: string) => `Couldn't connect ${name}. Try again.`;

export function rememberConnecting(provider: ProviderId) {
  try {
    sessionStorage.setItem(CLICKED_KEY, provider);
  } catch {
    // Without storage the message names both providers.
  }
}

function recallConnecting() {
  try {
    return sessionStorage.getItem(CLICKED_KEY);
  } catch {
    return null;
  }
}

/**
 * Reads the failure a provider redirect left in the address, and removes it, so a reload does not repeat it. The
 * values in the address only select a fixed message: none of them is shown. `null` when there is nothing to say.
 */
export function takeConnectError(email: string): string | null {
  const url = new URL(window.location.href);
  const code = url.searchParams.get('error');
  if (code === null) return null;
  const provider = findProvider(url.searchParams.get('provider')) ?? findProvider(recallConnecting());
  const name = provider?.name ?? 'Google or GitHub';

  for (const key of ['error', 'error_description', 'provider']) url.searchParams.delete(key);
  window.history.replaceState(window.history.state, '', url);

  const message = Object.hasOwn(MESSAGES, code) ? MESSAGES[code]! : connectFailedMessage;
  return message(name, email);
}
