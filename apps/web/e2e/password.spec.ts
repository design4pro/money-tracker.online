import { expect, test, type Page } from '@playwright/test';

import { api, signUpByApi } from './api';
import { gotoHydrated, PASSWORD, signOut } from './helpers';

const NEW_PASSWORD = 'staple battery horse';

async function changePassword(page: Page, current: string) {
  await page.getByLabel('Current password').fill(current);
  await page.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD);
  await page.getByLabel('Confirm new password').fill(NEW_PASSWORD);
  await page.getByRole('button', { name: 'Change password' }).click();
}

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

test('a user changes the password, and only the new one signs them in', async ({ page }) => {
  const email = await signUpByApi(page);
  await gotoHydrated(page, '/settings/sign-in');

  await changePassword(page, 'not the password');
  await expect(page.getByRole('alert')).toHaveText('Current password is incorrect.');

  await changePassword(page, PASSWORD);
  await expect(page.getByRole('status').filter({ hasText: 'Your password was changed.' })).toBeVisible();
  await expect(page.getByLabel('Current password')).toHaveValue('');

  // Still signed in: a reload stays on the page.
  await gotoHydrated(page, '/settings/sign-in');
  await expect(page.getByRole('heading', { level: 1, name: 'Sign-in' })).toBeVisible();

  await signOut(page);
  await gotoHydrated(page, '/login');
  await signIn(page, email, PASSWORD);
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page).toHaveURL(/\/login/);

  await signIn(page, email, NEW_PASSWORD);
  await expect(page).toHaveURL(/\/accounts$/);
});

test('changing the password signs out the other browser and keeps this one signed in', async ({ page, browser }) => {
  const email = await signUpByApi(page);
  const context = await browser.newContext();
  try {
    await api(context).send('POST', '/api/auth/sign-in/email', { email, password: PASSWORD });
    const other = await context.newPage();
    await gotoHydrated(other, '/settings/sign-in');
    await expect(other.getByRole('heading', { level: 1, name: 'Sign-in' })).toBeVisible();

    await gotoHydrated(page, '/settings/sign-in');
    await changePassword(page, PASSWORD);
    await expect(page.getByRole('status').filter({ hasText: 'Your password was changed.' })).toBeVisible();
    await expect(page.getByLabel('Current password')).toHaveValue('');
    await expect(page.getByLabel('New password', { exact: true })).toHaveValue('');
    await expect(page.getByLabel('Confirm new password')).toHaveValue('');

    await other.goto('/settings/sign-in');
    await expect(other).toHaveURL(/\/login/);

    await gotoHydrated(page, '/settings/sign-in');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign-in' })).toBeVisible();
  } finally {
    await context.close();
  }
});
