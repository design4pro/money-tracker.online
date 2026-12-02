import { expect, type Locator, type Page } from '@playwright/test';

export const PASSWORD = 'correct horse battery';

/** Each test gets its own user, so tests are independent and can run in parallel against one database. */
export function uniqueEmail(): string {
  return `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

/**
 * Switches the login form to sign-up. The page is server-rendered, so a click before hydration is lost;
 * retrying until the extra field appears waits for the handler without a fixed sleep.
 */
export async function openSignUp(page: Page): Promise<void> {
  await expect(async () => {
    await page.getByRole('button', { name: 'No account yet? Create one' }).click();
    await expect(page.getByLabel('Name')).toBeVisible({ timeout: 1_000 });
  }).toPass();
}

/** Opens a page and waits until React has hydrated it, so typed input and submits reach the handlers. */
export async function gotoHydrated(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page.locator('html')).toHaveAttribute('data-hydrated', 'true');
}

export async function signUp(page: Page, email = uniqueEmail()): Promise<string> {
  await page.goto('/login');
  await openSignUp(page);
  await page.getByLabel('Name').fill('E2E User');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/accounts$/);
  // The URL changes before the new page renders; wait for it so input is not typed into the login form.
  await expect(page.getByRole('heading', { name: 'Accounts' })).toBeVisible();
  return email;
}

/**
 * Follows a main-navigation link and waits for the new page's heading. A client-side navigation keeps showing the
 * old page until its loader finishes, so typing right after the click could land in the old page's form.
 */
export async function navigateTo(
  page: Page,
  name:
    | 'Dashboard'
    | 'Accounts'
    | 'Transactions'
    | 'Categories'
    | 'Tags'
    | 'Payees'
    | 'Budget'
    | 'Goals'
    | 'Recurring'
    | 'Import and export'
    | 'Settings',
) {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

/**
 * Opens the action menu of a table row ("account Wallet", "transaction Coffee") and picks one of its items.
 * The list is server-rendered and reloads after every change, which closes an open menu; the whole sequence is
 * retried until the item has been picked.
 */
export async function rowAction(page: Page, row: string, action: string): Promise<void> {
  await expect(async () => {
    await page
      .getByRole('button', { name: `Actions for ${row}` })
      .first()
      .click({ timeout: 2_000 });
    await page.getByRole('menuitem', { name: action, exact: true }).click({ timeout: 2_000 });
  }).toPass();
}

/** Opens the "New transaction" dialog from the header and returns it, so fields are filled within the dialog. */
export async function openNewTransaction(page: Page): Promise<Locator> {
  const dialog = page.getByRole('dialog', { name: 'New transaction' });
  await expect(async () => {
    await page.getByRole('button', { name: 'New transaction' }).click({ timeout: 2_000 });
    await expect(dialog).toBeVisible({ timeout: 1_000 });
  }).toPass();
  return dialog;
}

/** Submits the open "New transaction" dialog and waits for it to close. */
export async function submitTransaction(dialog: Locator): Promise<void> {
  await dialog.getByRole('button', { name: 'Add transaction' }).click();
  await expect(dialog).toBeHidden();
}
