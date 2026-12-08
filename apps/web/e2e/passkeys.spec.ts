import { expect, type Page, test } from '@playwright/test';

import { signUpByApi } from './api';
import { addPasskey, addVirtualAuthenticator, gotoHydrated, openDialog, rowAction, signOut } from './helpers';

/** The default name: the headless browser is Chrome, on whatever runs the test. */
const DEFAULT_NAME = /Chrome on (Mac|Linux|Windows)/;

/** Today as the app writes a date, such as "8 Dec 2026". */
const today = () =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date());

test('a user adds a passkey, renames it and removes it', async ({ page }) => {
  await signUpByApi(page);
  await addVirtualAuthenticator(page);
  await gotoHydrated(page, '/settings/sign-in');
  await expect(page.getByText('No passkeys yet.')).toBeVisible();

  await addPasskey(page);
  const row = page.getByRole('list', { name: 'Passkeys' }).getByRole('listitem');
  await expect(row).toContainText(DEFAULT_NAME);
  await expect(row).toContainText('Added');
  // The visible text of the date; its hidden siblings only reserve the width.
  await expect(row.locator('time > span:not([aria-hidden])')).toContainText(today());

  const name = (await row.locator('span').first().textContent())!;
  const rename = await openDialog(page, page.getByRole('button', { name: `Rename passkey ${name}` }), 'Rename passkey');
  await rename.getByLabel('Name').fill('Work laptop');
  await rename.getByRole('button', { name: 'Save name' }).click();
  await expect(rename).toBeHidden();
  await expect(row).toContainText('Work laptop');

  await rowAction(page, 'passkey Work laptop', 'Remove');
  const confirm = page.getByRole('dialog', { name: 'Remove passkey Work laptop?' });
  await expect(confirm).toContainText('Also delete it from your device or password manager');
  await confirm.getByRole('button', { name: 'Remove passkey' }).click();
  await expect(confirm).toBeHidden();
  await expect(page.getByText('No passkeys yet.')).toBeVisible();
});

test('an old sign-in is asked to sign in again, and comes back to the Sign-in page', async ({ page }) => {
  await signUpByApi(page);
  // A sign-in older than 24 hours cannot be made here; the API's refusal of one is covered by its own test.
  await page.route('**/api/auth/passkey/generate-register-options*', (route) =>
    route.fulfill({ status: 403, json: { code: 'SESSION_NOT_FRESH', message: 'Session is not fresh' } }),
  );
  await gotoHydrated(page, '/settings/sign-in');

  const dialog = await openDialog(
    page,
    page.getByRole('button', { name: 'Add passkey' }),
    'Sign in again to add a passkey',
  );
  await dialog.getByRole('button', { name: 'Sign in again' }).click();

  await expect(page).toHaveURL(/\/login\?redirect=%2Fsettings%2Fsign-in$/);
});

/** Signs up and adds a passkey, on a page whose authenticator keeps it. */
async function signedInWithPasskey(page: Page): Promise<void> {
  await signUpByApi(page);
  await addVirtualAuthenticator(page);
  await gotoHydrated(page, '/settings/sign-in');
  await addPasskey(page);
}

test('a user signs in with the passkey button and lands where they were going', async ({ page }) => {
  // The virtual authenticator answers the autofill suggestion by itself, so it is switched off: only the button is left.
  await page.addInitScript(() => {
    PublicKeyCredential.isConditionalMediationAvailable = async () => false;
  });
  await signedInWithPasskey(page);
  await signOut(page);

  await gotoHydrated(page, '/login?redirect=/settings/tags');
  await page.getByRole('button', { name: 'Sign in with passkey' }).click();

  await expect(page).toHaveURL(/\/settings\/tags$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Tags' })).toBeVisible();
});

test('a passkey picked from the autofill suggestion signs the user in', async ({ page }) => {
  await signedInWithPasskey(page);
  // Signing out through the app would race the suggestion, which signs straight back in.
  await page.context().clearCookies();

  // Nothing is clicked: the virtual authenticator picks the suggested passkey as soon as the page offers it.
  await page.goto('/login?redirect=/settings/tags');

  await expect(page).toHaveURL(/\/settings\/tags$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Tags' })).toBeVisible();
});

test('a picked suggestion that the server refuses is reported', async ({ page }) => {
  await signedInWithPasskey(page);
  await page.context().clearCookies();
  await page.route('**/api/auth/passkey/verify-authentication', (route) =>
    route.fulfill({ status: 401, json: { code: 'PASSKEY_NOT_FOUND', message: 'Passkey not found' } }),
  );

  await page.goto('/login');

  await expect(page.getByRole('alert')).toContainText('That passkey did not work.');
});

test('a suggestion that cannot be prepared says nothing', async ({ page }) => {
  await addVirtualAuthenticator(page);
  await page.route('**/api/auth/passkey/generate-authenticate-options*', (route) =>
    route.fulfill({ status: 500, json: { message: 'Internal Server Error' } }),
  );
  const refused = page.waitForResponse('**/api/auth/passkey/generate-authenticate-options*');

  await gotoHydrated(page, '/login');
  await refused;

  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('without a passkey on the device the sign-in page stays as it is', async ({ page }) => {
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await addVirtualAuthenticator(page);
  await gotoHydrated(page, '/login');

  await page.getByRole('button', { name: 'Sign in with passkey' }).click();

  await expect(page.getByRole('button', { name: 'Sign in with passkey' })).toBeEnabled();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { level: 2, name: 'Sign in' })).toBeVisible();
  expect(errors).toEqual([]);
});
