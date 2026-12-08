/**
 * The link in an account mail carries a `callbackURL` that the caller chose, and Better Auth only checks its origin.
 * These rebuild the link so that it holds one of the shapes the web app sends, and nothing else of the caller's.
 * They apply to the mail only: the redirect a request asks for in its own browser is untouched.
 */

import { appPath, verificationTarget, verificationURL } from '@mt/shared/app-paths';

const RESET_PAGE = '/reset-password';
const DEFAULT_PATH = '/accounts';

function withCallback(link: string, callbackURL: string): string {
  const url = new URL(link);
  url.searchParams.set('callbackURL', callbackURL);
  return url.href;
}

/**
 * A password reset leads to the reset page: as a path, or on the app's or a listed origin. Anything else becomes the
 * page on the app's origin.
 */
export function resetMailLink(link: string, appOrigin: string, otherOrigins: string[]): string {
  const asked = new URL(link).searchParams.get('callbackURL');
  const appPage = `${appOrigin}${RESET_PAGE}`;
  const allowed = [RESET_PAGE, appPage, ...otherOrigins.map((origin) => `${origin}${RESET_PAGE}`)];
  return withCallback(link, asked && allowed.includes(asked) ? asked : appPage);
}

/**
 * A verification leads to the login page and from there to a page of the app, or, after a social sign-up, to the page
 * itself. `/` is what Better Auth writes when the request named none.
 */
export function verificationMailLink(link: string): string {
  const asked = new URL(link).searchParams.get('callbackURL') ?? '';
  const target = verificationTarget(asked);
  if (target !== undefined) return withCallback(link, verificationURL(appPath(target) ?? DEFAULT_PATH));
  return withCallback(link, appPath(asked) ?? verificationURL(DEFAULT_PATH));
}
