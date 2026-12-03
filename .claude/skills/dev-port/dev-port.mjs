#!/usr/bin/env node
// Prints a free local port for `vite dev` / Playwright e2e and lists it in TRUSTED_ORIGINS of this
// worktree's apps/api/.dev.vars (created from .dev.vars.example when missing).
// Usage: node .claude/skills/dev-port/dev-port.mjs <role>
// Each role scans its own range of ten ports, so agents running in parallel do not race for one port.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';

const RANGES = { designer: 5180, 'ui-critic': 5190, tester: 5200, verifier: 5210 };
const OTHER = 5220;

const role = process.argv[2];
if (!role) {
  console.error(
    `Usage: dev-port.mjs <role>  (${Object.keys(RANGES).join(', ')}; anything else uses ${OTHER}-${OTHER + 9})`,
  );
  process.exit(1);
}
const base = RANGES[role] ?? OTHER;

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

// A port counts as free only when nothing listens on it over IPv4 or IPv6, since `localhost` may resolve to either.
function canListen(port, host) {
  return new Promise((resolve) => {
    const server = createServer()
      .once('error', (err) => resolve(err.code === 'EADDRNOTAVAIL' || err.code === 'EAFNOSUPPORT'))
      .once('listening', () => server.close(() => resolve(true)))
      .listen(port, host);
  });
}
const isFree = async (port) => (await canListen(port, '127.0.0.1')) && (await canListen(port, '::1'));

let port;
for (let p = base; p < base + 10; p++) {
  if (await isFree(p)) {
    port = p;
    break;
  }
}
if (!port) {
  console.error(`No free port in ${base}-${base + 9}. Stop a server you started, or ask the lead for a port.`);
  process.exit(1);
}

const root = git('rev-parse', '--show-toplevel');
const varsPath = join(root, 'apps/api/.dev.vars');
try {
  git('-C', root, 'check-ignore', '-q', 'apps/api/.dev.vars');
} catch {
  console.error('apps/api/.dev.vars is not git-ignored here; refusing to write it.');
  process.exit(1);
}
if (!existsSync(varsPath)) {
  copyFileSync(join(root, 'apps/api/.dev.vars.example'), varsPath);
  console.error(`Created ${varsPath} from .dev.vars.example.`);
}

const origin = `http://localhost:${port}`;
const lines = readFileSync(varsPath, 'utf8').split('\n');
const i = lines.findIndex((l) => /^\s*TRUSTED_ORIGINS\s*=/.test(l));
if (i === -1) {
  lines.splice(lines.at(-1) === '' ? -1 : lines.length, 0, `TRUSTED_ORIGINS=${origin}`);
} else {
  const raw = lines[i].slice(lines[i].indexOf('=') + 1).trim();
  const quote = /^["']/.test(raw) ? raw[0] : '';
  const origins = (quote ? raw.slice(1, -1) : raw)
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (!origins.includes(origin)) origins.push(origin);
  lines[i] = `TRUSTED_ORIGINS=${quote}${origins.join(',')}${quote}`;
}
writeFileSync(varsPath, lines.join('\n'));
console.error(`${origin} is in TRUSTED_ORIGINS of ${varsPath}.`);
console.log(port);
