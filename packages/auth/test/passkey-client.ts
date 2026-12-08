import { env } from 'cloudflare:workers';

import { createAuth, type AuthConfig } from '../src';
import { attest } from './authenticator';

/** The web app's public origin, which is the API's `BASE_URL` (ADR-0010). */
export const APP = 'https://app.example.com';
export const PASSWORD = 'correct horse battery';

export async function resetAuthTables() {
  await env.DB.batch(
    ['passkey', 'categories', 'session', 'account', 'verification', 'user'].map((table) =>
      env.DB.prepare(`DELETE FROM ${table}`),
    ),
  );
}

/** The `name=value` pairs of every cookie the response sets, ready to send back. */
export const cookiesOf = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');

/** Requests to one auth instance, as a browser on `origin` would send them. */
export function client(overrides: Partial<AuthConfig> = {}) {
  const config: AuthConfig = { db: env.DB, secret: 'x'.repeat(40), baseURL: APP, ...overrides };

  const call = (path: string, init: { body?: unknown; cookie?: string; origin?: string } = {}) =>
    createAuth(config).handler(
      new Request(`${config.baseURL}/api/auth${path}`, {
        method: init.body === undefined ? 'GET' : 'POST',
        headers: {
          'content-type': 'application/json',
          origin: init.origin ?? config.baseURL,
          ...(init.cookie ? { cookie: init.cookie } : {}),
        },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      }),
    );

  /** Signs a new user up (without a mail sender that signs them in) and returns the session cookie. */
  const signUp = async (email = 'ada@example.com') =>
    cookiesOf(await call('/sign-up/email', { body: { email, password: PASSWORD, name: 'Ada' } }));

  /** The whole registration ceremony; answers with the response of the verification. */
  const addPasskey = async (
    cookie: string,
    options: { name?: unknown; origin?: string; userVerified?: boolean } = {},
  ) => {
    // An explicit `name: undefined` sends no name at all.
    const { name, origin, userVerified } = {
      name: 'Chrome on Mac',
      origin: config.baseURL,
      userVerified: true,
      ...options,
    };
    const offered = await call('/passkey/generate-register-options', { cookie, origin });
    const { challenge } = await offered.json<{ challenge: string }>();
    const response = await attest({ challenge, origin, rpId: new URL(config.baseURL).hostname, userVerified });
    return call('/passkey/verify-registration', {
      body: { name, response },
      cookie: `${cookie}; ${cookiesOf(offered)}`,
      origin,
    });
  };

  /** For a config with a mail sender: signs up, verifies the address as the mailed link would, and signs in. */
  const signUpVerified = async (email = 'ada@example.com') => {
    await signUp(email);
    await env.DB.prepare('UPDATE user SET email_verified = 1 WHERE email = ?').bind(email).run();
    return cookiesOf(await call('/sign-in/email', { body: { email, password: PASSWORD } }));
  };

  return { call, signUp, signUpVerified, addPasskey };
}
