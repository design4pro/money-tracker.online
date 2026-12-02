import { expect, test } from '@playwright/test';

import { navigateTo, signUp } from './helpers';

const csv = (...lines: string[]) => ({
  name: 'transactions.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(['date,account,type,amount,note', ...lines, ''].join('\n')),
});

test('a CSV file is checked, imported, exported again and undone', async ({ page }) => {
  await signUp(page);
  await page.getByLabel('Name', { exact: true }).fill('Wallet');
  await page.getByLabel('Opening balance').fill('100');
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByRole('row', { name: /Wallet/ })).toBeVisible();

  await navigateTo(page, 'Import and export');
  await expect(page.getByText('No imports yet.')).toBeVisible();

  // A file with a bad row is refused as a whole, with the row named.
  await page
    .getByLabel('CSV file')
    .setInputFiles(csv('2026-01-10,Wallet,expense,5,ok', '2026-01-11,Nowhere,expense,5,bad'));
  await page.getByRole('button', { name: 'Check file' }).click();
  await expect(page.getByRole('alert')).toContainText('Row 3: unknown account "Nowhere"');
  await expect(page.getByRole('button', { name: /^Import \d/ })).toHaveCount(0);

  await page
    .getByLabel('CSV file')
    .setInputFiles(csv('2026-01-10,Wallet,expense,12.50,Lunch', '2026-01-11,Wallet,income,40,Refund'));
  await page.getByRole('button', { name: 'Check file' }).click();
  await expect(page.getByRole('status')).toContainText('2 transactions are ready');
  await page.getByRole('button', { name: 'Import 2 transactions' }).click();
  await expect(page.getByText('Imported 2 transactions.')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Earlier imports' }).getByRole('row', { name: /2\s+2/ })).toBeVisible();

  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Lunch/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Refund/ })).toBeVisible();

  // The download is a CSV of the same rows, sent with the session cookie.
  const response = await page.request.get('/api/export/transactions.csv');
  expect(response.headers()['content-type']).toContain('text/csv');
  const text = await response.text();
  expect(text).toContain('2026-01-10T12:00:00.000Z,Wallet,expense,12.5,');
  expect(text).toContain(',Refund');

  await navigateTo(page, 'Import and export');
  await page.getByRole('button', { name: /^Undo import of 2 transactions/ }).click();
  await expect(page.getByRole('button', { name: /^Undo import of 2 transactions/ })).toBeDisabled();

  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Lunch/ })).toHaveCount(0);
});
