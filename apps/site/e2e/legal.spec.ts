import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const pages = [
  { path: '/privacy', title: 'Privacy Policy' },
  { path: '/terms', title: 'Terms of Service' },
] as const;

for (const { path, title } of pages) {
  test.describe(title, () => {
    test('is reached from the footer of the home page', async ({ page }) => {
      await page.goto('/');
      await page.getByRole('contentinfo').getByRole('link', { name: title }).click();
      await expect(page).toHaveURL(new RegExp(`${path}/?$`));
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
      await expect(page).toHaveTitle(`${title} | money-tracker.online`);
    });

    test('publishes only the privacy contact address and names the operator', async ({ page }) => {
      await page.goto(path);
      const main = page.getByRole('main');
      await expect(main).toContainText('DESIGN4PRO');
      await expect(main).toContainText('[REGISTERED COMPANY NAME]');
      await expect(main.getByRole('link', { name: 'privacy@money-tracker.online' }).first()).toHaveAttribute(
        'href',
        'mailto:privacy@money-tracker.online',
      );
      const addresses = (await main.innerText()).match(/[\w.+-]+@[\w-]+\.[\w.-]*\w/g) ?? [];
      expect(new Set(addresses)).toEqual(new Set(['privacy@money-tracker.online']));
    });

    for (const scheme of ['light', 'dark'] as const) {
      test(`has no WCAG 2.2 AA violations (${scheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.goto(path);
        const { violations } = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
          .analyze();
        expect(violations).toEqual([]);
      });
    }

    test('reflows at 320 px without horizontal scroll', async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 800 });
      await page.goto(path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });

    test('footer section links lead back to the home page', async ({ page }) => {
      await page.goto(path);
      await page.getByRole('contentinfo').getByRole('link', { name: 'FAQ', exact: true }).click();
      await expect(page).toHaveURL(/\/#faq$/);
      await expect(page.getByRole('heading', { name: 'Questions, answered.' })).toBeVisible();
    });
  });
}

// The periods and cookie names are the ones in the code: DEMO_LIFETIME_MS, TRASH_RETENTION_DAYS, mt_sidebar.
test('the privacy policy states the demo expiry, the trash period and each cookie', async ({ page }) => {
  await page.goto('/privacy');
  const main = page.getByRole('main');
  await expect(main).toContainText('4 hours');
  await expect(main).toContainText('30 days');
  for (const name of ['better-auth.session_token', 'better-auth.state', 'mt_sidebar', 'sidebar_state']) {
    await expect(main.getByRole('listitem').filter({ hasText: name })).toBeVisible();
  }
  await expect(main).toContainText('Prezes Urzędu Ochrony Danych Osobowych');
});

test('the terms name Polish law and keep consumer protections', async ({ page }) => {
  await page.goto('/terms');
  const main = page.getByRole('main');
  await expect(main).toContainText('governed by the law of Poland');
  await expect(main).toContainText('mandatory');
  await expect(main).toContainText('AGPL-3.0');
});

// Ledger and sign-in rows are in the one D1 database, and deleting asks for the typed email address only.
test('the home page FAQ states where data is stored and how an account is deleted', async ({ page }) => {
  await page.goto('/');
  const answer = (question: string) => page.locator('details').filter({ hasText: question });
  await expect(answer('Where does my data live?')).toContainText('in one Cloudflare D1 database');
  await expect(answer('Where does my data live?')).toContainText('one at a time');
  await expect(answer('How do I delete my account?')).toContainText('type your email address to confirm');
  await expect(answer('How do I delete my account?')).toContainText('from the live database at once');
});

// The privacy policy says the website's code sets no cookies and stores nothing in the browser.
test('the website sets no cookies and writes no browser storage', async ({ page, context }) => {
  for (const path of ['/', '/privacy', '/terms']) await page.goto(path);
  expect(await context.cookies()).toEqual([]);
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
});
