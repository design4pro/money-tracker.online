import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';
import { access, d1, r2 } from '@emdash-cms/cloudflare';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import emdash from 'emdash/astro';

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
  vite: { plugins: [tailwindcss()] },
});
