import { expect, test } from '@playwright/test';

import { gotoHydrated, openSignUp, PASSWORD, signOut, signUp, uniqueEmail } from './helpers';

const ROUTE_LOAD_TIMEOUT = 20_000;

test('an anonymous visitor is sent to the login page and back after signing in', async ({ page }) => {
  await page.goto('/transactions');
  await expect(page).toHaveURL(/\/login\?redirect=%2Ftransactions/);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('sign up lands on the accounts page and sign out returns to login', async ({ page }) => {
  const email = await signUp(page);
  await expect(page.getByRole('heading', { name: 'Accounts' })).toBeVisible();
  await expect(page.getByText('No accounts yet.')).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();

  await signOut(page);
  await page.goto('/accounts');
  await expect(page).toHaveURL(/\/login/);
});

test('sign in rejects a wrong password with an announced error and accepts the right one', async ({
  page,
  context,
}) => {
  const email = await signUp(page);
  await context.clearCookies();

  // A click before hydration would submit the form natively, so the error would never be announced.
  await gotoHydrated(page, '/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('not the password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page).toHaveURL(/\/login/);

  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/accounts$/);
});

test('the login page opens in sign-up mode with mode=sign-up', async ({ page }) => {
  await gotoHydrated(page, '/login?mode=sign-up');
  await expect(page.getByLabel('Name')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible();
});

test('a second account cannot reuse an email', async ({ page, context }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  await context.clearCookies();
  await page.goto('/login');
  await openSignUp(page);
  await page.getByLabel('Name').fill('Again');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
});

test('without email or OAuth secrets the sign-in screen offers only email and password', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.getByText(/Continue with/)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Forgot your password?' })).toHaveCount(0);
});

test('the sign-in page confirms a verified email, a changed password and a bad link', async ({ page }) => {
  await page.goto('/login?verified=1');
  await expect(page.getByRole('status')).toHaveText(/email address is verified/);

  await page.goto('/login?reset=1');
  await expect(page.getByRole('status')).toHaveText(/password was changed/);

  await page.goto('/login?verified=1&error=TOKEN_EXPIRED');
  await expect(page.getByRole('alert')).toHaveText(/has expired/);
  await expect(page.getByRole('status')).toHaveCount(0);

  await page.goto('/login?verified=1&error=INVALID_TOKEN');
  await expect(page.getByRole('alert')).toHaveText(/not valid/);
});

test('signing in returns to a filtered page with its search text', async ({ page, context }) => {
  const email = await signUp(page);
  await context.clearCookies();

  await gotoHydrated(page, '/transactions?q=coffee');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  // The router changes the URL only once the target route has loaded. This browser context has not opened
  // /transactions yet, so under `vite dev` on a loaded machine its route chunk takes longer than the default 5 s.
  await expect(page).toHaveURL(/\/transactions\?q=coffee$/, { timeout: ROUTE_LOAD_TIMEOUT });
});

test('the account name stops at 100 characters, in the form and on the server', async ({ page, baseURL }) => {
  await gotoHydrated(page, '/login?mode=sign-up');
  await expect(page.getByLabel('Name')).toHaveAttribute('maxlength', '100');

  const response = await page.request.post('/api/auth/sign-up/email', {
    headers: { origin: baseURL! },
    data: { email: uniqueEmail(), password: PASSWORD, name: 'a'.repeat(101) },
  });
  expect(response.status()).toBe(400);
  expect(await response.json()).toMatchObject({ message: 'A name has at most 100 characters.' });
});

test('a provider that did not answer is named on the login page', async ({ page }) => {
  await gotoHydrated(page, '/login?error=provider_timeout&provider=github');
  await expect(page.getByRole('alert')).toHaveText("GitHub didn't answer. Try again.");
});
