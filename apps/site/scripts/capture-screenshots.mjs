#!/usr/bin/env node
// Regenerates the app screenshots on the home page: `pnpm -F @mt/site screenshots`.
//
// Starts the local web app and API (`vite dev` in apps/web) on SCREENSHOT_PORT (default 5173; its origin must be in
// TRUSTED_ORIGINS of apps/api/.dev.vars, which is created from the example file when missing), signs up a throwaway
// user in a fresh local database, fills the ledger with the sample data at a fixed day (`pnpm -F @mt/api seed:sample --today`), and captures the
// dashboard with Playwright at 1280 px and 375 px, light and dark. The images are saved as WebP in
// src/assets/screenshots at their final sizes and are committed; the site build never runs the app.

import { chromium } from '@playwright/test';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const outDir = join(root, 'apps', 'site', 'src', 'assets', 'screenshots');
const port = Number(process.env.SCREENSHOT_PORT ?? 5173);
const origin = `http://localhost:${port}`;

/** The day every screenshot shows; the sample data counts back from it and the browser clock is fixed to it. */
const TODAY = '2026-12-31';
const PASSWORD = 'correct horse battery';
const SHOWN_EMAIL = 'demo@example.com';
const email = `screenshots-${Date.now()}@example.com`;

/** Sizes in CSS pixels; the phone is captured at twice the pixel density. */
const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 800, scale: 1 },
  { name: 'mobile', width: 375, height: 812, scale: 2 },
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

/** Replaces the throwaway user's address, which changes on every run, with a fixed one. */
const maskEmail = (page) =>
  page.evaluate(
    ([from, to]) => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.nodeValue?.includes(from)) node.nodeValue = node.nodeValue.replace(from, to);
      }
    },
    [email, SHOWN_EMAIL],
  );

/**
 * Hides the Latest transactions widget through Customize. The sample ledger plans a few payments after the current
 * day, and the widget lists them first, so the screenshots would show dates in the future.
 */
async function hideLatestTransactions(page) {
  if ((await page.getByRole('region', { name: 'Latest transactions', exact: true }).count()) === 0) return;
  await page.getByRole('button', { name: 'Customize' }).click();
  await page.getByRole('switch', { name: 'Latest transactions' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('region', { name: 'Latest transactions', exact: true }).waitFor({ state: 'detached' });
}

/** The box of a widget's whole card: its region and the header above it, but no neighbouring widget. */
const cardBox = (page, name) =>
  page.getByRole('region', { name, exact: true }).evaluate((region) => {
    let card = region;
    while (card.parentElement && card.parentElement.querySelectorAll('[role="region"]').length === 1) {
      card = card.parentElement;
    }
    const { x, y, width, height } = card.getBoundingClientRect();
    return { x, y: y + window.scrollY, width, height };
  });

/** The PNG of a box around the given page regions, padded and kept inside the viewport width. */
async function shotOf(page, viewport, boxes) {
  const pad = 8;
  const left = Math.min(...boxes.map((box) => box.x)) - pad;
  const top = Math.min(...boxes.map((box) => box.y)) - pad;
  const right = Math.max(...boxes.map((box) => box.x + box.width)) + pad;
  const bottom = Math.max(...boxes.map((box) => box.y + box.height)) + pad;
  const x = Math.max(0, Math.floor(left));
  return page.screenshot({
    fullPage: true,
    clip: {
      x,
      y: Math.max(0, Math.floor(top)),
      width: Math.min(viewport.width, Math.ceil(right)) - x,
      height: Math.ceil(bottom - top),
    },
  });
}

async function capture(browser, viewport, scheme) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: viewport.scale,
    colorScheme: scheme,
    reducedMotion: 'reduce',
    locale: 'en-US',
    timezoneId: 'UTC',
  });
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date(`${TODAY}T12:00:00Z`));
  await signIn(page);
  const prefix = `${scheme}-${viewport.name}`;
  const widget = (name) => page.getByRole('region', { name, exact: true });
  const phone = viewport.name === 'mobile';

  await page.goto(`${origin}/dashboard`);
  await page.waitForSelector('html[data-hydrated="true"]');
  await widget('Net worth').waitFor();
  await hideLatestTransactions(page);

  // Overview: on a wide screen the dashboard (accounts tree beside Net worth); on a phone the Accounts page, because
  // the tree is behind a menu there.
  await page.goto(`${origin}${phone ? '/accounts' : '/dashboard'}`);
  await page.waitForSelector('html[data-hydrated="true"]');
  await (phone ? page.getByRole('heading', { name: 'Accounts', exact: true }) : widget('Net worth')).waitFor();
  await page.waitForLoadState('networkidle');
  await maskEmail(page);
  await page.evaluate(() => document.fonts.ready);
  // On a phone, from the top bar to the bottom of the accounts list; on a wide screen the first screen.
  const list = phone ? await page.getByRole('table', { name: 'Accounts' }).boundingBox() : null;
  const height = list ? Math.ceil(list.y + list.height) + 16 : viewport.height;
  const shot = await page.screenshot({ clip: { x: 0, y: 0, width: viewport.width, height } });
  await toWebp(shot, `overview-${prefix}`);

  // Spending: on a wide screen from Expenses structure to Categories watchlist; on a phone Expenses structure alone.
  await page.goto(`${origin}/dashboard`);
  await page.waitForSelector('html[data-hydrated="true"]');
  for (const name of ['Net worth', 'Expenses structure', 'Cash flow', 'Categories watchlist']) {
    await widget(name).waitFor();
  }
  await page.waitForLoadState('networkidle');
  await maskEmail(page);
  await page.evaluate(() => document.fonts.ready);
  const names = phone ? ['Expenses structure'] : ['Expenses structure', 'Cash flow', 'Categories watchlist'];
  const boxes = await Promise.all(names.map((name) => cardBox(page, name)));
  await toWebp(await shotOf(page, viewport, boxes), `spending-${prefix}`);
  await context.close();
}

mkdirSync(outDir, { recursive: true });
if (!existsSync(join(root, 'apps/api/.dev.vars'))) {
  copyFileSync(join(root, 'apps/api/.dev.vars.example'), join(root, 'apps/api/.dev.vars'));
}
if (await portIsBusy()) throw new Error(`Port ${port} is in use; set SCREENSHOT_PORT to a free port.`);

// A fresh local database per run, so the sample ledger always gets the same ids (they set the avatar tints and the
// order of equal rows) and the developer's own local data is never touched.
const stateDir = mkdtempSync(join(tmpdir(), 'mt-screenshots-'));
run('pnpm', [
  '-F',
  '@mt/web',
  'exec',
  'wrangler',
  'd1',
  'migrations',
  'apply',
  'money-tracker',
  '--local',
  '--persist-to',
  stateDir,
  '--config',
  '../api/wrangler.jsonc',
]);
const server = spawn('pnpm', ['-F', '@mt/web', 'exec', 'vite', 'dev', '--port', String(port), '--strictPort'], {
  cwd: root,
  stdio: 'ignore',
  detached: true,
  env: { ...process.env, MT_PERSIST_STATE: stateDir },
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
    '--name',
    SHOWN_EMAIL.split('@')[0],
    '--password',
    PASSWORD,
    '--today',
    TODAY,
    '--id-salt',
    'screenshots',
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
  rmSync(stateDir, { recursive: true, force: true });
}
if (failure) {
  console.error(failure);
  process.exit(1);
}
process.exit(0);
