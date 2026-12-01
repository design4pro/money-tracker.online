import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'sqlite',
  schema: './src/schema/index.ts',
  // Wrangler applies ./migrations to D1 (`migrations_dir`), so drizzle-kit writes straight there.
  out: './migrations',
});
