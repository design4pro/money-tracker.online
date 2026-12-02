import { expect, test } from '@playwright/test';

import { navigateTo, PASSWORD, signUp } from './helpers';

test('the backup downloads, a wrong email keeps the account, the right one deletes it and the backup restores it', async ({
  page,
}) => {
  const email = await signUp(page);
  await page.getByLabel('Name', { exact: true }).fill('Wallet');
  await page.getByLabel('Opening balance').fill('100');
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByRole('row', { name: /Wallet/ })).toBeVisible();

  await navigateTo(page, 'Import and export');
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download full backup (JSON)' }).click();
  const backup = JSON.parse(
    await (await (await download).createReadStream()).toArray().then((c) => Buffer.concat(c).toString()),
  );
  expect(backup.format).toBe('money-tracker-backup');
  expect(backup.data.accounts.map((a: { name: string }) => a.name)).toEqual(['Wallet']);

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

  // Signing up again with the same address gives an empty account, into which the backup restores everything.
  await signUp(page, email);
  await navigateTo(page, 'Import and export');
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
