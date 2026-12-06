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

test('hero offers Try free as the orange primary and no MCP claim', async ({ page, request }) => {
  await page.goto('/');
  const hero = page.getByRole('region', { name: /know where your money goes/i });
  await expect(hero.getByRole('link', { name: 'Try free' })).toHaveAttribute(
    'href',
    'https://app.money-tracker.online/login?mode=sign-up',
  );
  await expect(hero.getByRole('link', { name: 'Open the app' })).toBeVisible();
  await expect(page.getByRole('banner').getByRole('link', { name: 'Open the app' })).toBeVisible();
  await expect(hero.getByRole('link', { name: 'Deploy to Cloudflare' })).toHaveCount(0);
  await expect(hero.getByText(/MCP/)).toHaveCount(0);
  const html = await (await request.get('/')).text();
  expect(html).toMatch(/<meta name="description" content="(?![^"]*MCP)[^"]+"/);
});

test('final call to action repeats Try free and links to GitHub', async ({ page }) => {
  await page.goto('/');
  const cta = page.getByRole('region', { name: 'Start tracking today.' });
  await expect(cta.getByRole('link', { name: 'Try free' })).toHaveAttribute(
    'href',
    'https://app.money-tracker.online/login?mode=sign-up',
  );
  await expect(cta.getByRole('link', { name: 'View on GitHub' })).toBeVisible();
});

test('footer groups links into Product, Resources and Source', async ({ page }) => {
  await page.goto('/');
  const footer = page.getByRole('contentinfo');
  for (const name of ['Product', 'Resources', 'Source']) {
    await expect(footer.getByRole('heading', { name, exact: true })).toBeVisible();
  }
  for (const name of ['Features', 'Open the app', 'Docs', 'GitHub', 'Deploy to Cloudflare', 'Source code']) {
    await expect(footer.getByRole('link', { name, exact: true })).toBeVisible();
  }
  await expect(footer.getByRole('link', { name: /AGPL-3\.0/ })).toBeVisible();
  await expect(footer.getByRole('link', { name: /privacy|terms/i })).toHaveCount(0);
});

test('only one orange primary button per section', async ({ page }) => {
  await page.goto('/');
  const counts = await page
    .locator('main > section')
    .evaluateAll((sections) =>
      sections.map((section) => section.querySelectorAll('a.bg-primary, button.bg-primary').length),
    );
  for (const count of counts) expect(count).toBeLessThanOrEqual(1);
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
