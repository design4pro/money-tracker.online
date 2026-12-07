import { expect, test } from '@playwright/test';

// Runs after the other specs (playwright.config.ts), because it takes a page away from them.
test('a legal page with no published entry answers an uncached 503', async ({ page, request }) => {
  const publication = (action: 'publish' | 'unpublish') =>
    request.post(`/_emdash/api/content/legal/terms/${action}`, {
      headers: { Authorization: `Bearer ${process.env.E2E_EMDASH_TOKEN}`, 'X-EmDash-Request': '1' },
    });

  expect((await publication('unpublish')).ok()).toBe(true);
  try {
    const response = await page.goto('/terms');
    expect(response?.status()).toBe(503);
    expect(response?.headers()['cache-control']).toBe('no-store');
    await expect(page.getByRole('heading', { level: 1, name: 'This page is temporarily unavailable' })).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  } finally {
    expect((await publication('publish')).ok()).toBe(true);
  }
  expect((await request.get('/terms')).status()).toBe(200);
});
