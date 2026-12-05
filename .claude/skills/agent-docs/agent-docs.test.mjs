// Fixture test for agent-docs.mjs: `node --test '.claude/skills/agent-docs/*.test.mjs'`.
// Each case builds a small agent-docs tree in a temp dir (inline, so the formatter never rewrites it), applies one
// change, and checks the exit code and the problem line. The last case runs `--check` on this repo.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./agent-docs.mjs', import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'agent-docs-test-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

const README_TABLE = `<!-- agent-docs:team:start -->
| Agent | Model | Tools (built-ins) | MCP | Use it for | Writes |
| --- | --- | --- | --- | --- | --- |
| \`alpha\` | sonnet | Read, Grep | none | Alpha work | nothing |
| \`beta\` | opus | Read, Edit | context7 (T0), playwright (T0/T1, 2 tools) | Beta work | \`src/\` |
<!-- agent-docs:team:end -->`;

const GOOD = {
  '.claude/agents/lead.md': `---
name: lead
description: Leads the team.
model: opus
tools: Agent(alpha, beta), Read, Bash
---

## Team

| Agent   | Use it for | Writes  |
| ------- | ---------- | ------- |
| \`alpha\` | Alpha work | nothing |
| \`beta\`  | Beta work  | \`src/\`  |

Brief from \`.claude/skills/agent-handoff/briefs.md\`; the gate is \`check:gate\`.
`,
  '.claude/agents/alpha.md': `---
name: alpha
description: "Does alpha: carefully."
model: sonnet
tools: Read, Grep
---

Read \`.claude/skills/agent-handoff/SKILL.md\` first. Run \`check:\` classes, such as \`check:gate\`.
You may edit \`.claude/skills/**\` (a glob, not a path).
`,
  '.claude/agents/beta.md': `---
name: beta
description: Does beta.
model: opus
tools: Read, Edit, mcp__context7__*, mcp__playwright__browser_snapshot, mcp__playwright__browser_click
skills: [agent-handoff]
---

Beta.
`,
  '.claude/skills/agent-handoff/SKILL.md': 'Handoff. Gate: `check:gate`.\n',
  '.claude/skills/agent-handoff/briefs.md': 'Briefs.\n',
  '.claude/skills/agent-handoff/checks.md': '# Checks\n\n## check:gate\n\nRun the gate.\n',
  '.claude/skills/agent-handoff/mcp.md': `# Tiers

## T0: read-only

- \`mcp__context7__*\`
- Sentry: \`mcp__plugin_sentry_sentry__search_issues\`, \`mcp__plugin_sentry_sentry__find_releases\`

- \`mcp__playwright__browser_snapshot\`

## T1

- \`mcp__playwright__browser_click\`

## T2

- \`mcp__cloudflare__execute\`, \`mcp__playwright__browser_run_code_unsafe\`
`,
  '.mcp.json': JSON.stringify({ mcpServers: { context7: {}, playwright: {} } }),
  'docs/agents/README.md': `# Team\n\n${README_TABLE}\n\n## Tools\n\n\`.mcp.json\` adds context7 and playwright.\n`,
  'docs/agents/retros/2026-01-01-one.md': '# One\n\n- Lessons:\n  - `alpha/do-x`: do x. Seen 1 time.\n',
  'docs/agents/retros/2026-01-02-two.md': `# Two

- Outcome: merged
- Lessons:
  - \`alpha/do-x\`: do x. Seen 2 times.
  - \`beta/do-y\`: do y, a lesson long enough to wrap. Seen
    1 time.
`,
  'docs/agents/retros/2026-01-03-three.md': '# Three\n\n- Lessons: none\n',
  'docs/agents/LEARNINGS.md': `# Learnings

Header.

## lead

## alpha

- \`alpha/do-x\` Do x (\`with parens\`) carefully. (2026-01-01-one, 2026-01-02-two, 2026-01-03-three) [enforce: test]

## beta

- \`beta/do-y\` Do y. (pre-retro: design pass 2026-01-01, 2026-01-02-two) [enforce: prose — a judgement no tool sees]
`,
  'docs/agents/LEARNINGS-archive.md': `# Learnings archive

Header.

## alpha

- \`alpha/old\` Old thing. (2026-01-01-one) Addressed in #1.
- \`alpha/branch\` Branch thing. (2026-01-01-one) Addressed in \`chore/x\`.
- \`alpha/covered\` Covered thing. (2026-01-01-one) Covered by \`.claude/agents/alpha.md:3\`.
- \`alpha/gone\` Gone thing. (2026-01-01-one) Stale after 2026-01-01-one.

## all

- \`all/shared\` Shared thing. (2026-01-01-one) Covered by \`check:gate\`.
`,
};

let trees = 0;
/** Writes GOOD plus overrides (a string replaces a file, a function edits it, null deletes it) to a new dir. */
function tree(overrides = {}) {
  const root = join(tmp, `t${trees++}`);
  for (const [path, base] of Object.entries(GOOD)) {
    const edit = overrides[path];
    const text = typeof edit === 'function' ? edit(base) : edit === undefined ? base : edit;
    if (text === null) continue;
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  for (const [path, text] of Object.entries(overrides)) {
    if (!(path in GOOD) && text !== null) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
  }
  return root;
}
const run = (root, ...args) => {
  const res = spawnSync(process.execPath, [SCRIPT, ...args, ...(root ? ['--root', root] : [])], { encoding: 'utf8' });
  return { status: res.status, out: res.stdout + res.stderr };
};
const fails = (overrides, pattern) => {
  const res = run(tree(overrides), '--check');
  assert.equal(res.status, 1, res.out);
  assert.match(res.out, pattern);
};
const replace = (from, to) => (text) => {
  assert.ok(text.includes(from), `fixture lacks ${from}`);
  return text.replace(from, to);
};

test('good tree passes', () => {
  const res = run(tree(), '--check');
  assert.equal(res.status, 0, res.out);
});

test('a root without the lead or the LEARNINGS files fails', () => {
  fails({ '.claude/agents/lead.md': null }, /lead\.md: is missing/);
  fails({ 'docs/agents/LEARNINGS-archive.md': null }, /LEARNINGS-archive\.md: is missing/);
});

test('frontmatter: unknown key, block forms and a name that differs from the file fail closed', () => {
  const alpha = '.claude/agents/alpha.md';
  fails({ [alpha]: replace('model: sonnet', 'model: sonnet\nfoo: bar') }, /foo.*extend the allowlist/);
  fails(
    { [alpha]: replace('description: "Does alpha: carefully."', 'description: >\n  Folded.') },
    /extend the allowlist/,
  );
  fails({ [alpha]: replace('tools: Read, Grep', 'tools:\n  - Read') }, /extend the allowlist/);
  fails({ [alpha]: replace('tools: Read, Grep', 'tools: [Read, Grep') }, /extend the allowlist/);
  fails({ [alpha]: replace('tools: Read, Grep', 'tools: &a Read') }, /extend the allowlist/);
  fails({ [alpha]: replace('description: "Does alpha: carefully."', 'description: Does alpha: carefully.') }, /form/);
  fails({ [alpha]: replace('description: "Does alpha: carefully."', 'description: Does alpha as follows:') }, /form/);
  fails({ [alpha]: replace('name: alpha', 'name: alfa') }, /name "alfa" .*file name/);
  fails(
    { '.claude/agents/beta.md': replace('[agent-handoff]', '[agent-handoff, agent-handof]') },
    /skills: agent-handof /,
  );
  fails({ [alpha]: replace('---\n\nRead', '\nRead') }, /frontmatter/);
});

test('team: the lead Agent(...) list, the Team table and the agent files must agree', () => {
  fails({ '.claude/agents/lead.md': replace('Agent(alpha, beta)', 'Agent(alpha)') }, /beta.*Agent\(\.\.\.\)/);
  fails({ '.claude/agents/lead.md': replace('| `beta`  | Beta work  | `src/`  |\n', '') }, /beta.*Team table/);
  fails({ '.claude/agents/gamma.md': '---\nname: gamma\ndescription: G.\n---\n' }, /gamma/);
});

test('readme: a stale block and a .mcp.json server missing from Tools fail', () => {
  fails(
    { 'docs/agents/README.md': replace('| `alpha` | sonnet | Read, Grep | none | Alpha work | nothing |\n', '') },
    /README.*--write/,
  );
  fails({ 'docs/agents/README.md': replace('Alpha work', 'Alpha jobs') }, /README.*--write/);
  fails({ 'docs/agents/README.md': replace(' and playwright', '') }, /playwright.*Tools/);
  fails({ 'docs/agents/README.md': replace('<!-- agent-docs:team:end -->', '') }, /agent-docs:team/);
});

test('mcp tiers: every agent has tools:, grants only T0 or T1, and a wildcard only for an all-T0 server', () => {
  const alpha = '.claude/agents/alpha.md';
  const beta = '.claude/agents/beta.md';
  const MCP = '.claude/skills/agent-handoff/mcp.md';
  const grant = (tool) => ({ [alpha]: replace('tools: Read, Grep', `tools: Read, Grep, ${tool}`) });
  fails(grant('mcp__cloudflare__execute'), /alpha\.md: grants mcp__cloudflare__execute.*T2/);
  fails(grant('mcp__plugin_sentry_sentry__update_issue'), /update_issue.*does not list as T0 or T1/);
  fails({ ...grant('mcp__context7__*'), '.claude/skills/agent-handoff/mcp.md': null }, /no tier table/);
  fails({ [beta]: (text) => text.replace(/^tools: .*\n/m, '') }, /beta\.md: has no tools:/);
  fails(grant('mcp__playwright__browser_run_code_unsafe'), /browser_run_code_unsafe.*T2/);
  const wildcardT0 = (text) => text.replace('- `mcp__playwright__browser_snapshot`', '- `mcp__playwright__*`');
  fails(
    { [beta]: replace('mcp__playwright__browser_snapshot', 'mcp__playwright__*'), [MCP]: wildcardT0 },
    /beta\.md: grants mcp__playwright__\*, but only a server whose tools are all T0/,
  );
  const ok = run(tree(grant('mcp__context7__*')), '--check');
  assert.equal(ok.status, 1, 'README block now differs, nothing else');
  assert.doesNotMatch(ok.out, /tier|grants/);
});

test('cross-refs: an undefined check ID and a missing skill path fail', () => {
  fails({ '.claude/agents/alpha.md': replace('`check:gate`', '`check:nope`') }, /check:nope/);
  fails({ '.claude/skills/agent-handoff/SKILL.md': 'Gate: `check:typo`.\n' }, /check:typo/);
  fails(
    { '.claude/agents/alpha.md': replace('agent-handoff/SKILL.md', 'agent-handof/SKILL.md') },
    /agent-handof\/SKILL\.md/,
  );
});

test('learnings: format, IDs, refs and status clauses', () => {
  const active = 'docs/agents/LEARNINGS.md';
  const archive = 'docs/agents/LEARNINGS-archive.md';
  fails({ [active]: replace('- `beta/do-y` Do y.', '- `beta/do-y` Do y,\n  wrapped.') }, /line \d+.*wrapped/);
  fails({ [active]: replace('- `beta/do-y` Do y.', '- beta: do y.') }, /line \d+.*lesson format/);
  fails({ [archive]: replace('`alpha/old` Old thing.', '`alpha/do-x` Old thing.') }, /alpha\/do-x.*more than once/);
  fails(
    { [archive]: replace('(2026-01-01-one) Addressed in #1.', '(2026-01-09-missing) Addressed in #1.') },
    /2026-01-09-missing/,
  );
  fails({ [archive]: replace(' Addressed in #1.', '') }, /alpha\/old.*no status/);
  fails(
    { [active]: replace('2026-01-02-two) [enforce', '2026-01-02-two) Addressed in #2. [enforce') },
    /beta\/do-y.*active.*status/,
  );
  fails({ [active]: replace('## beta\n\n- `beta/', '## beta\n\n- `alpha/') }, /alpha\/do-y.*heading beta/);
  fails({ [active]: replace('## beta', '## gamma') }, /heading "gamma"/);
  fails({ [archive]: replace('`.claude/agents/alpha.md:3`', '`.claude/agents/zeta.md:3`') }, /zeta\.md/);
  fails({ [archive]: replace('`.claude/agents/alpha.md:3`', '`.claude/agents/alpha.md:7`') }, /alpha\.md:7.*blank/);
  fails({ [archive]: replace('`.claude/agents/alpha.md:3`', '`.claude/agents/alpha.md:99`') }, /alpha\.md:99.*past/);
  fails({ [archive]: replace('`check:gate`', '`check:nope`') }, /check:nope/);
  fails({ [archive]: replace('Stale after 2026-01-01-one.', 'Stale after 2026-01-07-none.') }, /2026-01-07-none/);
  fails({ [archive]: replace(' Addressed in #1.', ' Addressed in PR 1.') }, /line \d+.*lesson format/);
});

test('learnings: an [enforce: …] tag ends an active line; two or more refs need one, prose needs a reason', () => {
  const active = 'docs/agents/LEARNINGS.md';
  const archive = 'docs/agents/LEARNINGS-archive.md';
  const passes = (overrides) => {
    const res = run(tree(overrides), '--check');
    assert.equal(res.status, 0, res.out);
  };
  const tag = (to) => ({ [active]: replace('[enforce: test]', to) });
  for (const value of ['lint', 'test', 'hook', 'check']) passes(tag(`[enforce: ${value}]`));
  passes({
    [active]: replace(
      '(pre-retro: design pass 2026-01-01, 2026-01-02-two) [enforce: prose — a judgement no tool sees]',
      '(2026-01-02-two)',
    ),
  });
  fails(
    { [active]: replace(' [enforce: test]', '') },
    /line 9: `alpha\/do-x` cites 3 refs but has no \[enforce: …\] tag/,
  );
  fails(
    { [active]: replace(' [enforce: prose — a judgement no tool sees]', '') },
    /line 13: `beta\/do-y` cites 2 refs/,
  );
  fails(
    tag('[enforce: lnt]'),
    /line 9: \[enforce: lnt\] is not \[enforce: lint\|test\|hook\|check\] or \[enforce: prose — <reason>\], in lower case/,
  );
  fails(tag('[enforce: Lint]'), /line 9: \[enforce: Lint\] /);
  fails(tag('[Enforce: lint]'), /line 9: \[Enforce: lint\] /);
  fails(tag('[enforce:lint]'), /line 9: \[enforce:lint\] /);
  fails(tag('[enforce: lint] [enforce: test]'), /line 9: .*one \[enforce: …\] tag, at the end/);
  fails(tag('[enforce: lint] then more'), /line 9: .*one \[enforce: …\] tag, at the end/);
  fails({ [active]: replace('Do x (', 'Do x [enforce: lint] (') }, /line 9: .*one \[enforce: …\] tag, at the end/);
  fails(tag('[enforce: prose]'), /line 9: .*prose needs a reason/);
  fails(tag('[enforce: prose — ]'), /line 9: .*prose needs a reason/);
  fails(tag('[enforce: prose - a reason]'), /line 9: .*prose needs a reason/);
  fails(tag('[enforce: lint — because]'), /line 9: .*only prose takes a reason/);
  fails(tag('[enforce: prose — a [bracket] reason]'), /line 9: .*one \[enforce: …\] tag, at the end/);
  fails({ [active]: replace('## alpha', '## alpha [enforce: lint]') }, /line 7: \[enforce: lint\] .*only lessons/);
  fails({ [active]: replace('Header.', 'Header. [enforce: lint]') }, /line 3: \[enforce: lint\] .*only lessons/);
  fails(
    { [archive]: replace('Addressed in #1.', 'Addressed in #1. [enforce: lint]') },
    /LEARNINGS-archive\.md: line 7: `alpha\/old` is archived; drop its \[enforce: …\] tag/,
  );
});

test('learnings: renaming a cited retro file fails', () => {
  const root = tree();
  renameSync(join(root, 'docs/agents/retros/2026-01-01-one.md'), join(root, 'docs/agents/retros/2026-01-01-uno.md'));
  const res = run(root, '--check');
  assert.equal(res.status, 1);
  assert.match(res.out, /2026-01-01-one/);
});

test('seen counts: a wrong count or an unknown ID fails; refs to newer retros and pre-retro refs do not count', () => {
  const two = 'docs/agents/retros/2026-01-02-two.md';
  fails({ [two]: replace('Seen 2 times', 'Seen 3 times') }, /2026-01-02-two.*alpha\/do-x.*Seen 3.*2/);
  fails({ [two]: replace('Seen\n    1 time', 'Seen\n    2 times') }, /beta\/do-y.*Seen 2.*1/);
  fails({ [two]: replace('`alpha/do-x`', '`alpha/unknown`') }, /alpha\/unknown/);
  fails({ [two]: replace('`alpha/do-x`: do x. Seen 2 times.', '`alpha/do-x`: do x.') }, /alpha\/do-x.*Seen/);
  fails(
    { 'docs/agents/LEARNINGS.md': replace('(2026-01-01-one, 2026-01-02-two, ', '(2026-01-01-one, ') },
    /does not cite/,
  );
});

test('retros: a new retro fails closed on a Lessons variant or a lesson without an ID; legacy ones do not', () => {
  const two = 'docs/agents/retros/2026-01-02-two.md';
  const bold = (text) => text.replace('- Lessons:', '- **Lessons**:').replace('Seen 2 times', 'Seen 7 times');
  fails({ [two]: bold }, /2026-01-02-two\.md: needs one "- Lessons:".*\*\*Lessons\*\*/);
  fails({ [two]: replace('- Lessons:', '## Lessons') }, /2026-01-02-two\.md: needs one "- Lessons:"/);
  fails({ [two]: replace('`alpha/do-x`: do x.', 'alpha: do x.') }, /2026-01-02-two\.md: lesson "alpha: do x\..*ID/);
  fails(
    { [two]: replace('  - `alpha/do-x`', '  * alpha does x\n  - `alpha/do-x`') },
    /two\.md: lesson "alpha does x.*ID/,
  );
  fails({ [two]: replace('- Lessons:\n', '- Lessons:\n  1. `alpha/z` numbered.\n') }, /two\.md: text under/);
  fails({ 'docs/agents/retros/2026-01-04-four.md': '# Four\n\n- Went well: all\n' }, /2026-01-04-four\.md: needs one/);
  const flat = '# Four\n\n- Lessons:\n- lead: do x. Seen 1 time.\n- `lead/ui-pr-screenshots`: x. Seen 9 times.\n';
  fails({ 'docs/agents/retros/2026-01-04-four.md': flat }, /four\.md: "- Lessons:" has no "  - " lesson/);
  fails({ 'docs/agents/retros/2026-01-04-four.md': flat }, /four\.md: a "- " line or heading after "- Lessons:"/);
  const later = '# Four\n\n- Lessons: none\n\n## Notes\n\n  - `alpha/do-x`: do x. Seen 3 times.\n';
  fails({ 'docs/agents/retros/2026-01-04-four.md': later }, /four\.md: a "- " line or heading after "- Lessons:"/);
  fails({ [two]: replace('    1 time.\n', '    1 time.\n- Follow-ups: none\n') }, /two\.md: a "- " line or heading/);
  const legacy = {
    'docs/agents/retros/2026-12-03-sidebar.md': '# Sidebar\n\n- **Lessons**:\n  - planner: x. Seen 1.\n',
  };
  const res = run(tree(legacy), '--check');
  assert.equal(res.status, 0, res.out);
});

test('mcp pins: a local server needs an exact version; remote servers are skipped', () => {
  const mcp = (args, command = 'npx') =>
    JSON.stringify({ mcpServers: { context7: { type: 'http', url: 'https://x' }, playwright: { command, args } } });
  for (const ok of [
    ['@playwright/mcp@0.0.86', '--headless'],
    ['-y', 'shadcn@4.24.1', 'mcp'],
    ['@scope/name@1.2.3-beta.1'],
  ]) {
    const res = run(tree({ '.mcp.json': mcp(ok) }), '--check');
    assert.equal(res.status, 0, `${ok}: ${res.out}`);
  }
  assert.equal(run(tree({ '.mcp.json': mcp(['dlx', 'shadcn@4.24.1'], 'pnpm') }), '--check').status, 0);
  for (const bad of [['@playwright/mcp@latest'], ['shadcn@^4'], ['shadcn@4'], ['shadcn'], ['shadcn@4.x.1'], []])
    fails({ '.mcp.json': mcp(bad) }, /\.mcp\.json: server playwright runs .*not pinned to an exact version/);
  fails({ '.mcp.json': mcp(['server.mjs'], 'node') }, /server playwright runs "node", not npx/);
  fails({ '.mcp.json': mcp(['dlx', 'shadcn@latest'], '/usr/local/bin/pnpm') }, /runs "shadcn@latest"/);
});

test('retros that cite a PR after #120 need one "- Metrics:" line before "- Lessons:"', () => {
  const five = 'docs/agents/retros/2027-01-01-five.md';
  const metrics = '- Metrics: 2026-12-31..2027-01-01 (`metrics.mjs`)\n  - PRs merged: 0.\n';
  const res = run(tree({ [five]: `# Five (#121)\n\n- Outcome: merged\n${metrics}- Lessons: none\n` }), '--check');
  assert.equal(res.status, 0, res.out);
  fails({ [five]: '# Five (#121)\n\n- Outcome: merged\n- Lessons: none\n' }, /five\.md: needs one "- Metrics: …" line/);
  fails(
    { [five]: `# Five, #119 and #121\n\n${metrics}${metrics}- Lessons: none\n` },
    /five\.md: needs one "- Metrics: …"/,
  );
  fails({ [five]: `# Five (#121)\n\n## Metrics\n\n${metrics}- Lessons: none\n` }, /five\.md: needs one "- Metrics: …"/);
  fails({ [five]: '# Five (#121)\n\n- Metrics:\n- Lessons: none\n' }, /five\.md: needs one "- Metrics: …"/);
  fails(
    { [five]: `# Five (#121)\n\n- Lessons: none\n${metrics}` },
    /five\.md: "- Metrics:" must come before "- Lessons:"/,
  );
  // A retro that cites only PRs up to #120 is exempt, whatever its date.
  const old = run(tree({ [five]: '# Old (#118, #120), not `&#8722;` or a#999\n\n- Lessons: none\n' }), '--check');
  assert.equal(old.status, 0, old.out);
});

test('--stale orders retros by date, then by name without git, then by commit time with git', () => {
  const zeta = { 'docs/agents/retros/2026-01-03-zeta.md': '# Zeta\n' };
  const stale = (root, n) => run(root, '--stale', String(n));
  const noGit = tree(zeta);
  const one = stale(noGit, 1);
  assert.equal(one.status, 0, one.out);
  assert.match(one.out, /alpha\/do-x .*Stale after 2026-01-03-three\./);
  assert.match(one.out, /beta\/do-y .*Stale after 2026-01-02-two\./);
  assert.match(
    stale(noGit, 0).out,
    /among the 0 newest cites \(\)\n.*alpha\/do-x.*\n.*beta\/do-y/,
    '--stale 0 means 0',
  );
  const two = stale(noGit, 2);
  assert.doesNotMatch(two.out, /alpha\/do-x/);
  assert.match(two.out, /beta\/do-y/);

  // With git, the retro committed later is newer: zeta first, then three.
  const withGit = tree(zeta);
  const git = (date, ...args) =>
    execFileSync('git', ['-C', withGit, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
      env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
    });
  git('', 'init', '-q');
  git('', 'add', '.');
  git('', 'reset', '-q', 'docs/agents/retros/2026-01-03-three.md');
  git('2026-01-03T10:00:00Z', 'commit', '-q', '-m', 'a');
  const later = stale(withGit, 1);
  assert.doesNotMatch(later.out, /alpha\/do-x/, 'uncommitted three counts as the newest');
  git('', 'add', '.');
  git('2026-01-03T11:00:00Z', 'commit', '-q', '-m', 'b');
  assert.doesNotMatch(stale(withGit, 1).out, /alpha\/do-x/, 'three, committed after zeta, is the newest');
});

test('--write regenerates the README block and is idempotent', () => {
  const root = tree({ 'docs/agents/README.md': replace('Alpha work', 'Old text') });
  assert.equal(run(root, '--check').status, 1);
  assert.equal(run(root, '--write').status, 0);
  const once = readFileSync(join(root, 'docs/agents/README.md'), 'utf8');
  assert.match(once, /\| `alpha` +\| sonnet +\| Read, Grep +\| none +\| Alpha work +\| nothing +\|/);
  assert.match(once, /\| `beta` +\| opus +\| Read, Edit +\| context7 \(T0\), playwright \(T0\/T1, 2 tools\) +\|/);
  const res = run(root, '--check');
  assert.equal(res.status, 0, res.out);
  run(root, '--write');
  assert.equal(readFileSync(join(root, 'docs/agents/README.md'), 'utf8'), once);
});

test('--write names a plugin server without its plugin prefix and counts a subset of its tools', () => {
  const tools = 'tools: Read, Grep, mcp__plugin_sentry_sentry__search_issues, mcp__plugin_sentry_sentry__find_releases';
  const root = tree({ '.claude/agents/alpha.md': replace('tools: Read, Grep', tools) });
  assert.equal(run(root, '--write').status, 0);
  const text = readFileSync(join(root, 'docs/agents/README.md'), 'utf8');
  assert.match(text, /\| `alpha` +\| sonnet +\| Read, Grep +\| sentry \(T0, 2 tools\) +\|/);
  const res = run(root, '--check');
  assert.equal(res.status, 0, res.out);
});

test('the real repo passes --check', () => {
  const res = run(null, '--check');
  assert.equal(res.status, 0, res.out);
});
