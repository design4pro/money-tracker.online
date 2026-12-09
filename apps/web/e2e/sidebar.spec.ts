import { expect, test, type Page } from '@playwright/test';

import { api, createAccount, signUpByApi } from './api';
import { gotoHydrated, navigateTo, openDialog, watchHydration } from './helpers';

/** Adds an account of a type through the "Add account" dialog on the Accounts page and waits for its row. */
async function addTypedAccount(page: Page, name: string, type: string, openingBalance: string): Promise<void> {
  const dialog = await openDialog(page, page.getByRole('button', { name: 'Add account' }), 'Add account');
  await dialog.getByLabel('Name', { exact: true }).fill(name);
  await dialog.getByLabel('Account type').selectOption({ label: type });
  await dialog.getByLabel('Opening balance').fill(openingBalance);
  await dialog.getByRole('button', { name: 'Add account' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('row', { name: new RegExp(name) })).toBeVisible();
}

/**
 * Signs up and adds Wallet (Cash, 250), Main (Current account, 1000) and Card (Credit card, −300), all in USD,
 * through the API. The dialog that picks an account type is used in "Hide zero balances".
 */
async function signUpWithAccounts(page: Page): Promise<void> {
  await signUpByApi(page);
  const client = api(page);
  await createAccount(client, 'Wallet', '250', { category: 'cash' });
  await createAccount(client, 'Main', '1000', { category: 'current-account' });
  await createAccount(client, 'Card', '-300', { category: 'credit-card' });
}

test('the main navigation has five items and Planning opens its pages', async ({ page }) => {
  await signUpByApi(page);
  await gotoHydrated(page, '/accounts');
  const main = page.getByRole('navigation', { name: 'Main' });
  await expect(main.locator('[data-sidebar="menu-button"]')).toHaveText([
    'Dashboard',
    'Accounts',
    'Transactions',
    'Planning',
    'Analytics',
  ]);
  await expect(main.getByRole('button', { name: 'Planning' })).toHaveAttribute('aria-expanded', 'false');
  await expect(main.getByRole('link', { name: 'Goals' })).toBeHidden();

  await navigateTo(page, 'Goals');
  await expect(main.getByRole('link', { name: 'Goals' })).toHaveAttribute('aria-current', 'page');
  await expect(main.getByRole('link', { name: 'Budget' })).toBeVisible();
  await expect(main.getByRole('link', { name: 'Recurring' })).toBeVisible();

  // A fresh load of a Planning page opens Planning on the server already.
  await gotoHydrated(page, '/recurring');
  await expect(main.getByRole('button', { name: 'Planning' })).toHaveAttribute('aria-expanded', 'true');
  await expect(main.getByRole('link', { name: 'Recurring' })).toHaveAttribute('aria-current', 'page');
});

test('accounts are grouped by type with exact totals, and a closed group stays closed', async ({ page }) => {
  const hydration = watchHydration(page);
  await signUpWithAccounts(page);
  await gotoHydrated(page, '/dashboard');

  const accounts = page.getByRole('navigation', { name: 'Accounts' });
  const groups = accounts.getByRole('button', { name: /^(Cash|Current accounts|Credit cards)/ });
  await expect(groups).toHaveText([
    /^Cash.*USD.250\.00$/,
    /^Current accounts.*USD.1,000\.00$/,
    /^Credit cards−USD.300\.00$/,
  ]);
  await expect(accounts.getByRole('link', { name: /Wallet/ })).toContainText('250.00');

  const cash = accounts.getByRole('button', { name: /^Cash/ });
  await cash.click();
  await expect(cash).toHaveAttribute('aria-expanded', 'false');
  await expect(accounts.getByRole('link', { name: /Wallet/ })).toBeHidden();

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-hydrated', 'true');
  await expect(cash).toHaveAttribute('aria-expanded', 'false');
  await expect(accounts.getByRole('link', { name: /Wallet/ })).toBeHidden();
  // The closed state is in the server's HTML, so the group never flashes open.
  const html = await (await page.request.get('/dashboard')).text();
  const trigger = html.split('<button').find((chunk) => chunk.includes('title="Cash"'));
  expect(trigger).toContain('data-state="closed"');

  await cash.click();
  await expect(accounts.getByRole('link', { name: /Wallet/ })).toBeVisible();
  expect(hydration).toEqual([]);
});

test('on a filtered Transactions page the account row is the current page and Transactions its section', async ({
  page,
}) => {
  await signUpWithAccounts(page);
  await gotoHydrated(page, '/dashboard');
  // The logo leads to the dashboard but is not its navigation item.
  await expect(page.getByRole('link', { name: 'money-tracker.online' })).not.toHaveAttribute('aria-current');

  const main = page.getByRole('navigation', { name: 'Main' });
  const accounts = page.getByRole('navigation', { name: 'Accounts' });
  const transactions = main.getByRole('link', { name: 'Transactions' });
  await accounts.getByRole('link', { name: /Wallet/ }).click();
  await expect(page).toHaveURL(/accountId=/);
  // The page's own section nav is rendered before anything is counted, so the count below cannot pass early.
  const section = page.getByRole('navigation', { name: 'Transactions' });
  const sectionTransactions = section.getByRole('link', { name: 'Transactions' });
  await expect(sectionTransactions).toBeVisible();
  await expect(sectionTransactions).toHaveAttribute('aria-current', 'true');
  await expect(accounts.getByRole('link', { name: /Wallet/ })).toHaveAttribute('aria-current', 'page');
  await expect(accounts.getByRole('link', { name: /Wallet/ })).toHaveAttribute('data-active', 'true');
  await expect(transactions).toHaveAttribute('aria-current', 'true');
  await expect(transactions).toHaveAttribute('data-active', 'false');
  // One current page on screen; the bottom bar, hidden on desktop, keeps its own.
  await expect(page.locator('[aria-current="page"]:visible')).toHaveCount(1);
  await expect(page.getByRole('navigation', { name: 'Quick links' })).toBeHidden();

  // With its group closed the row is off screen, so Transactions takes the pill until the group opens again.
  const cash = accounts.getByRole('button', { name: /^Cash/ });
  await cash.click();
  await expect(transactions).toHaveAttribute('aria-current', 'page');
  await expect(transactions).toHaveAttribute('data-active', 'true');
  await expect(page.locator('[aria-current="page"]:visible')).toHaveCount(1);
  await cash.click();
  await expect(accounts.getByRole('link', { name: /Wallet/ })).toHaveAttribute('aria-current', 'page');
  await expect(transactions).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('[aria-current="page"]:visible')).toHaveCount(1);

  await transactions.click();
  await expect(page).not.toHaveURL(/accountId=/);
  await expect(sectionTransactions).toHaveAttribute('aria-current', 'page');
  await expect(transactions).toHaveAttribute('aria-current', 'page');
  await expect(transactions).toHaveAttribute('data-active', 'true');
  await expect(accounts.locator('[aria-current]')).toHaveCount(0);
});

test('the Accounts label collapses every group, and the server keeps them closed', async ({ page }) => {
  const hydration = watchHydration(page);
  await signUpWithAccounts(page);
  await gotoHydrated(page, '/dashboard');
  const accounts = page.getByRole('navigation', { name: 'Accounts' });
  const groups = accounts.getByRole('button', { name: /^(Cash|Current accounts|Credit cards)/ });

  await accounts.getByRole('button', { name: 'Accounts, collapse all groups' }).click();
  for (const group of await groups.all()) await expect(group).toHaveAttribute('aria-expanded', 'false');
  const expand = accounts.getByRole('button', { name: 'Accounts, expand all groups' });
  await expect(expand).toHaveAttribute('aria-expanded', 'false');

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-hydrated', 'true');
  for (const group of await groups.all()) await expect(group).toHaveAttribute('aria-expanded', 'false');
  await expand.click();
  for (const group of await groups.all()) await expect(group).toHaveAttribute('aria-expanded', 'true');
  await expect(accounts.getByRole('button', { name: 'Accounts, collapse all groups' })).toBeVisible();
  expect(hydration).toEqual([]);
});

test('the account menu opens with Enter, reaches "Sign out" by arrow and closes with Escape', async ({ page }) => {
  const email = await signUpByApi(page);
  await gotoHydrated(page, '/dashboard');
  const trigger = page
    .getByRole('navigation', { name: 'User' })
    .getByRole('button', { name: `${email}, account menu` });
  await expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
  await trigger.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await expect(menu).toContainText(email);
  // On desktop the "Sidebar width" choices come first, then "Sign out", the last item.
  await expect(menu.getByRole('menuitemradio', { name: /Narrow/ })).toBeFocused();
  const signOut = menu.getByRole('menuitem', { name: 'Sign out' });
  await page.keyboard.press('End');
  await expect(signOut).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(signOut).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
});

test.describe('with a coarse pointer', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 1280, height: 800 } });

  test('the logo link is at least 44px tall', async ({ page }) => {
    await signUpByApi(page);
    await gotoHydrated(page, '/dashboard');
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
    const box = await page.getByRole('link', { name: 'money-tracker.online' }).boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
  });

  test('in the icon rail the logo link is 44px square, like the rail buttons', async ({ page, context }) => {
    await signUpByApi(page);
    await context.addCookies([
      { name: 'mt_sidebar', value: encodeURIComponent('open:0'), url: test.info().project.use.baseURL! },
    ]);
    await gotoHydrated(page, '/dashboard');
    const box = await page.getByRole('link', { name: 'money-tracker.online' }).boundingBox();
    expect([box?.width, box?.height]).toEqual([44, 44]);
  });
});

test('group triggers toggle with Space and Enter', async ({ page }) => {
  await signUpWithAccounts(page);
  await gotoHydrated(page, '/dashboard');
  const trigger = page.getByRole('navigation', { name: 'Accounts' }).getByRole('button', { name: /^Current accounts/ });
  await trigger.focus();
  await page.keyboard.press('Space');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Enter');
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
});

test('without accounts the section invites to add one, and the link opens the dialog', async ({ page }) => {
  await signUpByApi(page);
  await gotoHydrated(page, '/accounts');
  await navigateTo(page, 'Dashboard');
  const accounts = page.getByRole('navigation', { name: 'Accounts' });
  await expect(accounts).toContainText('Your accounts show up here.');
  const link = accounts.getByRole('link', { name: 'Add an account' });
  await link.click();

  const dialog = page.getByRole('dialog', { name: 'Add account' });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/accounts$/);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/accounts$/);
  // Focus goes back to the link that opened the dialog.
  await expect(link).toBeFocused();
});

test('"Hide zero balances" hides zero accounts and says how many', async ({ page }) => {
  await signUpByApi(page);
  await gotoHydrated(page, '/accounts');
  await addTypedAccount(page, 'Wallet', 'Cash', '250');
  await addTypedAccount(page, 'Jar', 'Cash', '0');
  const accounts = page.getByRole('navigation', { name: 'Accounts' });
  await expect(accounts.getByRole('link', { name: /Jar/ })).toBeVisible();

  await accounts.getByRole('button', { name: 'Account list options' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Hide zero balances' }).click();
  await expect(accounts.getByRole('link', { name: /Jar/ })).toBeHidden();
  await expect(accounts.getByRole('link', { name: /Wallet/ })).toBeVisible();

  await accounts.getByRole('button', { name: 'Show 1 zero-balance account' }).click();
  await expect(accounts.getByRole('link', { name: /Jar/ })).toBeVisible();
  await expect(accounts.getByRole('button', { name: /zero-balance/ })).toBeHidden();
  // The button is gone; focus moves to the account it brought back.
  await expect(accounts.getByRole('link', { name: /Jar/ })).toBeFocused();
});

test('a collapsed sidebar and hidden zero balances survive a reload', async ({ page }) => {
  await signUpByApi(page);
  await createAccount(api(page), 'Wallet', '250', { category: 'cash' });
  await createAccount(api(page), 'Jar', '0', { category: 'cash' });
  await gotoHydrated(page, '/accounts');
  const hydration = watchHydration(page);
  const sidebar = page.locator('[data-slot=sidebar][data-state]');
  const accounts = page.getByRole('navigation', { name: 'Accounts' });

  await accounts.getByRole('button', { name: 'Account list options' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Hide zero balances' }).click();
  await expect(accounts.getByRole('link', { name: /Jar/ })).toBeHidden();
  await page.keyboard.press('ControlOrMeta+b');
  await expect(sidebar).toHaveAttribute('data-state', 'collapsed');

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-hydrated', 'true');
  await expect(sidebar).toHaveAttribute('data-state', 'collapsed');
  await page.keyboard.press('ControlOrMeta+b');
  await expect(sidebar).toHaveAttribute('data-state', 'expanded');
  await expect(accounts.getByRole('button', { name: 'Show 1 zero-balance account' })).toBeVisible();
  await expect(accounts.getByRole('link', { name: /Jar/ })).toBeHidden();
  expect(hydration).toEqual([]);
});

test('the phone sheet starts on its first item and gives focus back when it closes', async ({ page }) => {
  await signUpByApi(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await gotoHydrated(page, '/dashboard');
  const menu = page.getByRole('button', { name: 'Toggle Sidebar' });
  const sheet = page.getByRole('dialog', { name: 'Sidebar' });

  await menu.focus();
  await page.keyboard.press('Enter');
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('link', { name: 'money-tracker.online' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(menu).toBeFocused();

  // With a tooltip showing, one Escape still closes the sheet.
  await menu.click();
  await sheet.getByRole('button', { name: 'Account list options' }).focus();
  await expect(page.locator('[data-slot=tooltip-content]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(menu).toBeFocused();
});

test('in the phone sheet the first Escape closes the account menu and the second the sheet', async ({ page }) => {
  const email = await signUpByApi(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await gotoHydrated(page, '/dashboard');
  const menuButton = page.getByRole('button', { name: 'Toggle Sidebar' });
  const sheet = page.getByRole('dialog', { name: 'Sidebar' });
  await menuButton.click();
  await expect(sheet).toBeVisible();

  const trigger = sheet
    .getByRole('navigation', { name: 'User' })
    .getByRole('button', { name: `${email}, account menu` });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem', { name: 'Sign out' })).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(sheet).toBeVisible();
  await expect(trigger).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(menuButton).toBeFocused();
});

test('on a phone the bottom bar reaches every page', async ({ page }) => {
  await signUpWithAccounts(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await gotoHydrated(page, '/dashboard');

  const quick = page.getByRole('navigation', { name: 'Quick links' });
  // Each label has an invisible bold copy that reserves its width; innerText leaves it out.
  await expect(quick.getByRole('link')).toHaveText(['Dashboard', 'Accounts', 'Transactions', 'Planning', 'Analytics'], {
    useInnerText: true,
  });
  await quick.getByRole('link', { name: 'Planning' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Budget' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Planning' }).getByRole('link', { name: 'Goals' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Goals' })).toBeVisible();
  await expect(quick.getByRole('link', { name: 'Planning' })).toHaveAttribute('aria-current', 'true');
});

test('on a phone the sheet reaches every account and closes after each step', async ({ page }) => {
  await signUpWithAccounts(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await gotoHydrated(page, '/goals');

  const menu = page.getByRole('button', { name: 'Toggle Sidebar' });
  const accounts = page.getByRole('navigation', { name: 'Accounts' });
  await menu.click();
  await accounts.getByRole('button', { name: /^Cash/ }).click();
  await accounts.getByRole('link', { name: /Main/ }).click();
  await expect(page).toHaveURL(/accountId=/);
  await expect(accounts).toBeHidden();

  // Another account keeps the pathname and changes only the search; the sheet closes all the same.
  const url = page.url();
  await menu.click();
  await accounts.getByRole('link', { name: /Card/ }).click();
  await expect(page).not.toHaveURL(url);
  await expect(accounts).toBeHidden();

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('at 320px the bottom bar and the Settings navigation do not scroll sideways', async ({ page }) => {
  await signUpByApi(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await gotoHydrated(page, '/settings/tags');
  await expect(page.getByRole('heading', { level: 1, name: 'Tags' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
