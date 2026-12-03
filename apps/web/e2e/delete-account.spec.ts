import { expect, test, type Page } from '@playwright/test';

import { api, createAccount, signUpByApi } from './api';
import { gotoHydrated, navigateTo, PASSWORD } from './helpers';

/** Signs up with a Wallet account through the API and opens Import and export. Returns the email. */
async function openDataPage(page: Page): Promise<string> {
  const email = await signUpByApi(page);
  await createAccount(api(page), 'Wallet', '100');
  await gotoHydrated(page, '/settings/data');
  await expect(page.getByRole('heading', { level: 1, name: 'Import and export' })).toBeVisible();
  return email;
}

test('the full backup downloads with the account data', async ({ page }) => {
  await openDataPage(page);
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download full backup (JSON)' }).click();
  const backup = JSON.parse(
    await (await (await download).createReadStream()).toArray().then((c) => Buffer.concat(c).toString()),
  );
  expect(backup.format).toBe('money-tracker-backup');
  expect(backup.data.accounts.map((a: { name: string }) => a.name)).toEqual(['Wallet']);
});

test('a wrong email keeps the account, the right one deletes it and its credentials stop working', async ({ page }) => {
  const email = await openDataPage(page);
  const confirm = page.getByLabel(`Type ${email} to confirm`);
  await confirm.fill('someone@else.com');
  await page.getByRole('button', { name: 'Delete my account and data' }).click();
  await expect(page.getByRole('alert')).toContainText('not the email address');

  await confirm.fill(email);
  await page.getByRole('button', { name: 'Delete my account and data' }).click();
  await expect(page).toHaveURL(/\/login/);

  // The account is gone: its credentials no longer work.
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
});

test('signing up again with the same address gives an empty account, into which the backup restores everything', async ({
  page,
}) => {
  const email = await signUpByApi(page);
  const client = api(page);
  await createAccount(client, 'Wallet', '100');
  const backup = await client.get<unknown>('/api/export/backup.json');
  await client.send('POST', '/api/account/delete', { confirmEmail: email });
  await signUpByApi(page, email);

  await gotoHydrated(page, '/settings/data');
  await page.getByLabel('Backup file').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await page.getByRole('button', { name: 'Restore backup' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Backup restored.' })).toBeVisible();
  await navigateTo(page, 'Accounts');
  await expect(page.getByRole('row', { name: /Wallet/ })).toBeVisible();
});
