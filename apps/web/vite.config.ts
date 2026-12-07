import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [
    // The plugin must come before tanstackStart and viteReact. The API runs next to the web app in `vite dev`.
    // MT_PERSIST_STATE keeps the local D1 and Durable Objects in another directory (the screenshot script uses a fresh one).
    cloudflare({
      viteEnvironment: { name: 'ssr' },
      persistState: process.env.MT_PERSIST_STATE ? { path: process.env.MT_PERSIST_STATE } : undefined,
      auxiliaryWorkers: [{ configPath: '../api/wrangler.jsonc' }],
    }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ],
});
