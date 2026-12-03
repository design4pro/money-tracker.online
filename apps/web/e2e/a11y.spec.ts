import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { addAccount, addTransaction, gotoHydrated, openNewTransaction, signUp, uniqueEmail } from './helpers';

/** Runs axe against WCAG 2.2 AA (contrast included) and expects no violations. */
async function expectNoViolations(page: Page, label: string): Promise<void> {
  // A dialog fades in; axe would measure contrast against the half-transparent frame. Endless animations are skipped.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished),
    ),
  );
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')) })),
    label,
  ).toEqual([]);
}

/**
 * axe skips SVG text, so chart axis labels are checked here: every tick label must take the muted text colour
 * (`text-muted-foreground`, 4.5:1 on every surface per tokens.test.ts), not the colour Recharts writes inline.
 */
async function expectMutedChartTicks(page: Page): Promise<void> {
  const ticks = page.locator('.recharts-cartesian-axis-tick-value');
  await expect(ticks.first()).toBeVisible();
  // Any text in the muted colour gives the reference value in the current mode.
  const muted = await page
    .locator('main .text-muted-foreground')
    .first()
    .evaluate((element) => getComputedStyle(element).color);
  const fills = await ticks.evaluateAll((elements) => elements.map((element) => getComputedStyle(element).fill));
  expect(new Set(fills)).toEqual(new Set([muted]));
}

/**
 * Charts are pictures (`role="img"`) whose figures sit in the table or legend beside them, so nothing inside a
 * chart may be a Tab stop: Recharts' accessibility layer and the pie's root layer would add ones with no visible
 * focus and no name.
 */
async function expectChartsOutOfTabOrder(page: Page): Promise<void> {
  const charts = page.locator('[role="img"][data-slot="chart"]');
  await expect(charts).toHaveCount(2);
  const tabStops = await charts.evaluateAll((elements) =>
    elements.flatMap((chart) =>
      [chart, ...chart.querySelectorAll('*')]
        .filter((element) => element instanceof HTMLElement || element instanceof SVGElement)
        .filter((element) => (element as HTMLElement | SVGElement).tabIndex >= 0)
        .map((element) => `${element.tagName.toLowerCase()}.${element.getAttribute('class') ?? ''}`),
    ),
  );
  expect(tabStops).toEqual([]);
}

/** Opens a page and waits for its level-1 heading, so axe sees the loaded page rather than the progress state. */
async function open(page: Page, path: string, heading: string): Promise<void> {
  await gotoHydrated(page, path);
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
}

const viewports = [
  { name: 'desktop', size: { width: 1280, height: 900 } },
  { name: 'phone', size: { width: 375, height: 812 } },
] as const;

for (const viewport of viewports) {
  test.describe(`axe at ${viewport.name} width`, () => {
    test.use({ viewport: viewport.size });

    for (const scheme of ['light', 'dark'] as const) {
      test(`login, empty and error states have no WCAG 2.2 AA violations (${scheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await gotoHydrated(page, '/login');
        await expectNoViolations(page, 'login');

        await page.getByLabel('Email').fill(uniqueEmail());
        await page.getByLabel('Password').fill('not the password');
        await page.getByRole('button', { name: 'Sign in' }).click();
        await expect(page.getByRole('alert')).toBeVisible();
        await expectNoViolations(page, 'login with an error');
      });

      test(`app pages and the New transaction dialog have no WCAG 2.2 AA violations (${scheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await signUp(page);
        await open(page, '/dashboard', 'Dashboard');
        await expectNoViolations(page, 'empty dashboard');

        // A base currency lets the dashboard draw its charts, so axe and the tick check see them.
        await open(page, '/settings', 'Settings');
        await page.getByLabel('Currency').selectOption({ label: 'USD - US Dollar' });
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await expect(page.getByRole('status')).toHaveText('Saved.');

        await open(page, '/accounts', 'Accounts');
        await addAccount(page, 'Wallet', '1000');
        await addTransaction(page, { amount: '40', category: 'Food & drinks' });
        await addTransaction(page, { type: 'Income', amount: '300' });

        await open(page, '/dashboard', 'Dashboard');
        await expectNoViolations(page, 'dashboard');
        await expectMutedChartTicks(page);
        await expectChartsOutOfTabOrder(page);
        await open(page, '/transactions', 'Transactions');
        await expectNoViolations(page, 'transactions');
        await open(page, '/accounts', 'Accounts');
        await expectNoViolations(page, 'accounts');
        await open(page, '/settings/categories', 'Categories');
        await expectNoViolations(page, 'settings categories');
        await open(page, '/goals', 'Goals');
        await expectNoViolations(page, 'goals with the Planning navigation');
        await open(page, '/analytics', 'Analytics');
        await expectNoViolations(page, 'analytics');
        await expectChartsOutOfTabOrder(page);

        if (viewport.name === 'phone') {
          await page.getByRole('button', { name: 'Toggle Sidebar' }).click();
          await expect(page.getByRole('navigation', { name: 'Accounts' })).toBeVisible();
          await expectNoViolations(page, 'sidebar sheet');
          await page.keyboard.press('Escape');
          await expect(page.getByRole('navigation', { name: 'Accounts' })).toBeHidden();
          await open(page, '/accounts', 'Accounts');
        }

        await openNewTransaction(page);
        await expectNoViolations(page, 'New transaction dialog');
      });
    }
  });
}
