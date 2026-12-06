#!/usr/bin/env node
// Regenerates the app screenshots on the home page: `pnpm -F @mt/site screenshots`.
//
// Starts the local web app and API (`vite dev` in apps/web) on SCREENSHOT_PORT (default 5173; its origin must be in
// TRUSTED_ORIGINS of apps/api/.dev.vars, which is created from the example file when missing), signs up a throwaway
// user, fills the ledger with the sample data at a fixed day (`pnpm -F @mt/api seed:sample --today`), and captures the
// dashboard with Playwright at 1280 px and 375 px, light and dark. The images are saved as WebP in
// src/assets/screenshots at their final sizes and are committed; the site build never runs the app.

import { chromium } from '@playwright/test';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const outDir = join(root, 'apps', 'site', 'src', 'assets', 'screenshots');
const port = Number(process.env.SCREENSHOT_PORT ?? 5173);
const origin = `http://localhost:${port}`;

/** The day every screenshot shows; the sample data counts back from it and the browser clock is fixed to it. */
const TODAY = '2026-12-01';
const PASSWORD = 'correct horse battery';
const SHOWN_EMAIL = 'demo@example.com';
const email = `screenshots-${Date.now()}@example.com`;

/** Widths in CSS pixels; the heights follow the content, but the overview is one screen tall. */
const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'mobile', width: 375, height: 812 },
];
const SCHEMES = ['light', 'dark'];

const run = (command, args) => {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed`);
};

async function waitForApp() {
  for (let attempt = 0; attempt < 90; attempt += 1) {
    try {
      if ((await fetch(`${origin}/login`)).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`The app did not answer on ${origin}`);
}

async function portIsBusy() {
  try {
    await fetch(origin);
    return true;
  } catch {
    return false;
  }
}

async function toWebp(png, name) {
  const file = join(outDir, `${name}.webp`);
  const info = await sharp(png).webp({ quality: 85, effort: 6 }).toFile(file);
  console.log(`${name}.webp ${info.width}x${info.height}, ${(info.size / 1024).toFixed(0)} KiB`);
}

/** Signs in through the form, after React has hydrated it so the credentials never end up in the URL. */
async function signIn(page) {
  await page.goto(`${origin}/login`);
  await page.waitForSelector('html[data-hydrated="true"]');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
}

async function capture(browser, viewport, scheme) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    colorScheme: scheme,
    reducedMotion: 'reduce',
    locale: 'en-US',
    timezoneId: 'UTC',
  });
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date(`${TODAY}T12:00:00Z`));
  await signIn(page);
  await page.goto(`${origin}/dashboard`);
  await page.waitForSelector('html[data-hydrated="true"]');

  const widget = (name) => page.getByRole('region', { name, exact: true });
  for (const name of ['Net worth', 'Expenses structure', 'Cash flow', 'Categories watchlist']) {
    await widget(name).waitFor();
  }
  await page.waitForLoadState('networkidle');
  await page.evaluate(
    ([from, to]) => {
      // The throwaway user's address changes on every run; show a fixed one.
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.nodeValue?.includes(from)) node.nodeValue = node.nodeValue.replace(from, to);
      }
    },
    [email, SHOWN_EMAIL],
  );
  await page.evaluate(() => document.fonts.ready);

  const prefix = `${scheme}-${viewport.name}`;
  await toWebp(
    await page.screenshot({ clip: { x: 0, y: 0, width: viewport.width, height: viewport.height } }),
    `overview-${prefix}`,
  );

  // From the top of Expenses structure to the bottom of Categories watchlist, the width of the content column.
  const boxes = await Promise.all(
    ['Expenses structure', 'Cash flow', 'Categories watchlist'].map((name) => widget(name).boundingBox()),
  );
  const pad = 16;
  const left = Math.min(...boxes.map((box) => box.x)) - pad;
  const top = Math.min(...boxes.map((box) => box.y)) - pad;
  const right = Math.max(...boxes.map((box) => box.x + box.width)) + pad;
  const bottom = Math.max(...boxes.map((box) => box.y + box.height)) + pad;
  const scrollY = await page.evaluate(() => window.scrollY);
  const x = Math.max(0, Math.floor(left));
  await toWebp(
    await page.screenshot({
      fullPage: true,
      clip: {
        x,
        y: Math.floor(top + scrollY),
        width: Math.min(viewport.width, Math.ceil(right)) - x,
        height: Math.ceil(bottom - top),
      },
    }),
    `spending-${prefix}`,
  );
  await context.close();
}

mkdirSync(outDir, { recursive: true });
if (!existsSync(join(root, 'apps/api/.dev.vars'))) {
  copyFileSync(join(root, 'apps/api/.dev.vars.example'), join(root, 'apps/api/.dev.vars'));
}
if (await portIsBusy()) throw new Error(`Port ${port} is in use; set SCREENSHOT_PORT to a free port.`);

run('pnpm', ['-F', '@mt/web', 'db:migrate']);
const server = spawn('pnpm', ['-F', '@mt/web', 'exec', 'vite', 'dev', '--port', String(port), '--strictPort'], {
  cwd: root,
  stdio: 'ignore',
  detached: true,
});
let failure;
try {
  await waitForApp();
  run('node', [
    'apps/api/scripts/seed-sample-data.mjs',
    '--url',
    origin,
    '--email',
    email,
    '--password',
    PASSWORD,
    '--today',
    TODAY,
  ]);
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
  try {
    for (const viewport of VIEWPORTS) for (const scheme of SCHEMES) await capture(browser, viewport, scheme);
  } finally {
    await browser.close();
  }
} catch (error) {
  failure = error;
} finally {
  process.kill(-server.pid, 'SIGTERM');
}
if (failure) {
  console.error(failure);
  process.exit(1);
}
process.exit(0);
