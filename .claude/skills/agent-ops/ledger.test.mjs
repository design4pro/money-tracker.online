// Tests for ledger.mjs: `node --test .claude/skills/agent-ops/ledger.test.mjs`.
// Fixtures are inline strings, so the formatter never rewrites them.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { derivedStatus, formatLedger, parseRunRecord, pickPerSlug } from './ledger.mjs';

const SHA = 'a'.repeat(40);
const BLOCK = {
  slug: 'demo-task',
  branch: 'feat/demo-task',
  pr: '133',
  status: 'in_review',
  repairs: '1/2',
  active_cycle: '1',
  verifier: `rounds=2 verdict=PASS sha=${SHA}`,
  ui_critic: 'n/a',
  next: 'Rafał merges the PR',
};
/** A run file: the block from BLOCK plus overrides (null drops a key), then a body. */
const file = (overrides = {}, body = '\n# demo-task: durable run\n') => {
  const lines = Object.entries({ ...BLOCK, ...overrides })
    .filter(([, v]) => v !== null)
    .map(([k, v]) => `${k}: ${v}`);
  return `---\n${lines.join('\n')}\n---\n${body}`;
};
const NAME = 'demo-task.run.md';
const ok = (text, name = NAME) => {
  const res = parseRunRecord(text, name);
  assert.ok(res.record, JSON.stringify(res));
  return res.record;
};
const bad = (text, pattern, name = NAME) => {
  const res = parseRunRecord(text, name);
  assert.ok(res.problems?.length, `expected problems, got ${JSON.stringify(res)}`);
  assert.match(res.problems.join('\n'), pattern);
};

test('a filled block parses into typed fields', () => {
  assert.deepEqual(ok(file()), {
    slug: 'demo-task',
    branch: 'feat/demo-task',
    pr: 133,
    status: 'in_review',
    repairs: 1,
    activeCycle: 1,
    verifier: { rounds: 2, verdict: 'PASS', sha: SHA },
    uiCritic: 'n/a',
    next: 'Rafał merges the PR',
  });
  const r = ok(file({ pr: 'none', active_cycle: 'none', verifier: 'none', ui_critic: 'none', repairs: '0/2' }));
  assert.equal(r.pr, null);
  assert.equal(r.activeCycle, null);
  assert.equal(r.verifier, null);
  assert.equal(r.uiCritic, null);
  assert.equal(r.repairs, 0);
});

test('the run template filled with real values parses', async () => {
  const { readFileSync } = await import('node:fs');
  const template = readFileSync(new URL('../../../docs/agents/templates/run.md', import.meta.url), 'utf8');
  const filled = template
    .replace('slug: <slug>', 'slug: demo-task')
    .replace('branch: <branch>', 'branch: feat/demo-task');
  const r = ok(filled);
  assert.equal(r.status, 'todo');
  assert.equal(r.uiCritic, 'n/a');
});

test('no block is legacy; an empty file or an unclosed block is a problem', () => {
  assert.deepEqual(parseRunRecord('# old: durable run\n\n- Stage: verify\n', NAME), { legacy: true });
  bad('', /empty/);
  bad('   \n', /empty/);
  bad(`---\nslug: demo-task\nbranch: feat/x\n`, /not closed/);
});

test('CRLF line ends and a UTF-8 BOM are accepted', () => {
  ok(
    file()
      .replace(/^---\n/, '--- \n')
      .replace('\n---\n\n#', '\n---\t\n\n#'),
  );
  ok(file().replace(/\n/g, '\r\n'));
  ok(`\uFEFF${file()}`);
});

test("oxfmt's single quotes and double quotes are unquoted; ' #' and ': ' in a plain value are problems", () => {
  assert.equal(ok(file({ next: "'Rafał: merge PR #133'" })).next, 'Rafał: merge PR #133');
  assert.equal(ok(file({ next: '"Rafał: merge PR #133"' })).next, 'Rafał: merge PR #133');
  assert.equal(ok(file({ next: "'it''s mine'" })).next, "it's mine");
  bad(file({ next: 'merge PR #133 now' }), /next.*' #'.*quote/);
  bad(file({ next: 'Rafał: merge' }), /next.*': '.*quote/);
  bad(file({ next: '"say \\"hi\\""' }), /next.*escape/);
  bad(file({ next: "'unclosed" }), /next.*quote/);
});

test('keys: duplicate, unknown (also __proto__ and constructor), missing, malformed line', () => {
  bad(file({}, '').replace('status: in_review', 'status: in_review\nstatus: done'), /status.*twice/);
  bad(file().replace('status: in_review', 'status: in_review\nowner: lead'), /unknown key "owner"/);
  bad(file().replace('status: in_review', 'status: in_review\n__proto__: x'), /unknown key "__proto__"/);
  bad(file().replace('status: in_review', 'status: in_review\nconstructor: x'), /unknown key "constructor"/);
  bad(file({ next: null }), /missing key "next"/);
  bad(file().replace('status: in_review', '  status: in_review'), /line 5.*key: value/);
  bad(file().replace('status: in_review', 'Status: in_review'), /line 5.*key: value/);
  assert.equal(parseRunRecord(file().replace('status: in_review', '__proto__: x'), NAME).record, undefined);
  assert.equal({}.polluted, undefined);
});

test('slug must equal the file stem', () => {
  bad(file({ slug: 'other' }), /slug "other".*demo-task/);
  ok(file(), '/abs/path/docs/plans/demo-task.run.md');
  bad(file(), /slug/, 'demo-task.md');
});

test('status outside the set, or in another case, fails', () => {
  for (const status of ['todo', 'in_progress', 'in_review', 'blocked', 'waiting_on_rafal', 'done', 'canceled'])
    ok(file({ status }));
  bad(file({ status: 'verify' }), /status "verify"/);
  bad(file({ status: 'Done' }), /status "Done"/);
  bad(file({ status: '' }), /status/);
});

test('repairs and active_cycle', () => {
  for (const repairs of ['3/2', '1/3', '01/2', '-1/2', '1 / 2', '1/2/2']) bad(file({ repairs }), /repairs/);
  bad(file({ repairs: '1/2', active_cycle: '2' }), /active_cycle 2.*repairs 1/);
  bad(file({ repairs: '0/2', active_cycle: '1' }), /active_cycle 1.*repairs 0/);
  bad(file({ active_cycle: '0' }), /active_cycle/);
  bad(file({ active_cycle: '3', repairs: '2/2' }), /active_cycle/);
  ok(file({ repairs: '2/2', active_cycle: '2' }));
});

test('pr is none or a positive integer', () => {
  for (const pr of ['#12', '0', '12a', '-3', '012', '']) bad(file({ pr }), /pr/);
});

test('verifier and ui_critic', () => {
  for (const sha of ['a'.repeat(7), 'A'.repeat(40), 'a'.repeat(41), 'g'.repeat(40)])
    bad(file({ verifier: `rounds=1 verdict=PASS sha=${sha}` }), /verifier/);
  bad(file({ verifier: `rounds=1 verdict=pass sha=${SHA}` }), /verifier/);
  bad(file({ verifier: `rounds=-1 verdict=PASS sha=${SHA}` }), /verifier/);
  bad(file({ verifier: `rounds=0 verdict=PASS sha=${SHA}` }), /verifier/);
  bad(file({ verifier: `verdict=PASS rounds=1 sha=${SHA}` }), /verifier/);
  bad(file({ verifier: 'n/a' }), /verifier/);
  assert.deepEqual(ok(file({ ui_critic: `rounds=3 verdict=FAIL sha=${SHA}` })).uiCritic, {
    rounds: 3,
    verdict: 'FAIL',
    sha: SHA,
  });
  bad(file({ ui_critic: 'N/A' }), /ui_critic/);
});

test('branch and next must be one non-empty token / line', () => {
  bad(file({ branch: 'feat/a b' }), /branch/);
  bad(file({ branch: '' }), /branch/);
  bad(file({ next: '' }), /next/);
});

test('a later --- in the body is ignored, and every problem is reported at once', () => {
  ok(file({}, '\n# body\n\n---\n\nstatus: nonsense\n'));
  const res = parseRunRecord(file({ status: 'x', pr: 'y' }), NAME);
  assert.equal(res.problems.length, 2, res.problems.join('\n'));
});

test('odd input never throws', () => {
  for (const input of [undefined, null, 42, '---', '---\n---', '---\n:\n---', '\uFEFF', '---\r\n---\r\n'])
    assert.doesNotThrow(() => parseRunRecord(input, NAME));
  assert.doesNotThrow(() => parseRunRecord(file(), undefined));
});

// The listing: readRunRecords and the CLI, against temp dirs and a temp git repo.
const SCRIPT = fileURLToPath(new URL('./ledger.mjs', import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'ledger-test-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
let dirs = 0;
/** A root with docs/plans/<name> files. */
function plans(files) {
  const root = join(tmp, `r${dirs++}`);
  mkdirSync(join(root, 'docs/plans'), { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, 'docs/plans', name), text);
  return root;
}
const rec = (slug, overrides = {}) => file({ slug, branch: `feat/${slug}`, ...overrides });
const cli = (...args) => {
  const res = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
  return { status: res.status, out: res.stdout, err: res.stderr };
};
const git = (root, ...args) =>
  execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

const FIVE = {
  'alpha.run.md': rec('alpha', { status: 'in_progress', next: 'implementer runs phase 2' }),
  'beta.run.md': rec('beta', { status: 'waiting_on_rafal', next: 'Rafał merges' }),
  'gamma.run.md': rec('gamma', { status: 'blocked', next: 'Rafał picks an option' }),
  'old.run.md': '# old: durable run\n\n- Stage: verify\n',
  'broken.run.md': rec('broken', { status: 'verify' }),
  'notes.md': 'not a run file\n',
};

test('the table, the waiting view and the problems, from the working tree', () => {
  const res = cli('--root', plans(FIVE));
  assert.equal(res.status, 0, res.err);
  const [table, waiting, problems] = res.out.split(/^## /m);
  assert.match(table, /^\| slug +\| status +\| repairs \| PR +\| last PASS SHA/m);
  assert.match(
    table,
    /^\| alpha +\| in_progress +\| 1\/2 +\| #133 \| verifier aaaaaaa, ui-critic n\/a \| implementer runs phase 2 \|$/m,
  );
  assert.doesNotMatch(table, /old|broken|notes/);
  assert.match(waiting, /^Waiting on Rafał\n/);
  assert.match(waiting, /^- beta \(waiting_on_rafal\): Rafał merges$/m);
  assert.match(waiting, /^- gamma \(blocked\): Rafał picks an option$/m);
  assert.doesNotMatch(waiting, /alpha/);
  assert.match(problems, /^- working tree: docs\/plans\/old\.run\.md — no run block \(legacy record\)$/m);
  assert.match(problems, /^- working tree: docs\/plans\/broken\.run\.md — status "verify"/m);
  assert.doesNotMatch(problems, /notes/);
});

test('--format json carries the same three lists', () => {
  const res = cli('--root', plans(FIVE), '--format', 'json');
  assert.equal(res.status, 0, res.err);
  const out = JSON.parse(res.out);
  assert.deepEqual(
    out.records.map((r) => r.slug),
    ['alpha', 'beta', 'gamma'],
  );
  assert.deepEqual(
    out.waiting.map((r) => r.slug),
    ['beta', 'gamma'],
  );
  assert.deepEqual(
    out.problems.map((p) => p.file),
    ['docs/plans/broken.run.md', 'docs/plans/old.run.md'],
  );
});

test('an empty plans folder, or none, lists nothing and exits 0', () => {
  const res = cli('--root', plans({}));
  assert.equal(res.status, 0, res.err);
  assert.match(res.out, /^No run records\.$/m);
  const bare = join(tmp, 'bare');
  mkdirSync(bare, { recursive: true });
  assert.equal(cli('--root', bare).status, 0);
});

test('a dangling symlink or a folder named *.run.md is a problem, not a crash', () => {
  const root = plans({ 'alpha.run.md': rec('alpha') });
  symlinkSync(join(root, 'docs/plans/missing.md'), join(root, 'docs/plans/dangling.run.md'));
  mkdirSync(join(root, 'docs/plans/folder.run.md'));
  const res = cli('--root', root);
  assert.equal(res.status, 0, res.err);
  assert.match(res.out, /^\| alpha +\| in_review /m);
  assert.match(res.out, /^- working tree: docs\/plans\/dangling\.run\.md — unreadable \(ENOENT\)$/m);
  assert.match(res.out, /^- working tree: docs\/plans\/folder\.run\.md — unreadable \(EISDIR\)$/m);
});

test('a --root that does not exist exits 2 with one line', () => {
  const res = cli('--root', join(tmp, 'does-not-exist'));
  assert.equal(res.status, 2);
  assert.equal(res.out, '');
  assert.match(res.err, /^ledger: --root ".*does-not-exist" is not a directory\n$/);
});

test('--ref reads the committed files, not the working tree; a missing ref exits 1 with one line', () => {
  const root = plans({ 'alpha.run.md': rec('alpha', { status: 'in_review' }) });
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'fixtures');
  writeFileSync(join(root, 'docs/plans/alpha.run.md'), rec('alpha', { status: 'done' }));
  writeFileSync(join(root, 'docs/plans/extra.run.md'), rec('extra'));
  const res = cli('--root', root, '--ref', 'main');
  assert.equal(res.status, 0, res.err);
  assert.match(res.out, /^\| alpha +\| in_review /m);
  assert.doesNotMatch(res.out, /extra/);
  assert.match(cli('--root', root).out, /^\| alpha +\| done /m);
  const missing = cli('--root', root, '--ref', 'nope/branch');
  assert.equal(missing.status, 1);
  assert.equal(missing.err.trim().split('\n').length, 1, missing.err);
  assert.match(missing.err, /nope\/branch.*does not resolve/);
  assert.doesNotMatch(missing.err, /at .*\.mjs/);
});

test('slug precedence across refs: the record on its own branch wins, else the first ref listed', () => {
  const root = plans({ 'alpha.run.md': rec('alpha', { status: 'in_progress', next: 'from main' }) });
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'main');
  git(root, 'checkout', '-q', '-b', 'feat/alpha');
  writeFileSync(join(root, 'docs/plans/alpha.run.md'), rec('alpha', { status: 'in_review', next: 'from branch' }));
  writeFileSync(join(root, 'docs/plans/beta.run.md'), rec('beta', { branch: 'feat/elsewhere', next: 'beta branch' }));
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'branch');
  git(root, 'checkout', '-q', '-b', 'other');
  writeFileSync(join(root, 'docs/plans/beta.run.md'), rec('beta', { branch: 'feat/elsewhere', next: 'beta other' }));
  git(root, 'commit', '-qam', 'other');
  const res = cli('--root', root, '--ref', 'main', '--ref', 'feat/alpha', '--ref', 'other');
  assert.equal(res.status, 0, res.err);
  assert.match(res.out, /^\| alpha .*from branch \|$/m);
  assert.match(res.out, /^\| beta .*beta branch \|$/m);
  assert.doesNotMatch(res.out, /from main|beta other/);
});

test('pickPerSlug drops the problems of a slug that has a valid record elsewhere', () => {
  const good = { record: { slug: 'a', branch: 'feat/a' } };
  const picked = pickPerSlug([
    { slug: 'a', ref: 'origin/develop', file: 'docs/plans/a.run.md', result: { legacy: true } },
    { slug: 'a', ref: 'origin/feat/x', file: 'docs/plans/a.run.md', result: good },
    { slug: 'b', ref: 'origin/develop', file: 'docs/plans/b.run.md', result: { legacy: true } },
    { slug: 'b', ref: 'origin/feat/b', file: 'docs/plans/b.run.md', result: { legacy: true } },
  ]);
  assert.deepEqual(
    picked.map((e) => `${e.slug} ${e.ref}`),
    ['a origin/feat/x', 'b origin/develop'],
  );
});

test('usage errors exit 2', () => {
  for (const args of [['--bogus'], ['--ref'], ['--ref', '--gh'], ['--ref', '-x'], ['--format', 'xml'], ['--root']])
    assert.equal(cli(...args).status, 2, args.join(' '));
});

test('derivedStatus adds what the PR state implies (--gh)', () => {
  assert.equal(derivedStatus('in_review', 'MERGED'), 'in_review → done (PR merged)');
  assert.equal(derivedStatus('done', 'MERGED'), 'done');
  assert.equal(derivedStatus('in_progress', 'CLOSED'), 'in_progress → canceled (PR closed)');
  assert.equal(derivedStatus('canceled', 'CLOSED'), 'canceled');
  assert.equal(derivedStatus('in_review', 'OPEN'), 'in_review');
  assert.equal(derivedStatus('in_review', undefined), 'in_review');
});

test('formatLedger escapes pipes in next and shows FAIL and missing reviews as -', () => {
  const record = {
    slug: 's',
    status: 'in_review',
    repairs: 0,
    pr: null,
    verifier: { rounds: 1, verdict: 'FAIL', sha: SHA },
    uiCritic: null,
    next: 'a | b',
  };
  const out = formatLedger({ records: [{ record, ref: 'working tree', status: 'in_review' }], problems: [] });
  assert.match(out, /^\| s +\| in_review \| 0\/2 +\| none \| verifier -, ui-critic - +\| a \\\| b \|$/m);
});
