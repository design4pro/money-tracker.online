import { passkey } from '@better-auth/passkey';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { drizzle } from 'drizzle-orm/d1';

import { schema, seedDefaultCategories } from '@mt/db';

import { demo, demoGuard, type DemoHooks } from './demo';
import type { EmailSender } from './email';
import {
  renderPasskeyAdded,
  renderPasswordChanged,
  renderPasswordSet,
  renderProviderConnected,
  renderResetPassword,
  renderVerifyEmail,
  type RenderedEmail,
} from './emails/render';
import { resetMailLink, verificationMailLink } from './mail-links';
import { passkeyAccountName } from './passkey-account-name';
import { passkeyName } from './passkey-name';
import { passkeyNotice } from './passkey-notice';
import { signInMethods, type SignInEvent, type SocialProvider } from './sign-in-methods';
import { truncateUserName, userName } from './user-name';

export interface OAuthCredentials {
  clientId: string;
  clientSecret: string;
}

export interface AuthConfig {
  db: D1Database;
  /** Signs and encrypts cookies and tokens: at least 32 random characters, a Worker secret. */
  secret: string;
  /**
   * The web app's public origin, for example `https://app.money-tracker.online`: the app serves the API on it. Passkeys
   * belong to its host (ADR-0010).
   */
  baseURL: string;
  /** Origins of the web app that may call the API with credentials. */
  trustedOrigins?: string[];
  /**
   * Delivers verification and password reset emails. Without it those features are off and signing up needs no
   * verification, so a deployment without an email provider still works.
   */
  email?: EmailSender;
  /** A provider is offered only when its credentials are set. */
  google?: OAuthCredentials;
  github?: OAuthCredentials;
  /** How a demo account is refused and removed; without it a demo account's session passes every endpoint. */
  demo?: DemoHooks;
  /** Keeps work alive after the response (the Worker's `waitUntil`); mail is never awaited in the request. */
  waitUntil?: (promise: Promise<unknown>) => void;
}

/** How long verification and password reset links stay valid. */
const LINK_LIFETIME_SECONDS = 60 * 60;

/** The name a device shows for a passkey in its prompts and lists. */
const PASSKEY_RP_NAME = 'money-tracker.online';

/** The web app's page that lists the ways to sign in to the account. */
const SIGN_IN_SETTINGS_PATH = '/settings/sign-in';

/** Mark shown in the mail header, served by the web app (`apps/web/public`). */
const EMAIL_LOGO_PATH = '/brand/email-mark.png';

const PROVIDER_NAMES = { google: 'Google', github: 'GitHub' } as const;

/** What the sign-in screen may offer, derived from the same config that drives Better Auth. */
export function authFeatures(config: Pick<AuthConfig, 'email' | 'google' | 'github'>) {
  return { emailVerification: Boolean(config.email), google: Boolean(config.google), github: Boolean(config.github) };
}

/**
 * Builds the Better Auth instance for one request. D1 is a binding of the request's environment, so the instance
 * is created per request (it is cheap) instead of once at module load.
 */
export function createAuth(config: AuthConfig) {
  const { email } = config;
  // Awaiting the provider would make the response time reveal whether an address exists.
  const deliver = (to: string, message: Promise<RenderedEmail>) => {
    if (!email) return;
    const sending = message
      .then((rendered) => email.send({ to, ...rendered }))
      .catch((error: unknown) => {
        console.error('email delivery failed', error instanceof Error ? error.message : 'unknown error');
      });
    config.waitUntil?.(sending);
  };
  const logoUrl = `${(config.trustedOrigins?.[0] ?? config.baseURL).replace(/\/$/, '')}${EMAIL_LOGO_PATH}`;
  const [appOrigin, ...otherOrigins] = [config.baseURL, ...(config.trustedOrigins ?? [])].map((origin) =>
    origin.replace(/\/$/, ''),
  );
  // Both links are single-use tokens; the mail states the same lifetime Better Auth enforces.
  const linkProps = (url: string) => ({
    url,
    logoUrl,
    expiresInMinutes: LINK_LIFETIME_SECONDS / 60,
  });

  /** What every notice about the account's sign-in says besides the event. */
  const noticeProps = () => ({ url: new URL(SIGN_IN_SETTINGS_PATH, config.baseURL).href, logoUrl });

  const renderNotice = (event: SignInEvent) => {
    const props = { at: new Date(), ...noticeProps() };
    switch (event.type) {
      case 'password-changed':
        return renderPasswordChanged(props);
      case 'password-set':
        return renderPasswordSet(props);
      case 'provider-connected':
        return renderProviderConnected({ ...props, provider: PROVIDER_NAMES[event.provider] });
    }
  };

  const socialProviders = {
    ...(config.google && { google: config.google }),
    ...(config.github && { github: config.github }),
  };

  return betterAuth({
    database: drizzleAdapter(drizzle(config.db, { schema }), { provider: 'sqlite', schema }),
    secret: config.secret,
    baseURL: config.baseURL,
    trustedOrigins: config.trustedOrigins,
    // Better Auth's session list answers with every session's token, which is all it takes to use one, so a script in
    // the page could take over the user's other sessions. The app lists them through `/session/list` (`signInMethods`).
    disabledPaths: ['/list-sessions'],
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: Boolean(email),
      // Whoever else is signed in to the account, with a stolen session for one, is signed out.
      revokeSessionsOnPasswordReset: true,
      ...(email && {
        resetPasswordTokenExpiresIn: LINK_LIFETIME_SECONDS,
        sendResetPassword: async ({ user, url }) =>
          deliver(user.email, renderResetPassword(linkProps(resetMailLink(url, appOrigin!, otherOrigins)))),
      }),
    },
    ...(email && {
      emailVerification: {
        sendOnSignUp: true,
        sendOnSignIn: true,
        expiresIn: LINK_LIFETIME_SECONDS,
        sendVerificationEmail: async ({ user, url }) =>
          deliver(user.email, renderVerifyEmail(linkProps(verificationMailLink(url)))),
      },
    }),
    socialProviders,
    // Better Auth's defaults, stated so that loosening one is deliberate. Connecting a provider takes an address that
    // the provider reports as verified and that equals the user's (case aside): otherwise a stolen session could
    // connect the thief's own account and keep access.
    account: {
      accountLinking: {
        allowDifferentEmails: false,
        // A trusted provider would link without having verified the address.
        trustedProviders: [],
        // `/unlink-account` is replaced by `signInMethods`, which keeps the last sign-in method whatever this says.
        allowUnlinkingAll: false,
      },
    },
    user: {
      // Written by the demo plugin only: `input: false` refuses it from sign-up and from update-user.
      additionalFields: { demoExpiresAt: { type: 'date', required: false, input: false } },
    },
    plugins: [
      demo(),
      userName(),
      // `origin` stays unset: a ceremony is accepted from the `baseURL` origin or an exact `trustedOrigins` entry, never
      // a wildcard match. Registration needs a session younger than Better Auth's `session.freshAge` (24 hours).
      passkey({
        rpID: new URL(config.baseURL).hostname,
        rpName: PASSKEY_RP_NAME,
        // Discoverable, so signing in needs no email; `required` verification is checked on sign-in too.
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      }),
      passkeyAccountName(),
      passkeyName(),
      signInMethods(config.db, new Set(Object.keys(socialProviders) as SocialProvider[]), (user, event) =>
        deliver(user.email, renderNotice(event)),
      ),
      passkeyNotice((user, added) =>
        deliver(
          user.email,
          renderPasskeyAdded({
            passkeyName: added.name,
            addedAt: added.createdAt,
            ...noticeProps(),
          }),
        ),
      ),
    ],
    ...(config.demo && { hooks: demoGuard(config.demo) }),
    databaseHooks: {
      user: {
        create: {
          // A social provider's name is cut instead of refused; a typed one is refused before it gets here.
          before: async (user) => ({ data: { ...user, name: truncateUserName(user.name) } }),
          after: async (user) => seedDefaultCategories(config.db, user.id),
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
