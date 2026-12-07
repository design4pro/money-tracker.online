import { expect, test } from '@playwright/test';

import { api, createAccount, signUpByApi } from './api';
import { gotoHydrated, openNewTransaction, submitTransaction } from './helpers';

test('a planned transaction is marked, leaves the balance alone and moves it once confirmed', async ({ page }) => {
  await signUpByApi(page);
  const client = api(page);
  const walletId = await createAccount(client, 'Wallet', '100');
  const balance = async () =>
    (await client.get<{ currentBalance: string }>(`/api/accounts/${walletId}`)).currentBalance;
  await gotoHydrated(page, '/transactions');

  const dialog = await openNewTransaction(page);
  await dialog.getByLabel('Amount', { exact: true }).fill('40');
  await dialog.getByLabel('Date', { exact: true }).fill('2099-01-01');
  await dialog.getByLabel('Note', { exact: true }).fill('Rent');
  await dialog.getByRole('switch', { name: 'Planned' }).click();
  await submitTransaction(dialog);

  const row = page.getByRole('row', { name: /Rent/ });
  await expect(row.getByText('Planned')).toBeVisible();
  expect(await balance()).toBe('100');

  await page.getByRole('button', { name: 'Edit transaction Rent' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit transaction' });
  await edit.getByRole('switch', { name: 'Planned' }).click();
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(edit).toBeHidden();

  await expect(row).toBeVisible();
  await expect(row.getByText('Planned')).toBeHidden();
  expect(await balance()).toBe('60');
  const [confirmed] = (await client.get<{ items: { time: string }[] }>('/api/transactions')).items;
  const now = new Date();
  const today = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  expect(confirmed!.time).toBe(`${today}T12:00:00.000Z`);
});

test('a transaction excluded from statistics is marked and still moves the balance', async ({ page }) => {
  await signUpByApi(page);
  const client = api(page);
  const walletId = await createAccount(client, 'Wallet', '100');
  await gotoHydrated(page, '/transactions');

  const dialog = await openNewTransaction(page);
  await dialog.getByLabel('Amount', { exact: true }).fill('25');
  await dialog.getByLabel('Note', { exact: true }).fill('Gift');
  await dialog.getByRole('checkbox', { name: 'Exclude from statistics' }).check();
  await submitTransaction(dialog);

  const row = page.getByRole('row', { name: /Gift/ });
  await expect(row.getByText('Excluded from statistics')).toBeAttached();
  await expect(row.getByText('Planned')).toBeHidden();
  expect((await client.get<{ currentBalance: string }>(`/api/accounts/${walletId}`)).currentBalance).toBe('75');

  await page.getByRole('button', { name: 'Edit transaction Gift' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit transaction' });
  await expect(edit.getByRole('checkbox', { name: 'Exclude from statistics' })).toBeChecked();
  await expect(edit.getByRole('switch', { name: 'Planned' })).toBeHidden();
});

for (const viewport of [
  { width: 375, height: 812 },
  { width: 1280, height: 800 },
]) {
  test(`the planned and excluded markers stay visible beside a long note at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await signUpByApi(page);
    await createAccount(api(page), 'Wallet', '100');
    await gotoHydrated(page, '/transactions');

    const dialog = await openNewTransaction(page);
    await dialog.getByLabel('Amount', { exact: true }).fill('40');
    await dialog.getByLabel('Date', { exact: true }).fill('2099-01-01');
    await dialog.getByLabel('Note', { exact: true }).fill('Rent with a long note here '.repeat(8));
    await dialog.getByRole('switch', { name: 'Planned' }).click();
    await dialog.getByRole('checkbox', { name: 'Exclude from statistics' }).check();
    await submitTransaction(dialog);

    const row = page.getByRole('row', { name: /Rent with a long note/ });
    const cell = row.getByRole('cell').filter({ hasText: 'Planned' });
    const badge = cell.getByText('Planned');
    const marker = cell.getByTitle('Excluded from statistics');
    await expect(badge).toBeVisible();
    await expect(marker).toBeVisible();

    const cellBox = (await cell.boundingBox())!;
    for (const box of [(await badge.boundingBox())!, (await marker.boundingBox())!]) {
      expect(box.x).toBeGreaterThanOrEqual(cellBox.x);
      expect(box.x + box.width).toBeLessThanOrEqual(cellBox.x + cellBox.width + 1);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    }
  });
}
