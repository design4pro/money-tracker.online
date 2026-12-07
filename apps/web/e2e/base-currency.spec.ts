import { expect, test } from '@playwright/test';

import type { AccountDto, BudgetDto } from '@mt/shared';

import { api, setBaseCurrency, signUpByApi } from './api';
import { gotoHydrated } from './helpers';

test('changing the base currency revalues in the background and asks before clearing budget amounts', async ({
  page,
}) => {
  await signUpByApi(page);
  const client = api(page);
  await setBaseCurrency(client, 'USD');
  await client.send('PUT', '/api/settings/currencies', { codes: ['USD', 'EUR'] });
  // The base-currency value is passed in, so it does not depend on which exchange rates local D1 holds.
  const accountId = (
    await client.send('POST', '/api/accounts', {
      name: 'Euro wallet',
      category: 'cash',
      currencyCode: 'EUR',
      initialBalance: '100',
      refInitialBalance: '110',
    })
  ).id;
  const { id: lineId } = await client.send('POST', '/api/budget/lines', { name: 'Food', categoryIds: [] });
  const { month } = await client.get<BudgetDto>('/api/budget');
  await client.send('PUT', `/api/budget/lines/${lineId}/assignments/${month}`, { amount: '40' });
  const refBalance = async () =>
    (await client.get<AccountDto[]>('/api/accounts')).find((account) => account.id === accountId)!.refCurrentBalance;
  expect(await refBalance()).toBe('110');

  await gotoHydrated(page, '/settings');
  const form = page.getByRole('form', { name: 'Base currency' });
  await form.getByLabel('Currency').selectOption('EUR');
  await form.getByRole('button', { name: 'Save', exact: true }).click();

  const dialog = page.getByRole('dialog', { name: 'Change base currency?' });
  await expect(dialog).toContainText(
    'Changing the base currency clears all 1 budget amounts. Budget lines and their categories are kept.',
  );
  // Nothing changed while the question is open.
  expect((await client.get<{ baseCurrencyCode: string }>('/api/settings')).baseCurrencyCode).toBe('USD');
  await dialog.getByRole('button', { name: 'Change base currency' }).click();

  await expect(form.getByRole('status')).toHaveText('Saved.', { timeout: 15_000 });
  // The card says it all on Settings; the app-wide alert stays out of the way.
  await expect(page.getByRole('group', { name: 'Base currency change' })).toHaveCount(0);
  expect((await client.get<{ baseCurrencyCode: string }>('/api/settings')).baseCurrencyCode).toBe('EUR');
  // The EUR account is now valued in its own currency, and the budget keeps its line without an amount.
  expect(await refBalance()).toBe('100');
  const budget = await client.get<BudgetDto>('/api/budget');
  expect(budget.lines.map((line) => [line.name, line.assigned])).toEqual([['Food', '0']]);

  // Saving the same currency again is never refused and answers 200: nothing runs.
  const again = page.waitForResponse(
    (response) => response.url().includes('/api/settings') && response.request().method() === 'PUT',
  );
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  expect((await again).status()).toBe(200);
  await expect(form.getByRole('status')).toHaveText('Saved.');
});
