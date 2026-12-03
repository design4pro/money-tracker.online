import { expect, test, type Page } from '@playwright/test';

import { api, createAccount, createTransaction, signUpByApi } from './api';
import { gotoHydrated, openFilters } from './helpers';

/** Signs up with Wallet, the categories Food and Home and a 50 "Shopping" expense, split when `split` is set. */
async function seed(page: Page, split: boolean): Promise<void> {
  await signUpByApi(page);
  const client = api(page);
  const accountId = await createAccount(client, 'Wallet', '100');
  const color = '#0891b2';
  const food = (await client.send('POST', '/api/categories', { name: 'Food', color })).id;
  const home = (await client.send('POST', '/api/categories', { name: 'Home', color })).id;
  const id = await createTransaction(client, { accountId, amount: '50', note: 'Shopping' });
  if (split) {
    await client.send('PUT', `/api/transactions/${id}/splits`, {
      splits: [
        { categoryId: food, amount: '30' },
        { categoryId: home, amount: '20' },
      ],
    });
  }
  await gotoHydrated(page, '/transactions');
}

test('a transaction is split between categories and shown as split in the list', async ({ page }) => {
  await seed(page, false);
  await expect(page.getByRole('row', { name: /Shopping/ })).toBeVisible();

  await page.getByRole('button', { name: 'Edit transaction Shopping' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit transaction' });
  await edit.getByLabel('Amount of part 1').fill('30');
  await edit.getByLabel('Category of part 1').selectOption({ label: 'Food' });
  await expect(edit.getByRole('status')).toContainText('Left to assign');
  await expect(edit.getByRole('button', { name: 'Save split' })).toBeDisabled();
  await edit.getByLabel('Amount of part 2').fill('20');
  await edit.getByLabel('Category of part 2').selectOption({ label: 'Home' });
  await expect(edit.getByRole('status')).toContainText('The parts add up to the amount.');
  await edit.getByRole('button', { name: 'Save split' }).click();
  await expect(edit).toBeHidden();
  await expect(page.getByRole('row', { name: /Shopping.*Split: Food, Home/ })).toBeVisible();
});

test('the category filter finds a split transaction through its parts, until the split is removed', async ({
  page,
}) => {
  await seed(page, true);
  await expect(page.getByRole('row', { name: /Shopping.*Split: Food, Home/ })).toBeVisible();

  // The category filter finds the transaction through its parts.
  const filters = await openFilters(page);
  await filters.getByLabel('Filter by category').selectOption({ label: 'Home' });
  await filters.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByRole('row', { name: /Shopping/ })).toBeVisible();

  await page.getByRole('button', { name: 'Edit transaction Shopping' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit transaction' });
  await expect(edit.getByLabel('Amount', { exact: true })).toHaveAttribute('readonly', '');
  await edit.getByRole('button', { name: 'Remove split' }).click();
  await expect(edit).toBeHidden();
  // Without parts the transaction has no category, so the "Home" filter no longer finds it.
  await expect(page.getByText('No transactions match these filters.')).toBeVisible();
  await page.getByRole('button', { name: 'Remove filter: Category: Home' }).click();
  await expect(page.getByRole('row', { name: /Shopping/ })).toBeVisible();
  await expect(page.getByText('Split: Food, Home')).toHaveCount(0);
});
