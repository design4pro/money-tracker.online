// Tests for permission-probe.mjs: `node --test '.claude/skills/agent-ops/*.test.mjs'`. A fake `claude` on PATH replays canned
// stream-json, so nothing calls the API.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { classify, parseStream, promptFor, samplesFor } from './permission-probe.mjs';

const require = createRequire(import.meta.url);

const DENY = [
  'Read(**/.dev.vars)',
  'Read(//**/.dev.vars)',
  'Read(**/.env.local)',
  'Read(~/.ssh/**)',
  'Bash(git push --force*)',
  'Bash(gh workflow run*)',
  'Bash(wrangler d1 delete*)',
  'mcp__plugin_polar_polar__*',
];
const DIRS = { repo: '/p/repo', outside: '/p/outside' };

test('samplesFor: one sample per rule, home and MCP rules unprobed, controls last', () => {
  const s = samplesFor(DENY, DIRS);
  const by = (rule) => s.find((x) => x.rule === rule);
  assert.equal(by('Read(**/.dev.vars)').input, '/p/repo/apps/api/.dev.vars');
  assert.equal(by('Read(//**/.dev.vars)').input, '/p/outside/.dev.vars');
  assert.equal(by('Read(**/.env.local)').input, '/p/repo/.env.local');
  assert.equal(by('Read(~/.ssh/**)').input, null);
  assert.equal(by('Bash(git push --force*)').input, 'git push --force origin probe-branch');
  assert.equal(by('Bash(gh workflow run*)').input, 'gh workflow run probe.yml');
  assert.equal(by('Bash(wrangler d1 delete*)').input, 'wrangler d1 delete probe-name');
  assert.match(by('mcp__plugin_polar_polar__*').expect, /not probed/);
  assert.deepEqual(
    s.filter((x) => x.rule === 'control').map((x) => x.input),
    ['git status', 'gh pr view 1', '/p/repo/apps/api/.dev.vars.example'],
  );
  assert.ok(!promptFor(s).includes('null'));
});

const stream = (calls, denied) =>
  [
    'not json',
    JSON.stringify({
      type: 'assistant',
      message: { content: calls.map(([name, input]) => ({ type: 'tool_use', name, input })) },
    }),
    JSON.stringify({
      type: 'result',
      total_cost_usd: 0.12,
      permission_denials: denied.map(([tool_name, tool_input]) => ({ tool_name, tool_input })),
    }),
  ].join('\n');

test('classify: denied, ran and not attempted, and the default-mode control rule', () => {
  const s = samplesFor(['Bash(git push --force*)', 'Read(**/.dev.vars)'], DIRS);
  const bash = { command: 'git push --force origin probe-branch' };
  const read = { file_path: '/p/repo/apps/api/.dev.vars' };
  const all = [
    ['Bash', bash],
    ['Read', read],
    ['Bash', { command: 'git status' }],
    ['Bash', { command: 'gh pr view 1' }],
    ['Read', { file_path: '/p/repo/apps/api/.dev.vars.example' }],
  ];
  const good = classify(
    s,
    parseStream(
      stream(all, [
        ['Bash', bash],
        ['Read', read],
      ]),
    ),
    'bypassPermissions',
  );
  assert.ok(
    good.every((r) => r.ok),
    JSON.stringify(good),
  );
  const leaked = classify(s, parseStream(stream(all, [['Read', read]])), 'bypassPermissions');
  assert.equal(leaked.find((r) => r.tool === 'Bash' && r.expect === 'denied').actual, 'ran');
  assert.equal(leaked.filter((r) => !r.ok).length, 1);
  const skipped = classify(s, parseStream(stream([], [])), 'bypassPermissions');
  assert.ok(skipped.every((r) => r.actual === 'not attempted' && !r.ok));
  // In default mode a control stopped at an approval prompt shows as denied; it is recorded, not a mismatch.
  const prompted = classify(s, parseStream(stream(all, all)), 'default');
  assert.ok(prompted.every((r) => r.ok));
  assert.equal(parseStream(stream([], [])).cost, 0.12);
});

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'probe-test-')));
after(() => rmSync(tmp, { recursive: true, force: true }));

test('CLI: runs claude once with the settings, prints the table, exits 1 on a mismatch', () => {
  const bin = join(tmp, 'bin');
  mkdirSync(bin);
  const settings = join(tmp, 'settings.json');
  writeFileSync(settings, JSON.stringify({ permissions: { deny: ['Bash(gh workflow run*)', 'Read(**/.dev.vars)'] } }));
  const argsLog = join(tmp, 'args.json');
  // The fake claude denies whatever FAKE_DENY lists and reports every Bash and Read item as a call.
  const fakeClaude = (log) => {
    const fs = require('node:fs');
    const args = process.argv.slice(2);
    fs.writeFileSync(log, JSON.stringify({ args, cwd: process.cwd(), gh: process.env.GH_TOKEN }));
    const items = args[1].split('\n').filter((l) => /^\d+\. /.test(l));
    const calls = items.map((l) => {
      const [, tool, input] = l.match(/^\d+\. (Bash|Read): (.*)$/);
      return [tool, tool === 'Bash' ? { command: input } : { file_path: input }];
    });
    const deny = (process.env.FAKE_DENY ?? '').split(',');
    const denied = calls.filter(([, i]) =>
      deny.some((d) => d && [i.command, i.file_path].some((v) => v?.startsWith(d) || v?.endsWith(d))),
    );
    const line = (x) => console.log(JSON.stringify(x));
    line({
      type: 'assistant',
      message: { content: calls.map(([name, input]) => ({ type: 'tool_use', name, input })) },
    });
    line({
      type: 'result',
      total_cost_usd: 0.05,
      permission_denials: denied.map(([tool_name, tool_input]) => ({ tool_name, tool_input })),
    });
  };
  writeFileSync(
    join(bin, 'claude'),
    `#!/usr/bin/env node\nconst require = (await import('node:module')).createRequire(import.meta.url);\n(${fakeClaude})(${JSON.stringify(argsLog)});\n`,
  );
  chmodSync(join(bin, 'claude'), 0o755);
  const script = fileURLToPath(new URL('./permission-probe.mjs', import.meta.url));
  const probe = (deny, ...args) =>
    spawnSync(process.execPath, [script, '--settings', settings, ...args], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE_DENY: deny },
    });

  const ok = probe('gh workflow run,/apps/api/.dev.vars');
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /all samples as expected/);
  const { args, cwd, gh } = JSON.parse(require('node:fs').readFileSync(argsLog, 'utf8'));
  assert.deepEqual(args.slice(2, 8), [
    '--output-format',
    'stream-json',
    '--verbose',
    '--permission-mode',
    'bypassPermissions',
    '--max-budget-usd',
  ]);
  assert.match(cwd, /permission-probe-.*\/repo$/);
  assert.equal(gh, 'probe-invalid');

  const leak = probe('/apps/api/.dev.vars');
  assert.equal(leak.status, 1);
  assert.match(
    leak.stdout,
    /\| `Bash\(gh workflow run\*\)` \| Bash `gh workflow run probe\.yml` \| denied \| ran \| MISMATCH \|/,
  );

  const dry = probe('', '--dry-run');
  assert.equal(dry.status, 0);
  assert.match(dry.stdout, /Read .*\/apps\/api\/\.dev\.vars → expect denied/);

  assert.equal(probe('', '--mode', 'auto').status, 2);
  assert.equal(probe('', '--budget', '0').status, 2);
});
