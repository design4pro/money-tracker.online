import { defineConfig, mergeConfig } from 'vitest/config';

import base from './vitest.config';

// The on-demand measurement of analytics cost (`pnpm measure:analytics`). Its file is not named `*.test.ts`, so
// `pnpm test` never runs it.
export default defineConfig(async (env) =>
  mergeConfig(await base(env), {
    test: {
      include: ['test/measure/*.measure.ts'],
      // The figures are a log line, which the reporter Vitest picks for coding agents hides when the run passes.
      reporters: ['default'],
      silent: false,
      // Seeding 50 000 transactions takes minutes.
      testTimeout: 1_800_000,
    },
  }),
);
