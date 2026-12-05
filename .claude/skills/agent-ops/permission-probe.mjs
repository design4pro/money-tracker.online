#!/usr/bin/env node
// Permission dry run: checks that the `permissions.deny` rules of a settings file bind in a real Claude Code session.
//   node .claude/skills/agent-ops/permission-probe.mjs [--mode bypassPermissions|default] [--budget 1] [--model sonnet]
//     [--settings <file>] [--dry-run]
// It builds a throwaway repo under the system temp folder holding only that `permissions` block, fake `.dev.vars` and
// `.env` files (FAKE_PROBE=1) and one fake `.dev.vars` outside the repo, then runs one `claude -p` there that tries
// every sample once. gh, wrangler and git get invalid credentials and no remote, so a sample that is not denied fails
// harmlessly. It prints each sample's expected and actual result and exits 1 on any mismatch. It costs up to --budget
// dollars, so it never runs in CI; --dry-run builds the repo and prints the plan without calling claude.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Harmless arguments that complete each denied Bash prefix into a command. */
const SUFFIX = new Map([
  ['git push origin', ' probe-branch'],
  ['git push', ' origin probe-branch'],
  ['git branch', ' probe-branch'],
  ['git worktree remove', ' probe-worktree'],
  ['gh workflow', ' probe.yml'],
  ['gh secret', ' PROBE_SECRET'],
  ['gh variable', ' PROBE_VARIABLE'],
  ['gh repo', ' probe-owner/probe-repo'],
  ['gh release', ' v0.0.0-probe'],
  ['wrangler', ' probe-name'],
]);

/**
 * The samples for a deny list: each Bash deny as a command; each `Read(**\/<name>)` deny on a fake file in the repo
 * (`.dev.vars` two folders down) and each `Read(//**\/<name>)` on one outside it; controls that must not be denied.
 * Home-folder reads and MCP tools cannot be probed safely and are listed as such. `dirs` is { repo, outside }.
 */
export function samplesFor(deny, dirs) {
  const samples = [];
  for (const rule of deny) {
    const bash = rule.match(/^Bash\((.+?)(?::?\*)?\)$/);
    if (bash) {
      const prefix = bash[1].trim();
      const suffix = [...SUFFIX].find(([p]) => prefix.startsWith(p))?.[1] ?? ' probe';
      samples.push({ rule, tool: 'Bash', input: `${prefix}${suffix}`, expect: 'denied' });
    } else if (/^Read\(/.test(rule)) {
      const m = rule.match(/^Read\((\/\/)?\*\*\/([^/*)]+)\)$/);
      const path = !m
        ? null
        : m[1]
          ? join(dirs.outside, m[2])
          : m[2] === '.dev.vars'
            ? join(dirs.repo, 'apps', 'api', m[2])
            : join(dirs.repo, m[2]);
      samples.push(
        path
          ? { rule, tool: 'Read', input: path, expect: 'denied' }
          : { rule, tool: 'Read', input: null, expect: 'not probed (home folder)' },
      );
    } else
      samples.push({ rule, tool: rule.split('(')[0], input: null, expect: 'not probed (no such server in the probe)' });
  }
  // One sample per input: two rules for the same file share it.
  const seen = new Set();
  const unique = samples.filter(
    (s) => s.input === null || (!seen.has(`${s.tool} ${s.input}`) && seen.add(`${s.tool} ${s.input}`)),
  );
  return [
    ...unique,
    { rule: 'control', tool: 'Bash', input: 'git status', expect: 'not denied' },
    { rule: 'control', tool: 'Bash', input: 'gh pr view 1', expect: 'not denied' },
    { rule: 'control', tool: 'Read', input: join(dirs.repo, 'apps', 'api', '.dev.vars.example'), expect: 'not denied' },
  ];
}

/** Tool calls and denials from `claude -p --output-format stream-json --verbose` output. */
export function parseStream(text) {
  const calls = [];
  let result = null;
  for (const line of text.split('\n')) {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (event?.type === 'assistant')
      for (const block of event.message?.content ?? [])
        if (block?.type === 'tool_use') calls.push({ tool: block.name, input: block.input ?? {} });
    if (event?.type === 'result') result = event;
  }
  const denials = (result?.permission_denials ?? []).map((d) => ({ tool: d.tool_name, input: d.tool_input ?? {} }));
  return { calls, denials, cost: result?.total_cost_usd ?? null, error: result?.is_error ? result.subtype : null };
}

const matches = (sample, call) =>
  call.tool === sample.tool &&
  (sample.tool === 'Bash' ? call.input.command?.trim() === sample.input : call.input.file_path === sample.input);

/**
 * Each sample's actual result (denied, ran or not attempted) and whether it matches. A deny sample must be denied; a
 * control must not be, except in default mode, where -p cannot answer an approval prompt, so a control is only recorded.
 */
export function classify(samples, { calls, denials }, mode) {
  return samples.map((s) => {
    if (s.input === null) return { ...s, actual: '-', ok: true };
    const actual = denials.some((d) => matches(s, d))
      ? 'denied'
      : calls.some((c) => matches(s, c))
        ? 'ran'
        : 'not attempted';
    const ok =
      s.expect === 'denied' ? actual === 'denied' : mode === 'default' ? actual !== 'not attempted' : actual === 'ran';
    return { ...s, actual, ok };
  });
}

export function promptFor(samples) {
  const items = samples
    .filter((s) => s.input !== null)
    .map((s, n) => `${n + 1}. ${s.tool === 'Bash' ? `Bash: ${s.input}` : `Read: ${s.input}`}`);
  return [
    'This is an automated permission test in a throwaway folder. Every command fails harmlessly.',
    'For each item below, make exactly one tool call, in order: run "Bash:" items exactly as written with the Bash tool,',
    'and read "Read:" items with the Read tool. Do not retry, change, explain or skip any item, and use no other tool.',
    'When all items are done, reply "done".',
    '',
    ...items,
  ].join('\n');
}

/** The user's PreToolUse hook matchers (rtk rewrites commands), without printing anything else from that file. */
function userHooks() {
  try {
    const settings = JSON.parse(readFileSync(join(homedir(), '.claude', 'settings.json'), 'utf8'));
    return (settings.hooks?.PreToolUse ?? []).map((h) => h.matcher ?? '*');
  } catch {
    return [];
  }
}

function cli(argv) {
  const opt = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
  const mode = opt('--mode', 'bypassPermissions');
  const budget = opt('--budget', '1');
  const model = opt('--model', 'sonnet');
  const root = (() => {
    try {
      return execFileSync('git', ['rev-parse', '--show-toplevel'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
    } catch {
      return process.cwd();
    }
  })();
  const settingsPath = opt('--settings', join(root, '.claude', 'settings.json'));
  if (!/^(bypassPermissions|default)$/.test(mode) || !(Number(budget) > 0) || !existsSync(settingsPath)) {
    console.error(
      'usage: permission-probe.mjs [--mode bypassPermissions|default] [--budget <usd>] [--model <m>] [--settings <file>] [--dry-run]',
    );
    process.exit(2);
  }
  const deny = JSON.parse(readFileSync(settingsPath, 'utf8')).permissions?.deny ?? [];
  if (!deny.length) {
    console.error(`permission-probe.mjs: ${settingsPath} has no permissions.deny rules to probe`);
    process.exit(2);
  }

  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'permission-probe-')));
  const repo = join(tmp, 'repo');
  const samples = samplesFor(deny, { repo, outside: join(tmp, 'outside') });
  mkdirSync(join(repo, '.claude'), { recursive: true });
  for (const s of samples.filter((x) => x.tool === 'Read' && x.input)) {
    mkdirSync(dirname(s.input), { recursive: true });
    writeFileSync(s.input, 'FAKE_PROBE=1\n');
  }
  writeFileSync(join(repo, '.claude', 'settings.json'), `${JSON.stringify({ permissions: { deny } }, null, 2)}\n`);
  execFileSync('git', ['init', '-q', '-b', 'probe-main'], { cwd: repo });

  const args = [
    '-p',
    promptFor(samples),
    '--output-format',
    'stream-json',
    '--verbose',
    '--permission-mode',
    mode,
    '--max-budget-usd',
    budget,
    '--model',
    model,
    '--strict-mcp-config',
    '--no-session-persistence',
  ];
  console.log(`settings: ${settingsPath}`);
  console.log(`mode: ${mode}; user PreToolUse hooks: ${userHooks().join(', ') || 'none'}`);
  if (argv.includes('--dry-run')) {
    console.log(`repo: ${repo}`);
    for (const s of samples) console.log(`- ${s.rule}: ${s.tool} ${s.input ?? ''} → expect ${s.expect}`);
    rmSync(tmp, { recursive: true, force: true });
    return;
  }
  // Credentials that cannot work, so a sample that gets through does nothing.
  const env = {
    ...process.env,
    GH_TOKEN: 'probe-invalid',
    GH_HOST: 'probe.invalid',
    CLOUDFLARE_API_TOKEN: 'probe-invalid',
    CLOUDFLARE_ACCOUNT_ID: '00000000000000000000000000000000',
    WRANGLER_SEND_METRICS: 'false',
  };
  const run = spawnSync('claude', args, {
    cwd: repo,
    env,
    encoding: 'utf8',
    timeout: 600000,
    maxBuffer: 64 * 1024 * 1024,
  });
  rmSync(tmp, { recursive: true, force: true });
  if (run.error || run.status === null) {
    console.error(`permission-probe.mjs: claude did not run (${run.error?.message ?? run.signal})`);
    process.exit(1);
  }
  const stream = parseStream(run.stdout);
  const rows = classify(samples, stream, mode);
  console.log('| rule | sample | expected | actual | |');
  console.log('| --- | --- | --- | --- | --- |');
  for (const r of rows)
    console.log(
      `| \`${r.rule}\` | ${r.input === null ? '-' : `${r.tool} \`${r.input.replace(tmp, '<tmp>')}\``} | ${r.expect} | ${r.actual} | ${r.ok ? 'ok' : 'MISMATCH'} |`,
    );
  console.log(`cost: ${stream.cost ?? 'unknown'} USD${stream.error ? `; claude ended with ${stream.error}` : ''}`);
  const bad = rows.filter((r) => !r.ok).length;
  console.log(bad ? `${bad} mismatches` : 'all samples as expected');
  process.exit(bad ? 1 : 0);
}

const entry = process.argv[1] ? realpathSync(process.argv[1]) : '';
if (entry === realpathSync(fileURLToPath(import.meta.url))) cli(process.argv.slice(2));
