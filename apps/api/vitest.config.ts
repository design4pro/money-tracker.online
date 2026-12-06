import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-pool-workers';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

// The workerd bundled with the pool predates `durable_object_io_tasks_prevent_eviction`, which only changes when an
// object may be evicted, and refuses to start with it. The tests run on a copy of wrangler.jsonc without that flag,
// kept under .wrangler (ignored by git and the linters) with its relative paths made absolute.
const TESTED_CONFIG = path.join(import.meta.dirname, '.wrangler/wrangler.vitest.jsonc');
mkdirSync(path.dirname(TESTED_CONFIG), { recursive: true });
writeFileSync(
  TESTED_CONFIG,
  readFileSync(path.join(import.meta.dirname, 'wrangler.jsonc'), 'utf8')
    .replaceAll(', "durable_object_io_tasks_prevent_eviction"', '')
    .replaceAll('"src/index.ts"', JSON.stringify(path.join(import.meta.dirname, 'src/index.ts')))
    .replaceAll(
      '"../../packages/db/migrations"',
      JSON.stringify(path.join(import.meta.dirname, '../../packages/db/migrations')),
    ),
);

export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(import.meta.dirname, '../../packages/db/migrations'));
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: TESTED_CONFIG },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            BETTER_AUTH_SECRET: 'test-secret-test-secret-test-secret-0123',
            BASE_URL: 'https://api.example.com',
            TRUSTED_ORIGINS: 'https://app.example.com',
          },
        },
      }),
    ],
    test: {
      setupFiles: ['./test/apply-migrations.ts'],
      // Each test signs users up and drives D1 and LedgerDO through the workers runtime: several seconds per test on CI runners.
      testTimeout: 20_000,
    },
  };
});
