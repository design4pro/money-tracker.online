import { expect, test } from '@playwright/test';

import { api, signUp } from './helpers';

const expense = (accountId: string, amount: string, note: string, time: string) => ({
  accountId,
  type: 'expense',
  amount,
  refAmount: amount,
  time,
  note,
});

test('accounts and transactions created through the API show up, and edits move the balance', async ({ page }) => {
  await signUp(page);
  // `page.request` shares the signed-in cookies of the page.
  const wallet = await api(page.request, 'POST', '/api/accounts', {
    name: 'Wallet',
    currencyCode: 'USD',
    initialBalance: '100',
  });
  await api(page.request, 'POST', '/api/accounts', { name: 'Savings', currencyCode: 'USD', initialBalance: '500' });
  const coffee = await api(
    page.request,
    'POST',
    '/api/transactions',
    expense(wallet.id, '12.5', 'Coffee beans', '2026-01-10T12:00:00.000Z'),
  );
  await api(
    page.request,
    'POST',
    '/api/transactions',
    expense(wallet.id, '30', 'Groceries', '2026-01-11T12:00:00.000Z'),
  );

  await page.goto('/accounts');
  const accounts = page.getByRole('region', { name: 'Accounts' });
  await expect(accounts.getByRole('row', { name: /Wallet.*\$57\.50/ })).toBeVisible();
  await expect(accounts.getByRole('row', { name: /Savings.*\$500\.00/ })).toBeVisible();

  await page.getByRole('link', { name: 'Transactions' }).click();
  const table = page.getByRole('region', { name: 'Transactions' });
  await expect(table.getByRole('row', { name: /Groceries.*-\$30\.00/ })).toBeVisible();
  await expect(table.getByRole('row', { name: /Coffee beans.*-\$12\.50/ })).toBeVisible();

  // Filtering by account keeps the selection in the URL.
  await page.getByLabel('Account').selectOption({ label: 'Savings' });
  await expect(page).toHaveURL(/accountId=/);
  await expect(page.getByText('No transactions yet.')).toBeVisible();
  await page.getByLabel('Account').selectOption({ label: 'All accounts' });
  await expect(table.getByRole('row', { name: /Coffee beans/ })).toBeVisible();

  // Editing a transaction moves the balance by the difference.
  await api(page.request, 'PATCH', `/api/transactions/${coffee.id}`, { amount: '20', refAmount: '20' });
  await page.goto('/accounts');
  await expect(page.getByRole('row', { name: /Wallet.*\$50\.00/ })).toBeVisible();
  await page.goto('/transactions');
  await expect(page.getByRole('row', { name: /Coffee beans.*-\$20\.00/ })).toBeVisible();
});
