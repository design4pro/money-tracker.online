import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('home page has the key content and links', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  for (const name of ['Multi-currency', 'Budgets', 'Goals', 'Recurring payments']) {
    await expect(page.getByRole('heading', { level: 3, name })).toBeVisible();
  }
  await expect(page.getByRole('link', { name: 'Deploy to Cloudflare' }).first()).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'Open the app' })).toHaveAttribute(
    'href',
    'https://app.money-tracker.online',
  );
  await expect(page.getByRole('link', { name: 'Source code' })).toBeVisible();
  // Out of product scope, so never advertised.
  await expect(page.getByText(/invest|venture/i)).toHaveCount(0);
});

test('skip link moves focus to the main content', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#main$/);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`has no WCAG 2.2 AA violations (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/');
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(violations).toEqual([]);
  });
}

test('reflows at 320 px without horizontal scroll', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
