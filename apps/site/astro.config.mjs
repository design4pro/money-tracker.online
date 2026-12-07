import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';
import { access, d1, r2 } from '@emdash-cms/cloudflare';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import emdash from 'emdash/astro';

import { openSource } from './src/content/home.ts';
import { repoFiguresPlugin } from './src/lib/repo-figures-vite.ts';

// Pages render per request from EmDash's database; a page that holds no site content opts into prerendering
// (`export const prerender = true`).
export default defineConfig({
  site: 'https://money-tracker.online',
  output: 'server',
  adapter: cloudflare({ imageService: 'passthrough' }),
  integrations: [
    react(),
    emdash({
      // The site's own database and bucket (wrangler.jsonc), never the app's.
      database: d1({ binding: 'DB' }),
      storage: r2({ binding: 'MEDIA' }),
      // The editor signs in through Cloudflare Access. `astro dev` falls back to EmDash's own sign-in.
      auth: access({ teamDomain: 'design4pro.cloudflareaccess.com', audienceEnvVar: 'CF_ACCESS_AUDIENCE' }),
      mcp: false,
      // The Worker applies EmDash's own table migrations; the deploy workflows have no migration step.
      migrations: { runtime: 'auto' },
    }),
  ],
  vite: {
    // `GITHUB_TOKEN` is optional; it avoids the unauthenticated rate limit. It is read here, in the build's own
    // process, never through `import.meta.env`, which can write a value into the Worker bundle.
    plugins: [tailwindcss(), repoFiguresPlugin(openSource.repo, { token: process.env.GITHUB_TOKEN })],
  },
});
