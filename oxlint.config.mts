import { defineConfig } from 'oxlint';

const testFiles = ['**/*.test.*', '**/*.spec.*', '**/test/**', '**/e2e/**'];

// `legacy/` is the read-only upstream snapshot: copy logic out of it, never import it (CLAUDE.md).
const legacyImports = {
  group: ['**/legacy/**', 'legacy/**'],
  message:
    'legacy/ is the read-only upstream snapshot. Copy the logic out and keep the AGPL notice in NOTICE.md instead of importing it.',
};

const selfImport = {
  name: 'cloudflare:test',
  importNames: ['SELF'],
  message:
    'Call the Worker with `fetchWorker` from `./helpers` (a direct `worker.fetch`); `SELF.fetch` slows down with every call in a file. Lesson tester/direct-worker-fetch.',
};

export default defineConfig({
  plugins: ['typescript', 'react', 'vitest', 'oxc'],
  jsPlugins: ['./tools/oxlint/src/index.ts'],
  categories: { correctness: 'error' },
  options: { denyWarnings: true, reportUnusedDisableDirectives: 'error' },
  ignorePatterns: [
    'legacy/**',
    '**/.astro/**',
    '**/routeTree.gen.ts',
    '**/dist/**',
    '**/node_modules/**',
    '**/.wrangler/**',
    '**/playwright-report/**',
    '**/test-results/**',
    '**/.turbo/**',
  ],
  rules: {
    'no-restricted-imports': ['error', { patterns: [legacyImports] }],
    'mt/money-no-float': 'error',
    // `expect(value, message)` is valid in Vitest.
    'vitest/valid-expect': ['error', { maxArgs: 2 }],
    // Turned off, hits recorded in docs/plans/oxlint-lesson-rules.findings.md (F-7, F-9, F-10, F-11, F-13, F-14).
    'vitest/require-mock-type-parameters': 'off',
    'vitest/require-to-throw-message': 'off',
    'vitest/no-conditional-expect': 'off',
    'react/set-state-in-effect': 'off',
    'react/refs': 'off',
    'react/purity': 'off',
    'react/globals': 'off',
  },
  overrides: [
    {
      files: ['apps/web/src/**'],
      excludeFiles: testFiles,
      rules: {
        'mt/effect-load-cleanup': 'error',
        'mt/no-error-text-parsing': 'error',
        'mt/router-invalidate-sync': 'error',
      },
    },
    {
      files: testFiles,
      rules: { 'mt/money-no-float': 'off' },
    },
    {
      // Rule options are replaced per override, so the legacy pattern repeats here.
      files: ['apps/api/test/**'],
      rules: {
        'no-restricted-imports': ['error', { patterns: [legacyImports], paths: [selfImport] }],
        'mt/do-alarm-run-checked': 'error',
      },
    },
    {
      // Unauthenticated checks that go through `SELF` on purpose (apps/api/test/helpers.ts).
      files: ['apps/api/test/health.test.ts', 'apps/api/test/api.test.ts'],
      rules: { 'no-restricted-imports': ['error', { patterns: [legacyImports] }] },
    },
    {
      // agent-docs.mjs uses a short-circuit expression; `.claude/**` is not edited here (F-15).
      files: ['.claude/**'],
      rules: { 'no-unused-expressions': 'off' },
    },
  ],
});
