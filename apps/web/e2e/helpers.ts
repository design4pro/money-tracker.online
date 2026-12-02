import { expect, type APIRequestContext, type Page } from '@playwright/test';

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

export async function signUp(page: Page, email = uniqueEmail()): Promise<string> {
  await page.goto('/login');
  await openSignUp(page);
  await page.getByLabel('Name').fill('E2E User');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/accounts$/);
  return email;
}

/** The API checks the origin of state-changing requests; the app's own origin is a trusted one. */
export async function api<T = any>(
  request: APIRequestContext,
  method: 'POST' | 'PATCH',
  path: string,
  data: unknown,
): Promise<T> {
  const res = await request.fetch(path, { method, data, headers: { origin: 'http://localhost:5173' } });
  expect(res.ok(), `${method} ${path}: ${res.status()} ${await res.text()}`).toBe(true);
  return res.json();
}
