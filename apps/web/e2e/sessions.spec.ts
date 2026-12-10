import { expect, test } from '@playwright/test';

import { api, signUpByApi } from './api';
import { gotoHydrated, PASSWORD } from './helpers';

test('signing out of all other sessions signs out the other browser and keeps this one signed in', async ({
  page,
  browser,
}) => {
  const email = await signUpByApi(page);
  const context = await browser.newContext();
  try {
    await api(context).send('POST', '/api/auth/sign-in/email', { email, password: PASSWORD });
    const other = await context.newPage();
    await gotoHydrated(other, '/settings/sign-in');
    await expect(other.getByRole('heading', { level: 1, name: 'Sign-in' })).toBeVisible();

    await gotoHydrated(page, '/settings/sign-in');
    await page.getByRole('button', { name: 'Sign out of all other sessions' }).click();
    const dialog = page.getByRole('dialog', { name: 'Sign out of all other sessions?' });
    await dialog.getByRole('button', { name: 'Sign out other sessions' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'All other sessions were signed out.' })).toBeVisible();
    await expect(dialog).toBeHidden();

    await other.goto('/settings/sign-in');
    await expect(other).toHaveURL(/\/login/);

    await gotoHydrated(page, '/settings/sign-in');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign-in' })).toBeVisible();
  } finally {
    await context.close();
  }
});
