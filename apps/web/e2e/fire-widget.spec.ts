import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Cookie } from '@playwright/test';

import { api, createAccount, createTransaction, setBaseCurrency, sharedUser, signUpByApi } from './api';
import { gotoHydrated } from './helpers';

// The tests only read the data, so one user per worker, seeded through the API, serves them all.
let auth: Cookie[] = [];

/** The 10th of the month `ago` months before the current one, as `YYYY-MM-DD` (UTC). */
function monthsAgo(ago: number, day = 10): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - ago, day)).toISOString().slice(0, 10);
}

/**
 * USD as the base currency and a Wallet of 100,000. The last 4 complete months each have an income of 3,000 and an
 * expense of 2,000: spending 24,000 a year, saving 1,000 a month, a regular FIRE number of 600,000.
 */
test.beforeAll(async ({ browser }) => {
  ({ cookies: auth } = await sharedUser(browser, async (client) => {
    await setBaseCurrency(client);
    const wallet = await createAccount(client, 'Wallet', '100000');
    for (let ago = 1; ago <= 4; ago++) {
      await createTransaction(client, { accountId: wallet, amount: '3000', type: 'income', day: monthsAgo(ago) });
      await createTransaction(client, { accountId: wallet, amount: '2000', day: monthsAgo(ago, 11) });
    }
  }));
});

test.beforeEach(async ({ context }) => {
  await context.addCookies(auth);
});

test('shows the ring, Saved equal to the Net worth widget and the figures behind it', async ({ page }) => {
  await gotoHydrated(page, '/dashboard');
  const fire = page.getByRole('region', { name: 'FIRE progress' });
  const worth = page.getByRole('region', { name: 'Net worth', exact: true });
  await expect(worth).toContainText('USD 104,000.00');
  await expect(fire.getByRole('img', { name: /^FIRE progress: 17\.3% of the FIRE number$/ })).toBeVisible();
  const table = fire.getByRole('table', { name: 'FIRE figures' });
  await expect(table.getByRole('row', { name: /Saved/ })).toContainText('USD 104,000.00');
  await expect(table.getByRole('row', { name: /Regular FIRE number/ })).toContainText('USD 600,000.00');
  await expect(table.getByRole('row', { name: /Annual spending/ })).toContainText('Average of 4 months × 12');
  await expect(table.getByRole('row', { name: /Monthly saving/ })).toContainText('USD 1,000.00');
  await expect(table.getByRole('row', { name: /Time to FIRE/ })).toContainText(/yr .* mo · \w{3} \d{4}/);
  await expect(table.getByRole('row', { name: /Next milestone/ })).toContainText(/%/);
});

test('hiding amounts hides the ring, the percentage, the time to FIRE and the milestone', async ({ page }) => {
  await gotoHydrated(page, '/dashboard');
  await page.getByRole('button', { name: 'Hide amounts' }).click();
  const fire = page.getByRole('region', { name: 'FIRE progress' });
  await expect(fire.getByRole('img', { name: 'FIRE progress hidden' })).toBeVisible();
  await expect(fire).not.toContainText('17.3%');
  await expect(fire).not.toContainText('104,000');
  await expect(fire.getByRole('row', { name: /Time to FIRE/ })).not.toContainText(/yr|\d{4}/);
  await expect(fire.getByRole('row', { name: /Next milestone/ })).not.toContainText('%');
  await expect(fire.getByRole('row', { name: /Time to FIRE/ })).toContainText('hidden');
  await expect(fire.getByRole('row', { name: /Next milestone/ })).toContainText('hidden');
  await expect(fire.getByRole('row')).toHaveCount(7);
});

test('shows the empty state with a link to Accounts for a user with nothing to measure', async ({ page, context }) => {
  await context.clearCookies();
  await signUpByApi(context);
  const client = api(context);
  await setBaseCurrency(client);
  await createAccount(client, 'Empty', '0');
  await gotoHydrated(page, '/dashboard');
  const fire = page.getByRole('region', { name: 'FIRE progress' });
  await expect(fire.getByRole('link', { name: 'Open Accounts' })).toHaveAttribute('href', '/accounts');
});

for (const scheme of ['light', 'dark'] as const) {
  for (const width of [375, 1280]) {
    test(`has no axe violations and no sideways scroll at ${width}px in ${scheme} mode`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });
      await gotoHydrated(page, '/dashboard');
      const fire = page.getByRole('region', { name: 'FIRE progress' });
      await fire.scrollIntoViewIfNeeded();
      await expect(fire.getByRole('table', { name: 'FIRE figures' })).toBeVisible();
      const { violations } = await new AxeBuilder({ page })
        .include('[data-widget="fire"]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(violations.map((v) => v.id)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await fire.screenshot({ path: test.info().outputPath(`fire-${width}-${scheme}.png`) });
    });
  }
}

test('the ring takes no Tab focus', async ({ page }) => {
  await gotoHydrated(page, '/dashboard');
  const chart = page.getByRole('region', { name: 'FIRE progress' }).locator('[role="img"][data-slot="chart"]');
  await expect(chart).toBeVisible();
  const stops = await chart.evaluate(
    (element) =>
      [element, ...element.querySelectorAll('*')].filter((node) => (node as HTMLElement).tabIndex >= 0).length,
  );
  expect(stops).toBe(0);
});

test('the Assumptions sheet changes the FIRE number, which survives a reload, and Reset restores 4%', async ({
  page,
  context,
}) => {
  // This test writes the preference, so it has a user of its own.
  await context.clearCookies();
  await signUpByApi(context);
  const client = api(context);
  await setBaseCurrency(client);
  const wallet = await createAccount(client, 'Wallet', '100000');
  for (let ago = 1; ago <= 4; ago++) {
    await createTransaction(client, { accountId: wallet, amount: '3000', type: 'income', day: monthsAgo(ago) });
    await createTransaction(client, { accountId: wallet, amount: '2000', day: monthsAgo(ago, 11) });
  }

  await gotoHydrated(page, '/dashboard');
  const fire = page.getByRole('region', { name: 'FIRE progress' });
  const target = fire.getByRole('row', { name: /Regular FIRE number/ });
  await expect(target).toContainText('USD 600,000.00');

  const trigger = fire.getByRole('button', { name: 'Assumptions' });
  await trigger.click();
  const sheet = page.getByRole('dialog', { name: 'FIRE assumptions' });
  await sheet.getByLabel('Withdrawal rate (%)').fill('5');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toBeHidden();
  await expect(target).toContainText('USD 480,000.00');
  await expect(target).toContainText('At 5% withdrawal');

  await gotoHydrated(page, '/dashboard');
  await expect(fire.getByRole('row', { name: /Regular FIRE number/ })).toContainText('USD 480,000.00');

  await fire.getByRole('button', { name: 'Assumptions' }).click();
  await sheet.getByRole('button', { name: 'Reset to default' }).click();
  await expect(sheet).toBeHidden();
  await expect(fire.getByRole('row', { name: /Regular FIRE number/ })).toContainText('USD 600,000.00');
});

test('the Assumptions sheet works with the keyboard alone and has no axe violations', async ({ page }) => {
  await gotoHydrated(page, '/dashboard');
  const trigger = page.getByRole('region', { name: 'FIRE progress' }).getByRole('button', { name: 'Assumptions' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const sheet = page.getByRole('dialog', { name: 'FIRE assumptions' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByLabel('Withdrawal rate (%)')).toBeVisible();
  const results = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
  expect(results.violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(trigger).toBeFocused();
});
