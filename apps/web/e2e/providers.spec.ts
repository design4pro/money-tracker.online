import { expect, test } from '@playwright/test';

import { signUpByApi } from './api';
import { gotoHydrated } from './helpers';

// e2e runs without OAuth secrets, so neither provider is configured.
test('without a configured provider the Sign-in page has no Google and GitHub section', async ({ page }) => {
  await signUpByApi(page);
  await gotoHydrated(page, '/settings/sign-in?error=invalid_code');

  await expect(page.getByRole('heading', { level: 2, name: 'Password' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Passkeys' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Google and GitHub' })).toHaveCount(0);
  // A leftover error code leaves the address, and the page stays.
  await expect(page).toHaveURL(/\/settings\/sign-in$/);
  await expect(page.getByRole('button', { name: 'Add passkey' })).toBeEnabled();
});
