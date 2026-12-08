import { expect, test, type Locator } from '@playwright/test';

const demoOn = process.env.PUBLIC_DEMO_ENABLED === 'true';

const app = 'https://app.money-tracker.online';
const repository = 'https://github.com/design4pro/money-tracker.online';
const docs = `${repository}#readme`;
const deploy = `https://deploy.workers.cloudflare.com/?url=${repository}`;

const header = [
  ['GitHub', repository],
  ['Docs', docs],
  ['Open the app', app],
];

const footer: Record<string, string[][]> = {
  Product: [
    ['Features', '/#features'],
    ['FAQ', '/#faq'],
    ['Open the app', app],
    ...(demoOn ? [['Live demo', `${app}/demo`]] : []),
  ],
  Resources: [
    ['Docs', docs],
    ['GitHub', repository],
    ['Deploy to Cloudflare', deploy],
  ],
  Source: [
    ['Source code', repository],
    ['License AGPL-3.0', `${repository}/blob/main/LICENSE`],
  ],
  Legal: [
    ['Privacy Policy', '/privacy'],
    ['Terms of Service', '/terms'],
  ],
};

const pairs = (links: Locator) =>
  links.evaluateAll((all) => all.map((a) => [a.textContent?.trim(), a.getAttribute('href')]));

for (const path of ['/', '/privacy', '/terms']) {
  test(`${path} shows the header and footer links of the starting content`, async ({ page }) => {
    await page.goto(path);

    expect(await pairs(page.getByRole('banner').getByRole('navigation', { name: 'Main' }).getByRole('link'))).toEqual(
      header,
    );
    const columns = page.getByRole('contentinfo').getByRole('navigation');
    await expect(columns).toHaveCount(4);
    for (const [title, links] of Object.entries(footer)) {
      const column = page.getByRole('contentinfo').getByRole('navigation', { name: title, exact: true });
      await expect(column.getByRole('heading', { name: title, exact: true })).toBeVisible();
      expect(await pairs(column.getByRole('link'))).toEqual(links);
    }
  });
}
