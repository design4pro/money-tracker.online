import { expect, test, type Page } from '@playwright/test';

import { api, at, createAccount, createTransaction, signUpByApi } from './api';
import { gotoHydrated, navigateTo, openDialog, rowAction } from './helpers';

/**
 * Signs up with Wallet (100) and Savings (0) and moves 30 from Wallet to Savings with the note (default "Rainy day"),
 * through the API, then opens Transactions. The form that creates a transfer has its own test.
 */
async function setUpTransfer(page: Page, note = 'Rainy day') {
  await signUpByApi(page);
  const client = api(page);
  const fromAccountId = await createAccount(client, 'Wallet', '100');
  const toAccountId = await createAccount(client, 'Savings', '0');
  await client.send('POST', '/api/transfers', {
    fromAccountId,
    toAccountId,
    fromAmount: '30',
    toAmount: '30',
    time: at(),
    note: note || null,
  });
  await gotoHydrated(page, '/transactions');
  await expect(page.getByRole('heading', { level: 1, name: 'Transactions' })).toBeVisible();
}

async function expectBalances(page: Page, wallet: string, savings: string) {
  await navigateTo(page, 'Accounts');
  await expect(page.getByRole('row', { name: new RegExp(`Wallet.*USD\\s${wallet}`) })).toBeVisible();
  await expect(page.getByRole('row', { name: new RegExp(`Savings.*USD\\s${savings}`) })).toBeVisible();
}

test('a transfer made through the form moves money between accounts and lists both legs', async ({ page }) => {
  await signUpByApi(page);
  await createAccount(api(page), 'Wallet', '100');
  await createAccount(api(page), 'Savings', '0');
  await gotoHydrated(page, '/transactions');

  const dialog = await openDialog(
    page,
    page.getByRole('button', { name: 'Transfer', exact: true }),
    'Transfer between accounts',
  );
  await expect(dialog.getByLabel('From account')).toBeFocused();
  await dialog.getByLabel('From account').selectOption({ label: 'Wallet (USD)' });
  await dialog.getByLabel('To account').selectOption({ label: 'Savings (USD)' });
  await dialog.getByLabel('Amount sent').fill('30');
  await dialog.getByLabel('Transfer note').fill('Rainy day');
  await dialog.getByRole('button', { name: 'Transfer', exact: true }).click();
  await expect(dialog).toBeHidden();

  // Each leg shows the "Transfer" label, its own account and a signed amount: out of Wallet, into Savings.
  await expect(page.getByRole('row', { name: /Transfer Rainy day Wallet −USD\s30\.00/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Transfer Rainy day Savings \+USD\s30\.00/ })).toBeVisible();
  // A transfer leg can be edited, but has no bulk checkbox: its legs only change together.
  await expect(page.getByRole('button', { name: 'Edit transfer Rainy day' })).toHaveCount(2);
  await expect(page.getByRole('checkbox', { name: /Select transaction Rainy day/ })).toHaveCount(0);
  await expectBalances(page, '70\\.00', '30\\.00');
});

test('a transfer is trashed and restored as a pair', async ({ page }) => {
  await setUpTransfer(page);
  await expect(page.getByRole('button', { name: 'Edit transfer Rainy day' })).toHaveCount(2);

  await rowAction(page, 'transfer Rainy day', 'Move to trash');
  await expect(page.getByText('No transactions yet.')).toBeVisible();
  await navigateTo(page, 'Accounts');
  await expect(page.getByRole('row', { name: /Wallet.*USD\s100\.00/ })).toBeVisible();

  await navigateTo(page, 'Transactions');
  await page.getByRole('link', { name: 'Show trash' }).click();
  await page.getByRole('button', { name: 'Restore transfer Rainy day' }).first().click();
  await expect(page.getByText('The trash is empty.')).toBeVisible();
  await expectBalances(page, '70\\.00', '30\\.00');
});

test('a transfer is edited as a pair', async ({ page }) => {
  await setUpTransfer(page);

  const dialog = await openDialog(
    page,
    page.getByRole('button', { name: 'Edit transfer Rainy day' }).first(),
    'Edit transfer',
  );
  await expect(dialog.getByLabel('Amount sent')).toHaveValue('30.00');
  await expect(dialog.getByLabel('Transfer note')).toHaveValue('Rainy day');

  // The same account on both sides is refused by the API, and the dialog shows why.
  await dialog.getByLabel('To account').selectOption({ label: 'Wallet (USD)' });
  await dialog.getByRole('button', { name: 'Save transfer' }).click();
  await expect(dialog.getByRole('alert')).toContainText('a transfer needs two different accounts');

  await dialog.getByLabel('To account').selectOption({ label: 'Savings (USD)' });
  await dialog.getByLabel('Amount sent').fill('45');
  await dialog.getByLabel('Transfer note').fill('Emergency fund');
  await dialog.getByRole('button', { name: 'Save transfer' }).click();
  await expect(dialog).toBeHidden();

  await expect(page.getByRole('row', { name: /Transfer Emergency fund Wallet −USD\s45\.00/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Transfer Emergency fund Savings \+USD\s45\.00/ })).toBeVisible();
  await expectBalances(page, '55\\.00', '45\\.00');
});

test('saving only the amount of a linked transfer keeps each leg its own date and note', async ({ page }) => {
  await signUpByApi(page);
  const client = api(page);
  const walletId = await createAccount(client, 'Wallet', '100');
  const savingsId = await createAccount(client, 'Savings', '0');
  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const [sentDay, receivedDay] = [daysAgo(5), daysAgo(2)];
  const [sentOn, receivedOn] = [at(sentDay), at(receivedDay)];
  const sent = await createTransaction(client, { accountId: walletId, amount: '30', note: 'Sent', day: sentDay });
  const received = await createTransaction(client, {
    accountId: savingsId,
    amount: '30',
    type: 'income',
    note: 'Arrived',
    day: receivedDay,
  });
  await client.send('POST', '/api/transfers/link', { expenseId: sent, incomeId: received });
  await gotoHydrated(page, '/transactions');

  // The transfer reads as its source leg: the sent date and note.
  const dialog = await openDialog(
    page,
    page.getByRole('button', { name: 'Edit transfer Sent' }).first(),
    'Edit transfer',
  );
  await expect(dialog.getByLabel('Transfer note')).toHaveValue('Sent');
  await expect(dialog.getByLabel('Transfer date')).toHaveValue(sentDay);
  await dialog.getByLabel('Amount sent').fill('45');
  await dialog.getByRole('button', { name: 'Save transfer' }).click();
  await expect(dialog).toBeHidden();

  await expect(page.getByRole('row', { name: /Transfer Sent Wallet −USD\s45\.00/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Transfer Arrived Savings \+USD\s45\.00/ })).toBeVisible();
  const { items } = await client.get<{ items: { id: string; time: string; note: string | null }[] }>(
    '/api/transactions',
  );
  expect(items.find((item) => item.id === sent)).toMatchObject({ time: sentOn, note: 'Sent' });
  expect(items.find((item) => item.id === received)).toMatchObject({ time: receivedOn, note: 'Arrived' });
  await expectBalances(page, '55\\.00', '45\\.00');
});

test('a trashed transfer is deleted for good', async ({ page }) => {
  await setUpTransfer(page);
  await rowAction(page, 'transfer Rainy day', 'Move to trash');
  await expect(page.getByText('No transactions yet.')).toBeVisible();

  await page.getByRole('link', { name: 'Show trash' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Trash' })).toBeVisible();
  await rowAction(page, 'transfer Rainy day', 'Delete permanently');
  const confirm = page.getByRole('dialog', { name: 'Delete transfer “Rainy day”?' });
  await expect(confirm).toContainText('Both legs are removed. This cannot be undone.');
  await confirm.getByRole('button', { name: 'Delete transfer' }).click();
  await expect(confirm).toBeHidden();
  await expect(page.getByText('The trash is empty.')).toBeVisible();

  await expectBalances(page, '100\\.00', '0\\.00');
});

test('a transfer without a note shows a loading form, and its delete names the amount and accounts', async ({
  page,
}) => {
  await setUpTransfer(page, '');
  const legName = page.getByRole('row', { name: /Wallet −USD\s30\.00/ });
  await expect(legName).toBeVisible();

  // The edit dialog opens at once and shows a placeholder until the transfer arrives.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/transfers/*', async (route) => {
    if (route.request().method() === 'GET') await held;
    await route.continue();
  });
  // With no note, the leg's buttons name the amount and both accounts, never the transfer's id.
  const dialog = await openDialog(
    page,
    legName.getByRole('button', { name: /^Edit transfer USD\s30\.00 from Wallet to Savings$/ }),
    'Edit transfer',
  );
  await expect(dialog.getByRole('status')).toHaveText('Loading transfer…');
  await expect(dialog.getByLabel('Amount sent')).toHaveCount(0);
  release();
  await expect(dialog.getByLabel('Amount sent')).toHaveValue('30.00');
  await expect(dialog.getByLabel('From account')).toBeFocused();
  await expect(dialog.getByRole('status')).toHaveCount(0);
  await page.unroute('**/api/transfers/*');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await expect(async () => {
    await legName.getByRole('button', { name: /^More actions for transfer/ }).click({ timeout: 2_000 });
    await page.getByRole('menuitem', { name: 'Move to trash', exact: true }).click({ timeout: 2_000 });
  }).toPass();
  await expect(page.getByText('No transactions yet.')).toBeVisible();
  await page.getByRole('link', { name: 'Show trash' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Trash' })).toBeVisible();
  await expect(async () => {
    await page
      .getByRole('button', { name: /^More actions for transfer/ })
      .first()
      .click({ timeout: 2_000 });
    await page.getByRole('menuitem', { name: 'Delete permanently', exact: true }).click({ timeout: 2_000 });
  }).toPass();
  // With no note, the title names the amount sent and both accounts.
  const confirm = page.getByRole('dialog', { name: /^Delete the transfer of USD\s30\.00 from Wallet to Savings\?$/ });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Delete transfer' }).click();
  await expect(page.getByText('The trash is empty.')).toBeVisible();
});

test('a two-currency transfer listed by one leg keeps its edit sheet height while it loads', async ({ page }) => {
  await signUpByApi(page);
  await createAccount(api(page), 'Wallet', '100');
  await gotoHydrated(page, '/accounts');
  const add = await openDialog(page, page.getByRole('button', { name: 'Add account' }), 'Add account');
  await add.getByLabel('Name', { exact: true }).fill('Euro savings');
  await add.getByLabel('Currency').selectOption('EUR');
  await add.getByLabel('Opening balance').fill('0');
  await add.getByRole('button', { name: 'Add account' }).click();
  await expect(add).toBeHidden();

  await navigateTo(page, 'Transactions');
  const create = await openDialog(
    page,
    page.getByRole('button', { name: 'Transfer', exact: true }),
    'Transfer between accounts',
  );
  await create.getByLabel('From account').selectOption({ label: 'Wallet (USD)' });
  await create.getByLabel('To account').selectOption({ label: 'Euro savings (EUR)' });
  await create.getByLabel('Amount sent').fill('30');
  await create.getByLabel('Amount received (EUR)').fill('27');
  await create.getByLabel('Transfer note').fill('Holiday');
  await create.getByRole('button', { name: 'Transfer', exact: true }).click();
  await expect(create).toBeHidden();

  // Only the Wallet leg is listed, and it alone tells that the form asks for the amount received.
  await page
    .getByRole('navigation', { name: 'Accounts' })
    .getByRole('link', { name: /Wallet/ })
    .click();
  await expect(page).toHaveURL(/\/transactions\?accountId=/);
  await expect(page.getByRole('button', { name: 'Edit transfer Holiday' })).toHaveCount(1);
  await page.setViewportSize({ width: 375, height: 812 });

  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/transfers/*', async (route) => {
    if (route.request().method() === 'GET') await held;
    await route.continue();
  });
  // At this width the row folds Edit into its menu.
  const dialog = page.getByRole('dialog', { name: 'Edit transfer' });
  await expect(async () => {
    await page.getByRole('button', { name: 'More actions for transfer Holiday' }).click({ timeout: 2_000 });
    await page.getByRole('menuitem', { name: 'Edit', exact: true }).click({ timeout: 2_000 });
    await expect(dialog).toBeVisible({ timeout: 2_000 });
  }).toPass();
  await expect(dialog.getByRole('status')).toHaveText('Loading transfer…');
  await expect(dialog.locator('[data-slot="skeleton-field"]')).toHaveCount(6);
  const loading = (await dialog.boundingBox())?.height ?? 0;
  release();
  await expect(dialog.getByLabel('Amount received (EUR)')).toHaveValue('27.00');
  await expect(dialog.getByRole('status')).toHaveCount(0);
  const loaded = (await dialog.boundingBox())?.height ?? 0;
  expect(loading).toBeGreaterThan(0);
  expect(Math.abs(loaded - loading)).toBeLessThanOrEqual(1);
  await page.unroute('**/api/transfers/*');
});

test('a transfer is edited, trashed and deleted for good with the keyboard', async ({ page }) => {
  await setUpTransfer(page);

  // Enter on a leg's Edit button opens the whole transfer; Escape closes it and gives focus back to that button.
  const editButton = page.getByRole('button', { name: 'Edit transfer Rainy day' }).first();
  const dialog = page.getByRole('dialog', { name: 'Edit transfer' });
  await expect(async () => {
    await editButton.focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible({ timeout: 2_000 });
  }).toPass();
  await expect(dialog.getByLabel('From account')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(editButton).toBeFocused();

  // Enter in a field submits the edit.
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  const amount = dialog.getByLabel('Amount sent');
  await amount.focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('12.5');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('row', { name: /Transfer Rainy day Wallet −USD\s12\.50/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Transfer Rainy day Savings \+USD\s12\.50/ })).toBeVisible();

  const more = page.getByRole('button', { name: 'More actions for transfer Rainy day' }).first();
  const pick = async (item: string) => {
    await expect(async () => {
      await more.focus();
      await page.keyboard.press('Enter');
      await page.getByRole('menuitem', { name: item, exact: true }).focus({ timeout: 2_000 });
      await page.keyboard.press('Enter');
      await expect(page.getByRole('menu')).toBeHidden({ timeout: 2_000 });
    }).toPass();
  };
  await pick('Move to trash');
  await expect(page.getByText('No transactions yet.')).toBeVisible();
  await page.getByRole('link', { name: 'Show trash' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Trash' })).toBeVisible();

  // Escape cancels the confirmation: focus goes back to the row's menu button and both legs stay in the trash.
  const confirm = page.getByRole('dialog', { name: 'Delete transfer “Rainy day”?' });
  await pick('Delete permanently');
  await expect(confirm).toBeVisible();
  await expect(confirm.locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(confirm).toBeHidden();
  await expect(more).toBeFocused();
  await expect(page.getByRole('button', { name: 'Restore transfer Rainy day' })).toHaveCount(2);

  // Tab reaches the confirm button, and Enter on it deletes both legs.
  await pick('Delete permanently');
  await expect(confirm).toBeVisible();
  const deleteButton = confirm.getByRole('button', { name: 'Delete transfer' });
  for (let i = 0; i < 5 && !(await deleteButton.evaluate((el) => el === document.activeElement)); i++) {
    await page.keyboard.press('Tab');
  }
  await expect(deleteButton).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(confirm).toBeHidden();
  await expect(page.getByText('The trash is empty.')).toBeVisible();

  await expectBalances(page, '100\\.00', '0\\.00');
});

test('a delete dialog titled by a long note without spaces stays inside the dialog and the screen', async ({
  page,
}) => {
  const note = 'https://bank.example.com/statements/2026/11/transfer?ref=PL611090101400000712198';
  expect(note).toHaveLength(80);
  await setUpTransfer(page, note);
  await rowAction(page, 'transfer https://bank.example.com', 'Move to trash');
  await expect(page.getByText('No transactions yet.')).toBeVisible();
  await page.getByRole('link', { name: 'Show trash' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Trash' })).toBeVisible();

  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 375, height: 812 },
  ]) {
    await page.setViewportSize(viewport);
    await rowAction(page, 'transfer https://bank.example.com', 'Delete permanently');
    const confirm = page.getByRole('dialog', { name: /^Delete transfer “https:\/\/bank\.example\.com/ });
    await expect(confirm).toBeVisible();

    // Nothing inside is wider than the dialog: the title wraps inside the word instead of pushing the content out.
    const widths = await confirm.evaluate((el) => ({ client: el.clientWidth, scroll: el.scrollWidth }));
    expect(widths.scroll, `content width at ${viewport.width}px`).toBeLessThanOrEqual(widths.client);

    // Both buttons are whole, inside the dialog and on screen.
    const box = (await confirm.boundingBox())!;
    for (const name of ['Cancel', 'Delete transfer']) {
      const button = (await confirm.getByRole('button', { name, exact: true }).boundingBox())!;
      expect(button.x, `${name} left edge at ${viewport.width}px`).toBeGreaterThanOrEqual(Math.max(0, box.x));
      expect(button.x + button.width, `${name} right edge at ${viewport.width}px`).toBeLessThanOrEqual(
        Math.min(viewport.width, box.x + box.width),
      );
    }

    await confirm.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(confirm).toBeHidden();
  }
});

/**
 * Signs up with Wallet (100) and Savings (0), records the expense "Sent" from Wallet and the `second` transaction
 * "Arrived", then ticks both on Transactions.
 */
async function tickPair(page: Page, second: { account: 'Wallet' | 'Savings'; type: 'income' | 'expense' }) {
  await signUpByApi(page);
  const client = api(page);
  const ids = {
    Wallet: await createAccount(client, 'Wallet', '100'),
    Savings: await createAccount(client, 'Savings', '0'),
  };
  await createTransaction(client, { accountId: ids.Wallet, amount: '30', note: 'Sent' });
  await createTransaction(client, { accountId: ids[second.account], amount: '30', type: second.type, note: 'Arrived' });
  await gotoHydrated(page, '/transactions');
  await page.getByRole('checkbox', { name: 'Select transaction Sent' }).check();
  await page.getByRole('checkbox', { name: 'Select transaction Arrived' }).check();
}

/** The two ordinary transactions an unlinked "Rainy day" transfer comes back as: with checkboxes of their own. */
async function expectUnlinked(page: Page) {
  await expect(page.getByRole('checkbox', { name: 'Select transaction Rainy day' })).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Edit transfer Rainy day' })).toHaveCount(0);
  await expect(page.getByRole('row', { name: /Rainy day Wallet −USD\s30\.00/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Rainy day Savings \+USD\s30\.00/ })).toBeVisible();
}

test('a ticked expense and income on two accounts are linked as a transfer', async ({ page }) => {
  await tickPair(page, { account: 'Savings', type: 'income' });
  const bar = page.getByRole('group', { name: 'Actions for selected transactions' });

  // The keyboard reaches the action.
  const link = bar.getByRole('button', { name: 'Link as transfer' });
  await link.focus();
  await expect(link).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(bar.getByRole('status')).toHaveText('Linked as a transfer.');
  await expect(page.getByRole('row', { name: /Transfer Sent Wallet −USD\s30\.00/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Transfer Arrived Savings \+USD\s30\.00/ })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /Select transaction/ })).toHaveCount(0);
  await expect(bar.getByText(/selected/)).toHaveCount(0);
  await expectBalances(page, '70\\.00', '30\\.00');
});

test('two ticked expenses cannot be linked, and the bar says why', async ({ page }) => {
  await tickPair(page, { account: 'Savings', type: 'expense' });
  const link = page.getByRole('button', { name: 'Link as transfer' });
  await expect(link).toBeDisabled();
  await expect(link).toHaveAccessibleDescription('Pick one expense and one income');
  await expect(page.getByText('Pick one expense and one income')).toBeVisible();
});

test('a transfer is unlinked from its row actions after a confirmation', async ({ page }) => {
  await setUpTransfer(page);
  const confirm = page.getByRole('dialog', { name: 'Unlink this transfer?' });

  await rowAction(page, 'transfer Rainy day', 'Unlink');
  await expect(confirm).toContainText('each with its own amount, date and note');
  await page.keyboard.press('Escape');
  await expect(confirm).toBeHidden();
  await expect(page.getByRole('button', { name: 'More actions for transfer Rainy day' }).first()).toBeFocused();

  await rowAction(page, 'transfer Rainy day', 'Unlink');
  await confirm.getByRole('button', { name: 'Unlink transfer' }).click();
  await expect(confirm).toBeHidden();
  await expectUnlinked(page);
  await expectBalances(page, '70\\.00', '30\\.00');
});

test('a transfer is unlinked from its edit dialog', async ({ page }) => {
  await setUpTransfer(page);
  const dialog = await openDialog(
    page,
    page.getByRole('button', { name: 'Edit transfer Rainy day' }).first(),
    'Edit transfer',
  );
  const confirm = page.getByRole('dialog', { name: 'Unlink this transfer?' });
  const unlink = dialog.getByRole('button', { name: 'Unlink', exact: true });

  // Escape closes only the confirmation, and focus goes back to the button that opened it.
  await unlink.focus();
  await page.keyboard.press('Enter');
  await expect(confirm).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(confirm).toBeHidden();
  await expect(unlink).toBeFocused();

  await unlink.click();
  await confirm.getByRole('button', { name: 'Unlink transfer' }).click();
  await expect(confirm).toBeHidden();
  await expect(dialog).toBeHidden();
  await expectUnlinked(page);
});

test('a transfer trashed elsewhere cannot be unlinked, and the confirmation says why', async ({ page }) => {
  await setUpTransfer(page);
  const { items } = await api(page).get<{ items: { transferId: string }[] }>('/api/transactions');
  await api(page).send('POST', `/api/transfers/${items[0]!.transferId}/trash`);

  await rowAction(page, 'transfer Rainy day', 'Unlink');
  const confirm = page.getByRole('dialog', { name: 'Unlink this transfer?' });
  await confirm.getByRole('button', { name: 'Unlink transfer' }).click();
  await expect(confirm.getByRole('alert')).toContainText('restore it first');
});
