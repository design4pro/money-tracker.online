import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

// Runs after the other specs (playwright.config.ts), because it changes the content they read.
test.describe.configure({ mode: 'serial' });

const repository = 'https://github.com/design4pro/money-tracker.online';
const headers = () => ({ Authorization: `Bearer ${process.env.E2E_EMDASH_TOKEN}`, 'X-EmDash-Request': '1' });

async function publication(request: APIRequestContext, entry: string, action: 'publish' | 'unpublish') {
  const response = await request.post(`/_emdash/api/content/${entry}/${action}`, { headers: headers() });
  expect(response.ok()).toBe(true);
}

/** Saves some fields of the header and footer entry and publishes them. */
async function setWords(request: APIRequestContext, data: Record<string, string>) {
  const response = await request.put('/_emdash/api/content/settings/site', { headers: headers(), data: { data } });
  expect(response.ok(), await response.text()).toBe(true);
  await publication(request, 'settings/site', 'publish');
}

async function expectUnavailable(page: Page, path: string) {
  const response = await page.goto(path);
  expect(response?.status()).toBe(503);
  expect(response?.headers()['cache-control']).toBe('no-store');
  await expect(page.getByRole('heading', { level: 1, name: 'This page is temporarily unavailable' })).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
}

test('an emptied label takes its link away on the next visit', async ({ page, request }) => {
  const banner = page.getByRole('banner');
  const contentinfo = page.getByRole('contentinfo');
  await setWords(request, { header_docs: '', footer_faq: '' });
  try {
    await page.goto('/');
    await expect(banner.getByRole('link', { name: 'GitHub' })).toBeVisible();
    await expect(banner.getByRole('link', { name: 'Docs' })).toHaveCount(0);
    await expect(contentinfo.getByRole('link', { name: 'Features' })).toBeVisible();
    await expect(contentinfo.getByRole('link', { name: 'FAQ' })).toHaveCount(0);
  } finally {
    await setWords(request, { header_docs: 'Docs', footer_faq: 'FAQ' });
  }
});

test('the source link stays, with the text in code, when its label is emptied', async ({ page, request }) => {
  await setWords(request, { footer_source_code: '' });
  try {
    for (const path of ['/', '/privacy']) {
      await page.goto(path);
      await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Source code' })).toHaveAttribute(
        'href',
        repository,
      );
    }
  } finally {
    await setWords(request, { footer_source_code: 'Source code' });
  }
});

test('a renamed link shows its new label on the next visit', async ({ page, request }) => {
  await setWords(request, { footer_source_code: 'Read the source' });
  try {
    await page.goto('/terms');
    await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Read the source' })).toHaveAttribute(
      'href',
      repository,
    );
  } finally {
    await setWords(request, { footer_source_code: 'Source code' });
  }
});

test('every page answers an uncached 503 with no published header and footer entry', async ({ page, request }) => {
  await publication(request, 'settings/site', 'unpublish');
  try {
    for (const path of ['/', '/privacy', '/terms']) await expectUnavailable(page, path);
  } finally {
    await publication(request, 'settings/site', 'publish');
  }
  expect((await request.get('/')).status()).toBe(200);
});

test('a legal page with no published entry answers an uncached 503', async ({ page, request }) => {
  await publication(request, 'legal/terms', 'unpublish');
  try {
    await expectUnavailable(page, '/terms');
  } finally {
    await publication(request, 'legal/terms', 'publish');
  }
  expect((await request.get('/terms')).status()).toBe(200);
});
