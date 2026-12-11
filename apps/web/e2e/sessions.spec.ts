import { expect, test } from '@playwright/test';

import { api, signUpByApi } from './api';
import { gotoHydrated, PASSWORD } from './helpers';

const MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1';

test('both browsers of a user are listed, each seeing itself first as this device', async ({ browser }) => {
  const mac = await browser.newContext({ userAgent: MAC });
  const phone = await browser.newContext({ userAgent: IPHONE });
  try {
    const email = await signUpByApi(mac);
    await api(phone).send('POST', '/api/auth/sign-in/email', { email, password: PASSWORD });

    for (const [context, own, other] of [
      [mac, 'Chrome on Mac', 'Safari on iPhone'],
      [phone, 'Safari on iPhone', 'Chrome on Mac'],
    ] as const) {
      const page = await context.newPage();
      await gotoHydrated(page, '/settings/sign-in');
      const rows = page.getByRole('list', { name: 'Sessions' }).getByRole('listitem');
      await expect(rows).toHaveCount(2);
      await expect(rows.nth(0)).toContainText(own);
      await expect(rows.nth(0)).toContainText('This device');
      await expect(rows.nth(0)).toContainText(/Signed in \d{1,2} \w{3} \d{4}/);
      await expect(rows.nth(1)).toContainText(other);
      await expect(rows.nth(1)).not.toContainText('This device');
    }
  } finally {
    await mac.close();
    await phone.close();
  }
});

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
    await expect(page.getByRole('list', { name: 'Sessions' }).getByRole('listitem')).toHaveCount(1);

    await other.goto('/settings/sign-in');
    await expect(other).toHaveURL(/\/login/);

    await gotoHydrated(page, '/settings/sign-in');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign-in' })).toBeVisible();
  } finally {
    await context.close();
  }
});

test('signing out one session signs out that browser only, and this device has no sign-out control', async ({
  browser,
}) => {
  const mac = await browser.newContext({ userAgent: MAC });
  const phone = await browser.newContext({ userAgent: IPHONE });
  try {
    const email = await signUpByApi(mac);
    await api(phone).send('POST', '/api/auth/sign-in/email', { email, password: PASSWORD });
    const other = await phone.newPage();
    await gotoHydrated(other, '/settings/sign-in');
    await expect(other.getByRole('heading', { level: 1, name: 'Sign-in' })).toBeVisible();

    const page = await mac.newPage();
    await gotoHydrated(page, '/settings/sign-in');
    const rows = page.getByRole('list', { name: 'Sessions' }).getByRole('listitem');
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: 'This device' }).getByRole('button')).toHaveCount(0);

    await rows
      .filter({ hasText: 'Safari on iPhone' })
      .getByRole('button', { name: 'Sign out Safari on iPhone' })
      .click();
    const dialog = page.getByRole('dialog', { name: 'Sign out Safari on iPhone?' });
    await dialog.getByRole('button', { name: 'Sign out session' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Safari on iPhone was signed out.' })).toBeVisible();
    await expect(dialog).toBeHidden();
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('This device');
    // The row and its button are gone, and this was the last other session.
    await expect(page.getByRole('button', { name: 'Sign out of all other sessions' })).toBeFocused();

    await other.goto('/settings/sign-in');
    await expect(other).toHaveURL(/\/login/);

    await gotoHydrated(page, '/settings/sign-in');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign-in' })).toBeVisible();
  } finally {
    await mac.close();
    await phone.close();
  }
});

test('focus moves to "Sign out of all other sessions" when a signed-out row is removed', async ({ page, browser }) => {
  const email = await signUpByApi(page);
  const phone = await browser.newContext({ userAgent: IPHONE });
  const mac = await browser.newContext({ userAgent: MAC });
  try {
    for (const context of [phone, mac]) {
      await api(context).send('POST', '/api/auth/sign-in/email', { email, password: PASSWORD });
    }

    await gotoHydrated(page, '/settings/sign-in');
    const rows = page.getByRole('list', { name: 'Sessions' }).getByRole('listitem');
    await expect(rows).toHaveCount(3);
    await page.getByRole('button', { name: 'Sign out Safari on iPhone' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Sign out session' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(rows).toHaveCount(2);
    await expect(page.getByRole('button', { name: 'Sign out of all other sessions' })).toBeFocused();
  } finally {
    await phone.close();
    await mac.close();
  }
});
