import { expect, test, type Page } from '@playwright/test';

import { addAccount, navigateTo, openDialog, rowAction, signUp } from './helpers';

/** Signs up, adds Wallet (100) and Savings (0), and moves 30 from Wallet to Savings with the note (default "Rainy day"). */
async function setUpTransfer(page: Page, note = 'Rainy day') {
  await signUp(page);
  await addAccount(page, 'Wallet', '100');
  await addAccount(page, 'Savings', '0');

  await navigateTo(page, 'Transactions');
  const dialog = await openDialog(
    page,
    page.getByRole('button', { name: 'Transfer', exact: true }),
    'Transfer between accounts',
  );
  await expect(dialog.getByLabel('From account')).toBeFocused();
  await dialog.getByLabel('From account').selectOption({ label: 'Wallet (USD)' });
  await dialog.getByLabel('To account').selectOption({ label: 'Savings (USD)' });
  await dialog.getByLabel('Amount sent').fill('30');
  if (note) await dialog.getByLabel('Transfer note').fill(note);
  await dialog.getByRole('button', { name: 'Transfer', exact: true }).click();
  await expect(dialog).toBeHidden();
}

async function expectBalances(page: Page, wallet: string, savings: string) {
  await navigateTo(page, 'Accounts');
  await expect(page.getByRole('row', { name: new RegExp(`Wallet.*USD\\s${wallet}`) })).toBeVisible();
  await expect(page.getByRole('row', { name: new RegExp(`Savings.*USD\\s${savings}`) })).toBeVisible();
}

test('a transfer moves money between accounts and is trashed and restored as a pair', async ({ page }) => {
  await setUpTransfer(page);

  // Each leg shows the "Transfer" label, its own account and a signed amount: out of Wallet, into Savings.
  await expect(page.getByRole('row', { name: /Transfer Rainy day Wallet −USD\s30\.00/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Transfer Rainy day Savings \+USD\s30\.00/ })).toBeVisible();
  // A transfer leg can be edited, but has no bulk checkbox: its legs only change together.
  await expect(page.getByRole('button', { name: 'Edit transfer Rainy day' })).toHaveCount(2);
  await expect(page.getByRole('checkbox', { name: /Select transaction Rainy day/ })).toHaveCount(0);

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
