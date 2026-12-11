import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { api, categoryIds, createAccount, createTransaction, setBaseCurrency, signUpByApi } from './api';
import { gotoHydrated } from './helpers';

const DEFAULT_ORDER = [
  'net-worth',
  'latest-transactions',
  'cash-flow',
  'expenses-structure',
  'categories-watchlist',
  'recurring',
  'budget',
  'goals',
  'credit-utilization',
  'fire',
  'balance-trend',
  'trackers',
  'assets-liabilities',
];

const VIEWPORTS = [
  { name: 'desktop', size: { width: 1280, height: 900 } },
  { name: 'phone', size: { width: 375, height: 812 } },
];

/** The widgets on the page, in DOM order, which is the order they show in. */
const shown = (page: Page) =>
  page.locator('[data-widget]').evaluateAll((els) => els.map((el) => el.getAttribute('data-widget')));
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Customize dashboard' });
const customize = (page: Page) => page.getByRole('button', { name: 'Customize' });
const rowTitles = (page: Page) => sheet(page).getByRole('list', { name: 'Widgets' }).getByRole('listitem');

const open = async (page: Page) => {
  await customize(page).click();
  await expect(sheet(page)).toBeVisible();
};

for (const viewport of VIEWPORTS) {
  test.describe(`Customize at ${viewport.name} width`, () => {
    test.use({ viewport: viewport.size });

    // A fresh user per test, because saving writes the user's preferences.
    test.beforeEach(async ({ page }) => {
      await signUpByApi(page);
      const client = api(page);
      await setBaseCurrency(client);
      const accountId = await createAccount(client, 'Wallet', '5000');
      const id = await categoryIds(client);
      await createTransaction(client, { accountId, amount: '90', categoryId: id['Food & drinks'] });
      await gotoHydrated(page, '/dashboard');
    });

    test('shows every widget in the default order on a first visit, and the sheet lists them all switched on', async ({
      page,
    }) => {
      expect(await shown(page)).toEqual(DEFAULT_ORDER);
      await open(page);
      await expect(rowTitles(page)).toHaveCount(13);
      for (const toggle of await sheet(page).getByRole('switch').all()) await expect(toggle).toBeChecked();
      await expect(sheet(page).getByRole('button', { name: 'Reset to default' })).toHaveCount(0);
    });

    test('turning Budget off and moving Cash flow to the top changes the grid, which survives a reload', async ({
      page,
    }) => {
      await open(page);
      await sheet(page).getByRole('switch', { name: 'Budget' }).click();
      await sheet(page).getByRole('button', { name: 'Move Cash flow up' }).click();
      await sheet(page).getByRole('button', { name: 'Move Cash flow up' }).click();
      // The grid stays as it is until Save.
      expect(await shown(page)).toEqual(DEFAULT_ORDER);
      await sheet(page).getByRole('button', { name: 'Save' }).click();
      await expect(sheet(page)).toBeHidden();

      const expected = ['cash-flow', ...DEFAULT_ORDER.filter((id) => id !== 'cash-flow' && id !== 'budget')];
      await expect.poll(() => shown(page)).toEqual(expected);
      await page.reload();
      await gotoHydrated(page, '/dashboard');
      expect(await shown(page)).toEqual(expected);

      await open(page);
      await expect(sheet(page).getByRole('switch', { name: 'Budget' })).not.toBeChecked();
      await expect(rowTitles(page).first()).toHaveText('Cash flow');
    });

    test('works with the keyboard alone, and Escape discards the draft and returns focus to Customize', async ({
      page,
    }) => {
      await page.getByRole('link', { name: 'Next month' }).focus();
      await page.keyboard.press('Tab');
      await expect(customize(page)).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(sheet(page)).toBeVisible();

      await sheet(page).getByRole('button', { name: 'Move Goals up' }).focus();
      await page.keyboard.press('Enter');
      await expect(sheet(page).getByRole('button', { name: 'Move Goals up' })).toBeFocused();
      await sheet(page).getByRole('switch', { name: 'Recurring' }).focus();
      await page.keyboard.press('Space');
      await expect(sheet(page).getByRole('switch', { name: 'Recurring' })).not.toBeChecked();
      await sheet(page).getByRole('button', { name: 'Save' }).focus();
      await page.keyboard.press('Enter');
      await expect(sheet(page)).toBeHidden();

      const saved = DEFAULT_ORDER.filter((id) => id !== 'recurring');
      saved.splice(saved.indexOf('goals') - 1, 2, 'goals', saved[saved.indexOf('goals') - 1]!);
      await expect.poll(() => shown(page)).toEqual(saved);

      // A second run: change something, then Escape.
      await customize(page).focus();
      await page.keyboard.press('Enter');
      await expect(sheet(page)).toBeVisible();
      await sheet(page).getByRole('switch', { name: 'Goals' }).focus();
      await page.keyboard.press('Space');
      await page.keyboard.press('Escape');
      await expect(sheet(page)).toBeHidden();
      await expect(customize(page)).toBeFocused();
      expect(await shown(page)).toEqual(saved);
    });

    test('Reset to default brings every widget back in the default order and the button goes away', async ({
      page,
    }) => {
      await open(page);
      await sheet(page).getByRole('switch', { name: 'Goals' }).click();
      await sheet(page).getByRole('button', { name: 'Move Balance trend up' }).click();
      await sheet(page).getByRole('button', { name: 'Save' }).click();
      await expect(sheet(page)).toBeHidden();
      await expect.poll(async () => (await shown(page)).length).toBe(12);

      await open(page);
      await sheet(page).getByRole('button', { name: 'Reset to default' }).click();
      await expect(sheet(page)).toBeHidden();
      await expect.poll(() => shown(page)).toEqual(DEFAULT_ORDER);

      await open(page);
      await expect(sheet(page).getByRole('button', { name: 'Reset to default' })).toHaveCount(0);
    });

    test('with every switch off Save is disabled and says why', async ({ page }) => {
      await open(page);
      for (const toggle of await sheet(page).getByRole('switch').all()) await toggle.click();
      await expect(sheet(page).getByRole('button', { name: 'Save' })).toBeDisabled();
      await expect(sheet(page)).toContainText('Turn on at least one widget to save.');
    });

    test('a failed save shows a message and keeps the sheet and its draft', async ({ page }) => {
      await page.route('**/api/settings/preferences', (route) =>
        route.request().method() === 'PATCH'
          ? route.fulfill({ status: 500, json: { error: 'internal_error' } })
          : route.fallback(),
      );
      await open(page);
      await sheet(page).getByRole('switch', { name: 'Budget' }).click();
      await sheet(page).getByRole('button', { name: 'Save' }).click();

      await expect(page.getByText('Could not save the dashboard layout. Try again.')).toBeVisible();
      await expect(sheet(page)).toBeVisible();
      await expect(sheet(page).getByRole('switch', { name: 'Budget' })).not.toBeChecked();
      await expect(sheet(page).getByRole('button', { name: 'Save' })).toBeEnabled();
      expect(await shown(page)).toEqual(DEFAULT_ORDER);
    });

    test('a stale stored layout shows Budget first, Goals hidden and no error', async ({ page }) => {
      await api(page).send('PATCH', '/api/settings/preferences', {
        dashboardLayout: { order: ['ghost', 'budget'], hidden: ['ghost', 'goals'] },
      });
      await gotoHydrated(page, '/dashboard');
      expect(await shown(page)).toEqual(['budget', ...DEFAULT_ORDER.filter((id) => id !== 'budget' && id !== 'goals')]);
      await expect(page.getByText(/could not|error/i)).toHaveCount(0);
      await open(page);
      await expect(sheet(page).getByRole('switch', { name: 'Goals' })).not.toBeChecked();
      await expect(rowTitles(page)).toHaveCount(13);
    });

    test('"Choose categories" shows once on the dashboard and never inside the sheet', async ({ page }) => {
      const choose = page.getByRole('button', { name: 'Choose categories' });
      await expect(choose).toHaveCount(1);
      await open(page);
      await expect(sheet(page).getByRole('button', { name: 'Choose categories' })).toHaveCount(0);
      await sheet(page).getByRole('switch', { name: 'Categories watchlist' }).click();
      await sheet(page).getByRole('button', { name: 'Save' }).click();
      await expect(sheet(page)).toBeHidden();
      await expect(choose).toHaveCount(0);
    });

    test('the sheet fits the screen, on the right from 768px and rising from the bottom below it', async ({ page }) => {
      await open(page);
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
      const box = (await sheet(page).boundingBox())!;
      const size = viewport.size;
      if (size.width >= 768) {
        expect(Math.round(box.x + box.width)).toBe(size.width);
        expect(box.height).toBeGreaterThanOrEqual(size.height - 1);
      } else {
        expect(Math.round(box.y + box.height)).toBe(size.height);
        expect(box.width).toBeGreaterThanOrEqual(size.width - 1);
      }
      const save = sheet(page).getByRole('button', { name: 'Save' });
      await expect(save).toBeInViewport({ ratio: 1 });
      const overflow = await page.evaluate(() => [
        document.documentElement.scrollWidth - document.documentElement.clientWidth,
        document.getElementById('main')!.scrollWidth - document.getElementById('main')!.clientWidth,
      ]);
      expect(overflow.every((px) => px <= 0)).toBe(true);
      const dialogOverflow = await sheet(page).evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(dialogOverflow).toBeLessThanOrEqual(0);
    });

    test('the open sheet has no WCAG 2.2 AA violations', async ({ page }) => {
      await open(page);
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')) }))).toEqual([]);
    });
  });
}
