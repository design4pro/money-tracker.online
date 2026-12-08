// `astro dev` on a wiped local database seeded with the starting content. Arguments go to `astro dev`.
import { spawn } from 'node:child_process';
import { stripVTControlCharacters } from 'node:util';

import { seedLocalSite, wipeLocalState } from './local-site.mjs';

wipeLocalState();

const server = spawn('pnpm', ['exec', 'astro', 'dev', ...process.argv.slice(2)], {
  stdio: ['inherit', 'pipe', 'inherit'],
});
server.on('exit', (code) => process.exit(code ?? 1));

let output = '';
let seeding = false;
server.stdout.on('data', (chunk) => {
  process.stdout.write(chunk);
  if (seeding) return;
  output += stripVTControlCharacters(String(chunk));
  const origin = /https?:\/\/(?:localhost|127\.0\.0\.1):\d+/.exec(output)?.[0];
  if (!origin) return;
  seeding = true;
  seedLocalSite(origin).then(
    () =>
      console.log(`Starting content applied. Admin: ${origin}/_emdash/api/setup/dev-bypass?redirect=/_emdash/admin`),
    (error) => console.error(error),
  );
});
