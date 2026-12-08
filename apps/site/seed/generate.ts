// Writes seed.json, EmDash's default seed path. Run with `pnpm -F @mt/site seed:generate`.
import { writeFileSync } from 'node:fs';

import { buildSeed } from './build.ts';

writeFileSync(new URL('./seed.json', import.meta.url), `${JSON.stringify(buildSeed(), null, 2)}\n`);
