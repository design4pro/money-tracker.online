import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import { hero, mcp, page as meta } from '../seed/home/content';

// Runs after the other specs (playwright.config.ts), because it changes the content they read.
test.describe.configure({ mode: 'serial' });

const repository = 'https://github.com/design4pro/money-tracker.online';
const headers = () => ({ Authorization: `Bearer ${process.env.E2E_EMDASH_TOKEN}`, 'X-EmDash-Request': '1' });

async function publication(request: APIRequestContext, entry: string, action: 'publish' | 'unpublish') {
  const response = await request.post(`/_emdash/api/content/${entry}/${action}`, { headers: headers() });
  expect(response.ok()).toBe(true);
}

/** Saves some fields of an entry as its draft. */
async function saveDraft(request: APIRequestContext, entry: string, data: Record<string, string>) {
  const response = await request.put(`/_emdash/api/content/${entry}`, { headers: headers(), data: { data } });
  expect(response.ok(), await response.text()).toBe(true);
}

/** Saves some fields of an entry and publishes them. */
async function setWords(request: APIRequestContext, data: Record<string, string>, entry = 'settings/site') {
  await saveDraft(request, entry, data);
  await publication(request, entry, 'publish');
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

test('an emptied home page field leaves its element out on the next visit', async ({ page, request }) => {
  await setWords(request, { hero_lead: '', mcp_status: '' }, 'home/home');
  try {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: hero.title })).toBeVisible();
    await expect(page.getByText(hero.lead)).toHaveCount(0);
    const section = page.getByRole('region', { name: mcp.title });
    await expect(section.getByRole('paragraph')).toHaveText(mcp.text);
    await expect(section.getByText(mcp.status, { exact: true })).toHaveCount(0);
  } finally {
    await setWords(request, { hero_lead: hero.lead, mcp_status: mcp.status }, 'home/home');
  }
});

test('an emptied browser title falls back to the site name', async ({ page, request }) => {
  await setWords(request, { page_title: '' }, 'home/home');
  try {
    await page.goto('/');
    await expect(page).toHaveTitle('money-tracker.online');
  } finally {
    await setWords(request, { page_title: meta.title }, 'home/home');
  }
});

test('a preview link shows the home page draft, which visitors do not see', async ({ page, request }) => {
  await saveDraft(request, 'home/home', { hero_title: 'A draft title' });
  try {
    const response = await request.post('/_emdash/api/content/home/home/preview-url', { headers: headers() });
    expect(response.ok(), await response.text()).toBe(true);
    const preview = new URL((await response.json()).data.url, 'http://preview.invalid');
    expect(preview.pathname).toBe('/');

    await page.goto(`${preview.pathname}${preview.search}`);
    await expect(page.getByRole('heading', { level: 1, name: 'A draft title' })).toBeVisible();
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: hero.title })).toBeVisible();
  } finally {
    await setWords(request, { hero_title: hero.title }, 'home/home');
  }
});

test('the home page answers an uncached 503 with no published home entry', async ({ page, request }) => {
  await publication(request, 'home/home', 'unpublish');
  try {
    await expectUnavailable(page, '/');
    expect((await request.get('/privacy')).status()).toBe(200);
  } finally {
    await publication(request, 'home/home', 'publish');
  }
  expect((await request.get('/')).status()).toBe(200);
});
