import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// The site is built with or without the demo (`PUBLIC_DEMO_ENABLED`), so `pnpm e2e` runs this file once per state.
const demoOn = process.env.PUBLIC_DEMO_ENABLED === 'true';
const demoUrl = 'https://app.money-tracker.online/demo';
const primary = /(^|\s)bg-primary(\s|$)/;

test.describe('demo off', () => {
  test.skip(demoOn, 'the site is built with the demo');

  test('nothing links to the demo and the hero secondary is Open the app', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('a[href*="/demo"]')).toHaveCount(0);
    await expect(page.getByText(/live demo|click around a real account/i)).toHaveCount(0);
    const hero = page.getByRole('region', { name: /know where your money goes/i });
    await expect(hero.getByRole('link', { name: 'Open the app' })).toHaveAttribute(
      'href',
      'https://app.money-tracker.online',
    );
  });
});

test.describe('demo on', () => {
  test.skip(!demoOn, 'the site is built without the demo');

  test('View live demo replaces Open the app in the hero and Try free stays the primary', async ({ page }) => {
    await page.goto('/');
    const hero = page.getByRole('region', { name: /know where your money goes/i });
    const demo = hero.getByRole('link', { name: 'View live demo' });
    await expect(demo).toHaveAttribute('href', demoUrl);
    await expect(demo).not.toHaveClass(primary);
    await expect(hero.getByRole('link', { name: 'Try free' })).toHaveClass(primary);
    await expect(hero.getByRole('link', { name: 'Open the app' })).toHaveCount(0);
  });

  test('the demo section says no signup and the reset, and links to the demo', async ({ page }) => {
    await page.goto('/');
    const section = page.getByRole('region', { name: 'Click around a real account' });
    await expect(section).toContainText(/no signup/i);
    await expect(section).toContainText('resets after 4 hours');
    const link = section.getByRole('link', { name: 'View live demo' });
    await expect(link).toHaveAttribute('href', demoUrl);
    await expect(link).toHaveClass(primary);
  });

  test('the footer Product column has Live demo', async ({ page }) => {
    await page.goto('/');
    const product = page.getByRole('contentinfo').getByRole('navigation', { name: 'Product' });
    await expect(product.getByRole('link', { name: 'Live demo' })).toHaveAttribute('href', demoUrl);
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
});
