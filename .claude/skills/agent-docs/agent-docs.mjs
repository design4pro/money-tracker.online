#!/usr/bin/env node
// Lints the agent team's docs and generates the README agent table. Node built-ins only.
//   node .claude/skills/agent-docs/agent-docs.mjs --check     exit 1 with one line per problem
//   node .claude/skills/agent-docs/agent-docs.mjs --write     regenerate the README agent table
//   node .claude/skills/agent-docs/agent-docs.mjs --stale [N] list decay candidates (default 8), exit 0
//   --root <dir> runs against another tree (the tests use it).
// Frontmatter parsing fails closed: anything outside the allowlisted keys and one-line forms is an error.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const STALE_AFTER = 8;
// A retro that cites a PR numbered above this needs a "- Metrics:" field (.claude/skills/agent-ops/metrics.mjs). #120
// was the next PR number when the field was added, so no retro written before it fails; keep it equal to
// MARKER_AFTER_PR in metrics.mjs.
const METRICS_AFTER_PR = 120;
const KEYS = ['name', 'description', 'model', 'tools', 'disallowedTools', 'skills'];
const [START, END] = ['<!-- agent-docs:team:start -->', '<!-- agent-docs:team:end -->'];
const HANDOFF = '.claude/skills/agent-handoff';
const RETRO = /^\d{4}-\d{2}-\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const STATUS = String.raw`Addressed in (?:#\d+|\x60[^\x60]+\x60)\.|Covered by \x60([^\x60]+)\x60\.|Stale after (\S+)\.`;
const LESSON = new RegExp(
  String.raw`^- \x60([a-z][a-z-]*)\/([a-z0-9]+(?:-[a-z0-9]+)*)\x60 (.+?) \(([^()]+)\)(?: (${STATUS}))?$`,
);
// An active lesson may end with the mechanism meant to enforce it; one citing two or more refs must name one.
const TAG = / (\[\s*enforce\b[^\]]*\])$/i;
const ENFORCE = /^\[enforce: (lint|test|hook|check|prose)(.*)\]$/;
const TAG_HELP = '[enforce: lint|test|hook|check] or [enforce: prose — <reason>]';

const args = process.argv.slice(2);
const opt = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const root = resolve(opt('--root') ?? fileURLToPath(new URL('../../..', import.meta.url)));
const problems = [];
const problem = (file, message) => problems.push(`${file}: ${message}`);
const exists = (rel) => existsSync(join(root, rel));
const read = (rel) => (exists(rel) ? readFileSync(join(root, rel), 'utf8') : '');
const list = (dir, ext) => (exists(dir) ? readdirSync(join(root, dir)).sort() : []).filter((f) => f.endsWith(ext));
const cells = (line) => line.split('|').map((c) => c.trim());
const allow = 'extend the allowlist after checking the Claude Code docs';

/** Splits "a, Agent(b, c), d" at top-level commas. */
const items = (value) => (value.replace(/^\[|\]$/g, '').match(/[^,(]+(?:\([^)]*\))?[^,]*/g) ?? []).map((s) => s.trim());

function frontmatter(file, text) {
  const lines = text.split('\n');
  const end = lines.indexOf('---', 1);
  if (lines[0] !== '---' || end < 0) return (problem(file, 'no frontmatter between --- lines'), {});
  const fm = {};
  for (const line of lines.slice(1, end)) {
    const m = line.match(/^([A-Za-z]+): (.+)$/);
    if (!m) problem(file, `frontmatter line "${line}" is not "key: value" on one line; ${allow}`);
    else if (!KEYS.includes(m[1])) problem(file, `frontmatter key "${m[1]}" is not allowed; ${allow}`);
    else if (m[1] in fm) problem(file, `frontmatter key "${m[1]}" appears twice`);
    else {
      const v = m[2].trim();
      const ok = v.startsWith('[')
        ? /^\[[^[\]{}]*\]$/.test(v)
        : /^"[^"]*"$|^'[^']*'$/.test(v) || !(/^[|>&*!{}[\]%@`,?'"-]/.test(v) || /[:#\t]/.test(v));
      if (ok) fm[m[1]] = v.replace(/^(["'])(.*)\1$/, '$2');
      else problem(file, `frontmatter "${m[1]}" has a form other than a one-line scalar or [a, b] list; ${allow}`);
    }
  }
  return fm;
}

/** The rows of the first table under `## <heading>`, as arrays of trimmed cells. */
function table(text, heading) {
  const at = text.indexOf(`\n## ${heading}\n`);
  if (at < 0) return [];
  const rows = [];
  for (const line of text.slice(at).split('\n').slice(2)) {
    if (line.startsWith('|')) rows.push(cells(line).slice(1, -1));
    else if (rows.length || line.startsWith('#')) break;
  }
  return rows.slice(2);
}

// Agents and the lead's team.
const agents = {};
for (const f of list('.claude/agents', '.md')) {
  const file = `.claude/agents/${f}`;
  const fm = (agents[f.slice(0, -3)] = frontmatter(file, read(file)));
  if (fm.name !== undefined && fm.name !== f.slice(0, -3))
    problem(file, `name "${fm.name}" differs from the file name`);
  for (const skill of items(fm.skills ?? ''))
    if (!exists(`.claude/skills/${skill}/SKILL.md`)) problem(file, `skills: ${skill} is not in .claude/skills/`);
}
for (const required of ['.claude/agents/lead.md', 'docs/agents/LEARNINGS.md', 'docs/agents/LEARNINGS-archive.md'])
  if (!exists(required)) problem(required, 'is missing (is --root the repo root?)');
const lead = read('.claude/agents/lead.md');
const teamRows = table(lead, 'Team').map(([agent, use, writes]) => ({ name: agent.replace(/`/g, ''), use, writes }));
const fromTools = new Set(items(agents.lead?.tools?.match(/Agent\(([^)]*)\)/)?.[1] ?? ''));
const fromTable = new Set(teamRows.map((r) => r.name));
const fromFiles = new Set(Object.keys(agents).filter((n) => n !== 'lead'));
for (const name of new Set([...fromTools, ...fromTable, ...fromFiles])) {
  for (const [set, where] of [
    [fromTools, "the lead's Agent(...) list"],
    [fromTable, "the lead's Team table"],
    [fromFiles, '.claude/agents/'],
  ])
    if (!set.has(name)) problem('.claude/agents/lead.md', `${name} is missing from ${where}`);
}

// MCP tiers: every agent has a tools: allowlist (without one it inherits every MCP tool in the session), every
// granted mcp__ tool is listed as T0 or T1, and only a server whose listed tools are all T0 is granted whole (`__*`).
const tiersText = read(`${HANDOFF}/mcp.md`);
const tiers = {};
for (const [, tier, body] of tiersText.matchAll(/^## (T\d)\b[^\n]*\n([\s\S]*?)(?=^## |(?![\s\S]))/gm))
  for (const [, name] of body.matchAll(/`(mcp__[^`]+)`/g)) tiers[name] = tier;
const notAllT0 = (prefix) => Object.entries(tiers).some(([t, tier]) => tier !== 'T0' && t.startsWith(prefix));
const granted = (fm) => items(fm.tools ?? '').filter((t) => t.startsWith('mcp__'));
for (const [name, fm] of Object.entries(agents)) {
  const file = `.claude/agents/${name}.md`;
  if (fm.tools === undefined) problem(file, 'has no tools: allowlist, so it inherits every MCP tool in the session');
  for (const tool of granted(fm)) {
    if (!tiersText) problem(file, `grants ${tool}, but there is no tier table (${HANDOFF}/mcp.md)`);
    else if (tiers[tool] === 'T2') problem(file, `grants ${tool}, which mcp.md lists as T2 (user only)`);
    else if (!['T0', 'T1'].includes(tiers[tool]))
      problem(file, `grants ${tool}, which mcp.md does not list as T0 or T1`);
    else if (tool.endsWith('__*') && notAllT0(tool.slice(0, -1)))
      problem(file, `grants ${tool}, but only a server whose tools are all T0 may be granted whole; list the tools`);
  }
}

/** "context7 (T0)", "sentry (T0, 4 tools)", "playwright (T0/T1, 22 tools)": one entry per granted server. */
function mcpCell(fm) {
  const byServer = Map.groupBy(granted(fm), (t) => t.split('__')[1]);
  const cell = [...byServer].map(([server, tools]) => {
    const tier = [...new Set(tools.map((t) => tiers[t] ?? '?'))].sort().join('/');
    const whole = tools.includes(`mcp__${server}__*`);
    const extra = whole ? '' : `, ${tools.length} tool${tools.length > 1 ? 's' : ''}`;
    return `${server.replace(/^plugin_[^_]+_/, '')} (${tier}${extra})`;
  });
  return cell.join(', ') || 'none';
}

// README: the generated team table and the .mcp.json servers.
function teamTable() {
  const rows = teamRows.map(({ name, use, writes }) => {
    const fm = agents[name] ?? {};
    const tools = fm.tools ? items(fm.tools).filter((t) => !t.startsWith('mcp__')) : null;
    return [
      `\`${name}\``,
      fm.model ?? 'inherit',
      tools
        ? tools.map((t) => t.replace(/\(.*\)$/, '')).join(', ')
        : fm.disallowedTools
          ? `all except ${fm.disallowedTools}`
          : 'all',
      tools ? mcpCell(fm) : 'all (inherited)',
      use,
      writes,
    ];
  });
  const head = ['Agent', 'Model', 'Tools (built-ins)', 'MCP', 'Use it for', 'Writes'];
  const widths = head.map((h, i) => Math.max(3, h.length, ...rows.map((r) => r[i].length)));
  const line = (cells) => `| ${cells.map((c, i) => c.padEnd(widths[i])).join(' | ')} |`;
  return [line(head), line(widths.map((w) => '-'.repeat(w))), ...rows.map(line)].join('\n');
}
const README = 'docs/agents/README.md';
const readme = read(README);
const [from, to] = [readme.indexOf(START), readme.indexOf(END)];
/** The table rows, cells trimmed and separator cells cut to one `-`, so column widths do not matter. */
const normal = (text) =>
  (text.match(/^\|.*$/gm) ?? [])
    .join('\n')
    .replace(/ *\| */g, '|')
    .replace(/\|-+(?=\|)/g, '|-');
if (from < 0 || to < from) problem(README, `the ${START} and ${END} markers are missing`);
else if (normal(readme.slice(from, to)) !== normal(teamTable()))
  problem(README, 'the agent table differs from what --write generates');
const toolsSection = readme.split(/\n## /).find((s) => s.startsWith('Tools\n')) ?? '';
let mcpServers = {};
try {
  mcpServers = JSON.parse(read('.mcp.json') || '{}').mcpServers ?? {};
} catch {
  problem('.mcp.json', 'is not valid JSON');
}
for (const s of Object.keys(mcpServers))
  if (!new RegExp(`\\b${s}\\b`).test(toolsSection))
    problem(README, `.mcp.json server ${s} is not named in the Tools section`);
// A local (command) server runs its package with the user's rights, so it is pinned to an exact version. Only package
// runners are read; any other command fails closed.
const PINNED = /^(@[\w.-]+\/)?[\w.-]+@\d+\.\d+\.\d+(-[\w.]+)?$/;
for (const [name, server] of Object.entries(mcpServers)) {
  if (server?.command === undefined) continue;
  const argv = [server.command, ...(Array.isArray(server.args) ? server.args : [])].map(String);
  const runner = argv[0].replace(/^.*\//, '');
  const words = argv.slice(1).filter((a) => !a.startsWith('-'));
  const pkg = /^(npx|bunx|uvx)$/.test(runner)
    ? words[0]
    : /^(pnpm|yarn)$/.test(runner) && words[0] === 'dlx'
      ? words[1]
      : null;
  if (pkg === null)
    problem(
      '.mcp.json',
      `server ${name} runs "${argv[0]}", not npx, bunx, uvx or pnpm/yarn dlx, so its version cannot be checked`,
    );
  else if (!PINNED.test(pkg ?? ''))
    problem('.mcp.json', `server ${name} runs "${pkg}", which is not pinned to an exact version (name@x.y.z)`);
}

// Cross-references from the prompts and the handoff skill.
const checkIds = new Set([...read(`${HANDOFF}/checks.md`).matchAll(/^## (check:[a-z-]+)$/gm)].map((m) => m[1]));
const refFiles = [
  ...list('.claude/agents', '.md').map((f) => `.claude/agents/${f}`),
  ...list(HANDOFF, '.md').map((f) => `${HANDOFF}/${f}`),
];
for (const file of refFiles) {
  const text = read(file);
  for (const [id] of text.matchAll(/check:[a-z][a-z-]*[a-z]/g))
    if (!checkIds.has(id)) problem(file, `${id} is not a heading in ${HANDOFF}/checks.md`);
  if (file.startsWith('.claude/agents/'))
    for (const [path] of text.matchAll(/\.claude\/skills\/[^\s`'"()<>,;]+/g))
      if (!path.includes('*') && !exists(path.replace(/[.:]+$/, ''))) problem(file, `${path} does not exist`);
}

// Retros, in order: date in the name, then the commit that added the file (uncommitted last), then the name.
const retros = list('docs/agents/retros', '.md').map((f) => f.slice(0, -3));
const added = {};
try {
  const log = execFileSync(
    'git',
    ['-C', root, 'log', '--diff-filter=A', '--format=%x00%ct', '--name-only', '--', 'docs/agents/retros'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
  );
  for (const entry of log.split('\0').filter(Boolean)) {
    const [time, ...files] = entry.trim().split('\n');
    for (const f of files) added[f.replace(/^.*\//, '').replace(/\.md$/, '')] = Number(time);
  }
} catch {
  // Without git every retro is uncommitted, so the name breaks ties.
}
const time = (r) => added[r] ?? Infinity;
retros.sort((a, b) => a.slice(0, 10).localeCompare(b.slice(0, 10)) || time(a) - time(b) || (a < b ? -1 : 1));
const rank = Object.fromEntries(retros.map((r, i) => [r, i]));

// LEARNINGS and its archive.
const lessons = {};
for (const [file, archive] of [
  ['docs/agents/LEARNINGS.md', false],
  ['docs/agents/LEARNINGS-archive.md', true],
]) {
  let heading = null;
  for (const [i, text] of read(file).split('\n').entries()) {
    const at = `line ${i + 1}`;
    const tag = text.match(TAG)?.[1];
    const line = tag ? text.slice(0, -tag.length - 1) : text;
    const m = line.match(LESSON);
    if (tag && (heading === null || !line.startsWith('- ')))
      problem(file, `${at}: ${tag} is on a heading or text line; only lessons take a tag, at the end of the line`);
    if (line.startsWith('## ')) {
      heading = line.slice(3);
      if (heading !== 'all' && !(heading in agents))
        problem(file, `${at}: heading "${heading}" is not an agent or "all"`);
      continue;
    }
    if (heading === null || line === '') continue;
    if (!line.startsWith('- ')) problem(file, `${at} is not a lesson, heading or blank line (a wrapped lesson?)`);
    else if (!m) problem(file, `${at} does not match the lesson format in .claude/skills/agent-docs/SKILL.md`);
    if (/\[\s*enforce\b/i.test(line))
      problem(file, `${at}: use one [enforce: …] tag, at the end of the line, with no ] in its reason`);
    if (!m) continue;
    const [, agent, slug, , refText, status, covered, staleAfter] = m;
    const id = `${agent}/${slug}`;
    if (lessons[id]) problem(file, `${at}: \`${id}\` appears more than once across LEARNINGS and its archive`);
    lessons[id] = { refs: refText.split(', '), archive };
    if (agent !== heading && agent !== 'all') problem(file, `${at}: \`${id}\` sits under heading ${heading}`);
    for (const ref of lessons[id].refs)
      if (!(RETRO.test(ref) && ref in rank) && !/^pre-retro: [^,]+$/.test(ref))
        problem(file, `${at}: ref "${ref}" is neither a retro in docs/agents/retros/ nor "pre-retro: <source>"`);
    const [, value, rest] = tag?.match(ENFORCE) ?? [];
    const reason = rest?.match(/^ — (\S.*)$/)?.[1];
    if (archive && tag)
      problem(file, `${at}: \`${id}\` is archived; drop its [enforce: …] tag (the status clause replaces it)`);
    else if (tag && !value) problem(file, `${at}: ${tag} is not ${TAG_HELP}, in lower case`);
    else if (value === 'prose' && !reason)
      problem(file, `${at}: ${tag}: prose needs a reason, as [enforce: prose — <reason>]`);
    else if (value !== 'prose' && rest) problem(file, `${at}: ${tag}: only prose takes a reason; drop "${rest}"`);
    if (!archive && !tag && lessons[id].refs.length >= 2)
      problem(
        file,
        `${at}: \`${id}\` cites ${lessons[id].refs.length} refs but has no [enforce: …] tag; add ${TAG_HELP}`,
      );
    if (archive && !status) problem(file, `${at}: \`${id}\` has no status clause`);
    if (!archive && status) problem(file, `${at}: \`${id}\` is active but has a status clause`);
    const [, path, n] = covered?.match(/^(.+?)(?::(\d+))?$/) ?? [];
    if (covered && !(path.startsWith('check:') ? checkIds.has(path) : exists(path)))
      problem(file, `${at}: covered by ${covered}, which does not exist`);
    else if (n && !/\S/.test(read(path).split('\n')[n - 1] ?? ''))
      problem(file, `${at}: covered by ${covered}, but that line is blank or past the end`);
    if (staleAfter && !(staleAfter in rank)) problem(file, `${at}: stale after ${staleAfter}, which is not a retro`);
  }
}

// Retros written before lesson IDs. Any other retro ends with one "- Lessons:" line and indented lessons, each with an
// ID, and each "Seen N times" matches the retros its LEARNINGS line cites up to that retro.
const LEGACY = new Set(
  `2026-12-03-a11y-split 2026-12-03-agent-team-and-deploy-fix 2026-12-03-full-width 2026-12-03-kumo-foundation
  2026-12-03-parity-refresh 2026-12-03-sidebar 2026-12-03-test-speed-and-hydration 2026-12-03-transfer-edit
  2026-12-04-staging-batch-93-99 2026-12-04-staging-batch-101-105 2026-12-04-staging-batch-107-111
  2026-12-04-staging-batch-113-115`.split(/\s+/),
);
for (const retro of retros) {
  const file = `docs/agents/retros/${retro}.md`;
  const text = read(file);
  const strict = !LEGACY.has(retro);
  const heads = text.split('\n').filter((l) => /^[\s>#*_-]*lessons\b/i.test(l));
  if (strict && (heads.length !== 1 || !/^- Lessons:(?: none)?$/.test(heads[0])))
    problem(file, `needs one "- Lessons:" or "- Lessons: none" line, found ${JSON.stringify(heads)}`);
  if (Math.max(0, ...[...text.matchAll(/(?<![&\w])#(\d{1,6})\b(?!;)/g)].map((m) => Number(m[1]))) > METRICS_AFTER_PR) {
    const metrics = text.split('\n').filter((l) => /^[\s>#*_-]*metrics\b/i.test(l));
    if (metrics.length !== 1 || !/^- Metrics: \S/.test(metrics[0]))
      problem(file, `needs one "- Metrics: …" line from agent-ops/metrics.mjs, found ${JSON.stringify(metrics)}`);
    else if (text.indexOf(`\n${metrics[0]}`) > text.search(/^- Lessons:/m))
      problem(file, '"- Metrics:" must come before "- Lessons:"');
  }
  const rest = text.split(/^- Lessons:/m)[1] ?? '';
  const [before, ...bullets] = rest.split(/^(?:- |#)/m)[0].split(/^\s*[-*+] /m);
  if (strict && !/^(?: none)?\s*$/.test(before)) problem(file, 'text under "- Lessons:" that is not a "  - " lesson');
  if (strict && heads[0] === '- Lessons:' && !bullets.length)
    problem(file, '"- Lessons:" has no "  - " lesson under it');
  if (strict && /^(?:- |#)/m.test(rest.slice(rest.indexOf('\n') + 1)))
    problem(file, 'a "- " line or heading after "- Lessons:", which must be the last field (indent lessons as "  - ")');
  for (const bullet of bullets) {
    const id = bullet.match(/^`([a-z][a-z-]*\/[a-z0-9-]+)`/)?.[1];
    if (!id && strict) problem(file, `lesson "${bullet.trim().slice(0, 40)}" does not start with an <agent>/<slug> ID`);
    if (!id) continue;
    const seen = bullet.replace(/\s+/g, ' ').match(/Seen (\d+) times?/)?.[1];
    const lesson = lessons[id];
    if (!lesson) problem(file, `\`${id}\` is in neither LEARNINGS.md nor its archive`);
    else if (!lesson.refs.includes(retro)) problem(file, `\`${id}\` in LEARNINGS does not cite ${retro}`);
    else if (seen === undefined) problem(file, `\`${id}\` has no "Seen N times"`);
    else {
      const count = lesson.refs.filter((r) => r in rank && rank[r] <= rank[retro]).length;
      if (Number(seen) !== count)
        problem(file, `\`${id}\` says Seen ${seen}, its line cites ${count} retros up to this one`);
    }
  }
}

if (args.includes('--stale')) {
  const n = /^\d+$/.test(opt('--stale') ?? '') ? Number(opt('--stale')) : STALE_AFTER;
  const recent = new Set(n ? retros.slice(-n) : []);
  console.log(`Decay candidates: active lessons no retro among the ${n} newest cites (${[...recent].join(', ')})`);
  for (const [id, l] of Object.entries(lessons)) {
    if (l.archive || l.refs.some((r) => recent.has(r))) continue;
    const newest = retros.filter((r) => l.refs.includes(r)).at(-1);
    console.log(`${id} — ${newest ? `Stale after ${newest}.` : 'no retro ref'}`);
  }
} else if (args.includes('--write')) {
  if (from < 0 || to < from) (console.error(`${README}: the ${START} and ${END} markers are missing`), process.exit(1));
  writeFileSync(join(root, README), `${readme.slice(0, from)}${START}\n\n${teamTable()}\n\n${readme.slice(to)}`);
} else if (args.includes('--check')) {
  console.log(problems.length ? problems.join('\n') : 'agent-docs: ok');
  process.exit(problems.length ? 1 : 0);
} else {
  console.error('Usage: agent-docs.mjs --check | --write | --stale [N] [--root <dir>]');
  process.exit(2);
}
