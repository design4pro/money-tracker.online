import { expect, test } from '@playwright/test';

import { api, createAccount, setBaseCurrency, signUpByApi } from './api';
import { gotoHydrated, rowAction } from './helpers';

test('subtracting credit limits shows own funds in the sidebar and on Accounts, and the real balance when adjusting', async ({
  page,
}) => {
  await signUpByApi(page);
  const client = api(page);
  await setBaseCurrency(client, 'USD');
  const cardId = (
    await client.send('POST', '/api/accounts', {
      name: 'Card',
      category: 'credit-card',
      currencyCode: 'USD',
      initialBalance: '1200',
      creditLimit: '1000',
    })
  ).id;
  await createAccount(client, 'Wallet', '100', { category: 'cash' });

  await gotoHydrated(page, '/accounts');
  const cardRow = page.getByRole('row', { name: /Card/ });
  const sidebarCard = page.locator(`[data-account-id="${cardId}"]`);
  await expect(cardRow).toContainText('1,200.00');
  await expect(sidebarCard).toContainText('1,200.00');

  await gotoHydrated(page, '/settings');
  const form = page.getByRole('form', { name: 'Credit limits' });
  const toggle = form.getByRole('switch', { name: 'Subtract credit limits from balances' });
  await expect(toggle).not.toBeChecked();
  await expect(
    form.getByText("Turn this on if you enter a credit card's balance as the credit you still have."),
  ).toBeVisible();
  await toggle.click();
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(form.getByRole('status')).toHaveText('Saved.');
  expect((await client.get<{ includeCreditLimitInStats: boolean }>('/api/settings')).includeCreditLimitInStats).toBe(
    true,
  );
  // The router was invalidated, so the sidebar already shows own funds: 1200 less the 1000 limit.
  await expect(sidebarCard).toContainText('200.00');
  await expect(sidebarCard).not.toContainText('1,200.00');

  await gotoHydrated(page, '/accounts');
  await expect(cardRow).toContainText('200.00');
  await expect(cardRow).not.toContainText('1,200.00');
  // Wallet has no limit and keeps its balance.
  await expect(page.getByRole('row', { name: /Wallet/ })).toContainText('100.00');

  // The adjust-balance panel keeps the real balance.
  await rowAction(page, 'account Card', 'Adjust balance');
  await expect(page.getByRole('dialog', { name: /Adjust balance/ })).toContainText('1,200.00');
});
