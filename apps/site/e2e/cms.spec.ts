import { expect, test } from '@playwright/test';

const legal = ['/privacy', '/terms'];

for (const path of ['/', ...legal]) {
  test(`${path} sets no cookie for an anonymous visitor`, async ({ request }) => {
    const response = await request.get(path);
    expect(response.status()).toBe(200);
    expect(response.headersArray().filter(({ name }) => name.toLowerCase() === 'set-cookie')).toEqual([]);
  });
}

for (const path of ['/', ...legal]) {
  test(`${path} asks search engines not to index it before Go live`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    for (const name of ['link[rel="canonical"]', 'meta[name="description"]', 'meta[property="og:title"]']) {
      await expect(page.locator(name)).toHaveCount(1);
    }
  });
}

for (const path of legal) {
  test(`${path} shows its placeholders as written`, async ({ page }) => {
    await page.goto(path);
    const text = await page.getByRole('main').innerText();
    expect(text).toContain('Last updated: [EFFECTIVE DATE]');
    expect(text).not.toContain('\\');
  });
}

test('the privacy policy keeps its table', async ({ page }) => {
  await page.goto('/privacy');
  const table = page.getByRole('main').getByRole('table');
  await expect(table.getByRole('columnheader')).toHaveText(['Purpose', 'Data', 'Legal basis (GDPR Article 6(1))']);
  await expect(table.getByRole('row')).toHaveCount(6);
});
