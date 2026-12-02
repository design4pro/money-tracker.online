import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';

// Pages opt into prerendering (`export const prerender = true`). On-demand rendering is for the EmDash admin and API (see README).
export default defineConfig({
  site: 'https://money-tracker.online',
  output: 'server',
  adapter: cloudflare({ imageService: 'passthrough' }),
  integrations: [react()],
  vite: { plugins: [tailwindcss()] },
});
