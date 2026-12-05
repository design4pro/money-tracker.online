#!/usr/bin/env node
// PreToolUse guard for Bash and Agent: blocks what only the user may do (production deploys and secrets, remote
// production D1, pushes to main or staging, force pushes and remote branch deletes, PR merges outside the gate,
// destructive git in a primary checkout, wrangler deletes, gh commands off its reviewed list, secret file reads) and
// Agent calls with worktree isolation. It is a guardrail against mistakes, not a sandbox: see "Known limits" in
// docs/agents/README.md. Exit code 2 blocks the call and shows the reason to the agent. Any error inside the hook also
// blocks.
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';

const block = (reason) => {
  process.stderr.write(`Blocked by .claude/hooks/guard.mjs: ${reason}\n`);
  process.exit(2);
};
// Ends every reason for an action that is the user's, so the agent can tell the user how to run it.
const user = (reason) => `${reason} You can run it yourself with \`! <command>\``;

try {
  const input = JSON.parse(
    await new Promise((resolve, reject) => {
      let data = '';
      process.stdin.on('error', reject);
      process.stdin.on('data', (chunk) => (data += chunk));
      process.stdin.on('end', () => resolve(data || '{}'));
    }),
  );

  // Agent worktree isolation branches from the default branch (main), not origin/staging. An Agent call has no command,
  // so the checks below pass it.
  if (/^(Agent|Task)$/.test(input?.tool_name) && /worktree/i.test(String(input?.tool_input?.isolation ?? '')))
    block(
      'Worktree isolation branches from main. Create the worktree with `git worktree add -b <branch> <path> origin/staging` and name it in the brief.',
    );

  const command = input?.tool_input?.command ?? '';
  const cwd = input?.cwd || process.cwd();

  const tidy = (parts) =>
    parts
      .map((s) =>
        s
          .trim()
          .replace(/^[\s({!]+/, '')
          .replace(/[\s)&]+$/, ''),
      )
      .filter(Boolean);

  const WRAPPER = /^(?:\S*\/)?(command|exec|env|nohup|sudo|time|timeout|nice|then|do|else|if|while|until)$/;
  // A heredoc whose opening line has a shell, xargs, eval or source as a command word executes its body, quoted or not.
  const RUNNER = /^(?:\S*\/)?((?:ba|da|k|z)?sh|xargs|eval|source|\.)$/;
  const runsBody = (line) =>
    line.split(/[|;&()`{}!]/).some((p) => {
      const w = words(p);
      return RUNNER.test(w[0] ?? '') || RUNNER.test(w[commandIndex(w)] ?? '');
    });

  // Reads the shell quoting of one text. inert[i] is 1 inside a closed '…' or $'…' string and 2 in the body and end
  // line of a heredoc with a quoted delimiter (<<'X', <<"X", <<\X) whose opening line runs no shell: text there never
  // runs. top[i] is 1 outside quotes, substitutions and heredoc bodies, live[i] in the other heredoc bodies. subs holds
  // the text of each $(…), <(…), >(…) and backtick substitution, including those in unquoted heredoc bodies. An unclosed
  // quote or an unterminated heredoc stays live text, so a misread can only add commands to check.
  function lex(s) {
    const n = s.length;
    const inert = new Uint8Array(n);
    const top = new Uint8Array(n);
    const live = new Uint8Array(n);
    const subs = [];
    const stack = [];
    const pending = [];
    let lineStart = 0;
    for (let i = 0; i < n; i++) {
      const c = s[i];
      const cur = stack.at(-1);
      if (!cur) top[i] = 1;
      if (c === '\\') {
        i++;
        continue;
      }
      if (cur?.kind === '"') {
        if (c === '"') stack.pop();
        else if (c === '$' && s[i + 1] === '(') stack.push({ kind: '(', start: i++ + 2, depth: 0 });
        else if (c === '`') stack.push({ kind: '`', start: i + 1 });
        continue;
      }
      if (c === "'") {
        let j = i + 1;
        if (s[i - 1] === '$') while (j < n && s[j] !== "'") j += s[j] === '\\' ? 2 : 1;
        else j = s.indexOf("'", j);
        if (j >= 0 && j < n) {
          inert.fill(1, i, j + 1);
          i = j;
        }
      } else if (c === '"') stack.push({ kind: '"' });
      else if (c === '`' && cur?.kind === '`') subs.push(s.slice(stack.pop().start, i));
      else if (c === '`') stack.push({ kind: '`', start: i + 1 });
      else if (/[$<>]/.test(c) && s[i + 1] === '(') stack.push({ kind: '(', start: i++ + 2, depth: 0 });
      else if (cur?.kind === '(' && c === '(') cur.depth++;
      else if (cur?.kind === '(' && c === ')' && cur.depth-- === 0) subs.push(s.slice(stack.pop().start, i));
      else if (c === '#' && (i === 0 || /[\s;&|(]/.test(s[i - 1]))) i = (s.indexOf('\n', i) + 1 || n + 1) - 2;
      else if (c === '<' && s[i + 1] === '<' && s[i - 1] !== '<' && s[i + 2] !== '<') {
        const m = /^(-?)[ \t]*([^\s;&|<>()]+)/.exec(s.slice(i + 2));
        if (m) pending.push({ delim: m[2].replace(/['"\\]/g, ''), quoted: /['"\\]/.test(m[2]), dash: m[1] === '-' });
        if (m) i += 1 + m[0].length;
      } else if (c === '\n' && pending.length) {
        const runs = runsBody(s.slice(lineStart, i));
        let p = i + 1;
        for (const h of pending.splice(0)) {
          let end = -1;
          for (let q = p; end < 0 && q <= n; q = s.indexOf('\n', q) + 1 || n + 1) {
            const line = s.slice(q, s.indexOf('\n', q) < 0 ? n : s.indexOf('\n', q));
            if ((h.dash ? line.replace(/^\t+/, '') : line) === h.delim) end = q + line.length;
          }
          const stop = end < 0 ? n : end;
          if (h.quoted && end >= 0 && !runs) inert.fill(2, p, stop);
          else {
            live.fill(1, p, stop);
            for (const m of s.slice(p, stop).matchAll(/\$\(|[<>]\(|`/g))
              subs.push(enclosed(s.slice(p + m.index + m[0].length, stop), m[0] === '`' ? '`' : ')'));
          }
          p = stop + 1;
        }
        i = p - 2;
      } else if (c === '\n') lineStart = i + 1;
    }
    for (const open of stack) if (open.kind !== '"') subs.push(s.slice(open.start));
    return { inert, top, live, subs };
  }

  // Splits on ; | newline and a bare & (so && and || too, not the & of 2>&1, >& or &>) where pick(i) allows, takes the
  // parts from fill (the text with quoted heredoc bodies blanked), and drops a leading ( { ! and a trailing ) &.
  function cut(text, fill, pick) {
    const parts = [];
    let start = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      const sep = /[;|\n]/.test(c) || (c === '&' && !/[<>]/.test(text[i - 1] ?? '') && text[i + 1] !== '>');
      if (sep && pick(i)) {
        parts.push(fill.slice(start, i));
        start = i + 1;
      }
    }
    parts.push(fill.slice(start));
    return tidy(parts);
  }
  const blank = ({ text, lx }) => text.replace(/[^]/g, (ch, i) => (lx.inert[i] === 2 ? ' ' : ch));
  // The outer commands only, in order.
  const scan = (x) => cut(x.text, blank(x), (i) => x.lx.top[i]);
  // Every separator outside a single-quoted string or a quoted heredoc body counts too (inside double quotes, $(…) and
  // unquoted heredoc bodies), so a PR body in double quotes is still read line by line for the commands it would run.
  const split = (x) => [...scan(x), ...cut(x.text, blank(x), (i) => !x.lx.inert[i])];
  // The commands as the shell splits them, heredoc bodies included: a quoted string stays one argument here.
  const shellSplit = (x) => cut(x.text, blank(x), (i) => x.lx.top[i] || x.lx.live[i]);

  // Pipelines (split on && || ; newline outside inert text): [text, text with inert characters masked, the pipe stages
  // split at each | outside quotes and substitutions].
  function pipelines(x) {
    const fill = blank(x);
    const mask = x.text.replace(/[^]/g, (ch, i) => (x.lx.inert[i] ? '_' : ch));
    const out = [];
    let start = 0;
    for (let i = 0; i <= x.text.length; i++) {
      const len = /^(&&|\|\|)/.test(mask.slice(i, i + 2)) ? 2 : /[;\n]/.test(mask[i] ?? '') ? 1 : 0;
      if (len || i === x.text.length) {
        const cuts = [start];
        for (let j = start; j < i; j++) if (mask[j] === '|' && x.lx.top[j]) cuts.push(j + 1);
        const stages = cuts.map((c, k) => fill.slice(c, (cuts[k + 1] ?? i + 1) - 1).replace(/^[\s&({!]+/, ''));
        out.push([fill.slice(start, i), mask.slice(start, i), stages]);
      }
      if (len) i += len - 1;
      if (len) start = i + 1;
    }
    return out;
  }

  // Shell words with quotes and backslash escapes removed. An unclosed quote runs to the end.
  function words(s) {
    const out = [];
    let word = null;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (/\s/.test(c)) {
        if (word !== null) out.push(word);
        word = null;
        continue;
      }
      word ??= '';
      if (c === '\\') word += s[++i] ?? '';
      else if (c === '$' && s[i + 1] === "'") {
        // An escape inside $'…' becomes $, so a refspec that uses one counts as built at run time.
        for (i += 2; i < s.length && s[i] !== "'"; i++) word += s[i] === '\\' ? (i++, '$') : s[i];
      } else if (c === "'") {
        const end = s.indexOf("'", i + 1) < 0 ? s.length : s.indexOf("'", i + 1);
        word += s.slice(i + 1, end);
        i = end;
      } else if (c === '"') {
        let j = i + 1;
        for (; j < s.length && s[j] !== '"'; j++) {
          if (s[j] === '\\' && '"\\$`'.includes(s[j + 1] ?? 'x')) j++;
          word += s[j];
        }
        i = j;
      } else word += c;
    }
    if (word !== null) out.push(word);
    return out;
  }

  // The text up to the matching ) or backtick, or to the end when there is none.
  function enclosed(rest, close) {
    let depth = 0;
    for (let i = 0; i < rest.length; i++) {
      if (close === ')' && rest[i] === '(') depth++;
      else if (rest[i] === close && depth-- === 0) return rest.slice(0, i);
    }
    return rest;
  }

  // Commands inside $(…), <(…), backticks, sh -c '…' and eval are checked too, each text read for its own quoting, so a
  // substitution inside a single-quoted string or a quoted heredoc body does not count. A git push or a gh merge or
  // approval inside sh -c or eval, or piped into a shell or xargs, is blocked outright, since its quoting cannot be read
  // reliably.
  const GH_MERGE = /\bgh\b[\s\S]*\b(merge|approve|mergePullRequest|enablePullRequestAutoMerge)\b/;
  const texts = [];
  const queue = [command.replace(/\\\n/g, '')];
  while (queue.length) {
    if (texts.length > 200) block('The command nests too many substitutions for the guard to read. Split it up.');
    const text = queue.shift();
    const lx = lex(text);
    texts.push({ text, lx });
    queue.push(...lx.subs);
    for (const m of text.matchAll(/\b(?:(?:ba|da|k|z)?sh(?:\s+[^\s;&|]+)*?\s+-[a-z]*c[a-z]*|(eval))\s+/g)) {
      if (lx.inert[m.index]) continue;
      const rest = text.slice(m.index + m[0].length);
      const script = m[1] ? rest.split('\n')[0] : (words(rest).find((w) => !w.startsWith('-')) ?? '');
      if (/\bgit\b/.test(script) && /\bpush\b/.test(script))
        block('git push inside sh -c or eval is blocked. Run the git push directly so the guard can check it.');
      if (GH_MERGE.test(script)) block('gh merges and approvals inside sh -c or eval are blocked.');
      queue.push(script);
      // eval joins its words and runs them, so `eval 'git reset --hard'` runs git reset --hard.
      if (m[1]) queue.push(words(script).join(' '));
    }
  }
  const segments = new Set(texts.flatMap(split));
  // Secret names count only in these, so a quoted regex or message is one argument, not a list of commands.
  const shellSegments = new Set(texts.flatMap(shellSplit));

  // The folders each cd or pushd in this call moves to, in order, for the primary-checkout check; null when a target is
  // not a literal path ($, a backtick, a glob, cd - or ~user). Empty when the call has no cd.
  const cdDirs = [];
  let at = cwd;
  for (const s of texts.flatMap(scan)) {
    const w = words(s);
    if (!/^(cd|pushd)$/.test(w[0] ?? '')) continue;
    const target = w.slice(1).find((x) => x !== '--' && !/^-[LPe@]+$/.test(x));
    if (target === undefined) at = homedir();
    else if (at === null || /[$`*?[]|^-$|^~[^/]/.test(target)) at = null;
    else at = resolve(at, target.replace(/^~(?=\/|$)/, homedir()));
    cdDirs.push(at);
  }

  const isStaging = (s) => /(--env[ =]|-e )\s*staging\b/.test(s) || /CLOUDFLARE_ENV=staging\b/.test(s);

  // An unreadable folder or branch counts as main, so the push is blocked.
  function currentBranch(dir, gitDir) {
    try {
      const gitDirArgs = gitDir === undefined ? [] : ['--git-dir', gitDir];
      const branch = execFileSync('git', [...gitDirArgs, 'rev-parse', '--abbrev-ref', 'HEAD'], {
        cwd: dir,
        encoding: 'utf8',
        timeout: 3000,
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      return branch || 'main';
    } catch {
      return 'main';
    }
  }

  // Only segments that start with one of these tools (after env assignments, a path, and wrappers such as sudo with
  // their own options) are checked, so text such as a PR body or commit message that mentions a command is not blocked.
  const TOOL = /^(?:\S*\/)?(git|gh|wrangler|npx|pnpm|npm|yarn|bunx|cf)$/;
  const TOOL_START =
    /^[(\s]*(?:\w+=\S*\s+)*(?:(?:command|exec|env|nohup|sudo|time|then|do|else)\s+)*(?:\S*\/)?(git|gh|wrangler|npx|pnpm|npm|yarn|bunx|cf)\b/;

  function check(s, secrets, nested) {
    const t = words(s);
    const secret = secrets && checkSecrets(s, nested);
    if (secret) return secret;
    let i = t.findIndex((w) => !/^\w+=/.test(w));
    if (WRAPPER.test(t[i] ?? '')) i = t.findIndex((w, k) => k > i && TOOL.test(w));
    const tool = TOOL.exec(t[i] ?? '')?.[1] ?? s.match(TOOL_START)?.[1];
    const g = ghWords(t);
    if (
      (tool === 'gh' && (/^\S*\s*gh\s+pr\s+merge\b/.test(s.trim()) || (t[i + 1] === 'pr' && t[i + 2] === 'merge'))) ||
      (g[0] === 'pr' && g[1] === 'merge')
    ) {
      const gate = mergeGate();
      return gate && user(gate);
    }
    if (g[0] === 'pr' && g[1] === 'review' && t.some((w) => /^(--approve|-[a-zA-Z]*a[a-zA-Z]*)(=|$)/.test(w)))
      return user('Approving PRs is for the user.');
    if (g[0] === 'api' && /pulls\/[^/\s]+\/merge\b|mergePullRequest|enablePullRequestAutoMerge/i.test(s))
      return user('Merging through gh api is for the user. Agents merge with the gated gh pr merge only.');
    if (g[0] === 'alias' && /^(set|import)$/.test(g[1] ?? '')) return user('gh alias set and import are blocked.');
    if (g[0] === 'pr' && g[1] === 'edit' && t.some((w) => /^(--base(=|$)|-B)/.test(w)))
      return user("Changing a PR's base is for the user.");
    if (g[0] === 'auth' && (g[1] === 'token' || (g[1] === 'status' && t.some((w) => /^(-t|--show-token)$/.test(w)))))
      return user('Printing the gh token is blocked.');
    const raw = s.trim().split(/\s+/);
    const at = raw.findIndex((w) => /(^|\/)gh$/.test(w.replace(/['"\\]/g, '')));
    const unquoted = (w) => w.replace(/'[^']*('|$)|"[^"]*("|$)/g, ''); // an unclosed quote was cut at a separator
    if (g.length && at >= 0 && raw.slice(at + 1, at + 4).some((w) => /[$`]/.test(w) || /[*?[]/.test(unquoted(w))))
      return 'gh with $, a backtick or a glob in its first three words is blocked. Write the gh command plainly.';
    const api = g[0] === 'api' && checkApi(t, g);
    if (api) return api;
    // gh as the command runs only reviewed subcommands; gh later in a segment (find -exec, an unknown wrapper) is held
    // to the same list when its next word is a gh command.
    const ghRuns = /(^|\/)gh$/.test(t[commandIndex(t)] ?? '') || GH_COMMANDS.test(g[0] ?? '');
    if (ghRuns && g.length && g[0] !== 'api' && !GH_OK.get(g[0])?.test(g[1] ?? ''))
      return user(
        `gh ${g.slice(0, 2).join(' ')} is not on the guard's list of reviewed gh commands, so it is for the user. Agents run gh pr create, view, list, diff, checks, comment, ready, edit and the gated merge; gh run view, list, watch, rerun and download; gh api GETs; gh repo view, auth status, issue view and list, release view, workflow view and list, secret list.`,
      );
    if (!tool) return null;
    if (tool === 'git') return checkGit(s, t);
    if (tool === 'gh') return null;
    return checkCloudflare(s);
  }

  // The gh subcommands agents run. Everything else (admin writes, keys, extensions, aliases, deletes, new commands) is
  // the user's.
  const GH_OK = new Map([
    ['pr', /^(create|view|list|diff|checks|comment|ready|edit|merge)$/],
    ['run', /^(view|list|watch|rerun|download)$/],
    ['repo', /^view$/],
    ['auth', /^status$/],
    ['issue', /^(view|list)$/],
    ['release', /^view$/],
    ['workflow', /^(view|list)$/],
    ['secret', /^list$/],
  ]);
  const GH_COMMANDS =
    /^(agent-task|alias|api|attestation|auth|browse|cache|co|codespace|completion|config|copilot|extensions?|ext|gist|gpg-key|issue|label|org|pr|preview|project|release|repo|ruleset|rs|run|search|secret|ssh-key|status|variable|workflow)$/;

  // The index of the command word: past env assignments and wrappers (sudo, env, timeout, nice, xargs, …) with their
  // options and option values.
  function commandIndex(t) {
    let i = 0;
    while (i < t.length) {
      if (/^\w+=/.test(t[i])) i++;
      else if (WRAPPER.test(t[i]) || /^(?:\S*\/)?xargs$/.test(t[i]))
        for (i++; i < t.length && (t[i].startsWith('-') || /^\d+(\.\d+)?[smhd]?$/.test(t[i])); i++) {
          if (
            /^(-[ugnILPsdEkCt]|--(user|group|signal|kill-after|max-args|replace|max-lines|max-procs|delimiter))$/.test(
              t[i],
            )
          )
            i++;
        }
      else return i;
    }
    return i;
  }

  // gh api: GET reads only (no other method, no fields or --input), and GraphQL only as one literal query without a
  // mutation.
  function checkApi(t, g) {
    const fields = [];
    let method;
    for (let k = 0; k < t.length; k++) {
      if (/^(-X|--method)$/.test(t[k])) method = t[++k];
      else if (/^(-X|--method=)./.test(t[k])) method = t[k].replace(/^(-X|--method=)/, '');
      else if (/^(-[fF]|--field|--raw-field|--input)$/.test(t[k])) fields.push(`${t[k]} ${t[++k] ?? ''}`);
      else if (/^(-[fF]|--field=|--raw-field=|--input=)./.test(t[k])) fields.push(t[k]);
    }
    if (g.includes('graphql')) {
      const query = fields.filter((f) => /^(-[fF] ?|--(raw-)?field[ =])query=/.test(f));
      if (query.length !== 1 || fields.some((f) => /^--input/.test(f)) || /[$`]|^[^=]*=@|mutation/i.test(query[0]))
        return user(
          "gh api graphql needs one literal query (-f query='…') without $, backticks, a file or a mutation. Mutations are for the user.",
        );
      return null;
    }
    const writes = (method && !/^get$/i.test(method)) || fields.length > 0;
    const PATHS = /pulls\/[^/]+(\/.*(merge|reviews)|\/?$)|(^|\/)merges\b|git\/refs\b/;
    if (writes && t.some((w) => !w.includes('=') && (PATHS.test(w) || /[$`]/.test(w))))
      return user('gh api writes to merges, reviews, PRs or refs are for the user. Use gh pr commands.');
    if (writes)
      return user(
        'gh api writes are for the user: agents call gh api as a GET, with no -X other than GET and no -f, -F, --field, --raw-field or --input. Use gh pr commands for PR comments.',
      );
    return null;
  }

  // Secret files, in any case: .dev.vars* and .env* (not *.example, *.sample, *.template), the gh and wrangler logins,
  // ssh keys.
  const SECRET =
    /(^|\/)\.(dev\.vars|env)[\w.-]*$|\.config\/gh\/hosts\.ya?ml$|(^|\/)\.wrangler\/config\/|(^|\/)\.ssh\//i;
  // Quoted * ? [ do not glob (a jq filter such as '.[].n'), so they become \u0001 before the glob check, except in the
  // value of a pattern option (find -name, rg -g), which the tool globs itself.
  const literalGlobs = (s) => s.replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, (q) => q.replace(/[*?[]/g, '\u0001'));
  const PATTERN_OPT = /^(-i?(name|path|wholename)|-g|--i?glob|--include)$/;
  const globWords = (s) => {
    const raw = words(s);
    return words(literalGlobs(s)).map((w, k) => (PATTERN_OPT.test(raw[k - 1] ?? '') ? raw[k] : w));
  };
  // Brace expansion, so {.dev.vars,x} names .dev.vars.
  const braces = (w, depth = 0) => {
    const m = /\{([^{}]*,[^{}]*)\}/.exec(w);
    if (!m || depth > 4) return [w];
    return m[1].split(',').flatMap((x) => braces(w.slice(0, m.index) + x + w.slice(m.index + m[0].length), depth + 1));
  };
  // A path that names a secret file, or a glob whose fixed start could expand to one (.dev.v*, .e*, .*).
  function isSecret(word) {
    return braces(word).some((w) => {
      if (SECRET.test(w)) return !/\.(example|sample|template)$/i.test(w);
      const base = w.slice(w.lastIndexOf('/') + 1).toLowerCase();
      const glob = base.search(/[*?[]/);
      const fixed = glob < 0 ? '' : base.slice(0, glob);
      return fixed.startsWith('.') && ['.dev.vars', '.env'].some((n) => n.startsWith(fixed) || fixed.startsWith(n));
    });
  }

  // Blocks any argument (or --option=value) that names a secret file, a < redirect from one and a variable set to one,
  // unless the command is ls, test, [, stat or rm, cp with the secret file only as its destination, git check-ignore, find
  // with it only as a name pattern and no -exec or -delete (not nested: inside $(…), backticks, sh -c or eval, its
  // output becomes another command's arguments), or git commit -m or gh pr create, comment or edit --body or --title
  // text.
  // Output redirect targets (> file) and the pattern of grep, rg, ag, sed and awk do not count.
  const SECRET_READ =
    'Reading secret files (.dev.vars, .env, gh, wrangler or ssh credentials) is blocked. Ask the user for key names, or use .dev.vars.example.';
  function checkSecrets(s, nested) {
    const reason = user(SECRET_READ);
    const t = globWords(s);
    const plain = (w) => w.replace(/^\d*<>?/, '');
    if (
      t.some((w, k) => (/^\d*<>?$/.test(w) && isSecret(t[k + 1] ?? '')) || (/^\d*<[^<]/.test(w) && isSecret(plain(w))))
    )
      return reason;
    if (t.some((w) => /^\w+=./.test(w) && isSecret(w.replace(/^\w+=/, '')))) return reason;
    const c = commandIndex(t);
    const name = (t[c] ?? '').replace(/^.*\//, '');
    const args = [];
    for (let k = c + 1; k < t.length; k++) {
      if (/^(\d*|&)>>?\|?$/.test(t[k])) k++;
      else if (/^(\d*|&)>/.test(t[k])) continue;
      else if (/^(-e|--regexp)$/.test(t[k]) && /^(e|f)?grep$|^(rg|ag|sed)$/.test(name)) k++;
      else args.push(t[k]);
    }
    const pattern = args.findIndex((w) => !w.startsWith('-'));
    if (/^(e|f)?grep$|^(rg|ag|sed|awk|gawk)$/.test(name) && !t.some((w) => /^(-e|-f|--regexp|--file)(=|$)/.test(w)))
      args.splice(pattern, pattern < 0 ? 0 : 1);
    const named = (w) => isSecret(w.startsWith('-') ? w.replace(/^[^=]*=?/, '') : w);
    if (!args.some(named) || /^(ls|test|\[\[?|stat|rm)$/.test(name)) return null;
    // cp: everything but the last positional (the destination) is read.
    if (name === 'cp' && !t.some((w) => /^(-t|--target-directory)(=|$)/.test(w))) {
      const last = args.findLastIndex((w) => !w.startsWith('-'));
      if (!args.some((w, k) => k !== last && named(w))) return null;
    }
    if (
      name === 'find' &&
      !nested &&
      !args.some((w) => /^-(exec|execdir|ok|okdir|delete)$/.test(w)) &&
      !args.some((w, k) => named(w) && !/^-i?(name|path|wholename)$/.test(args[k - 1] ?? ''))
    )
      return null;
    // gh pr create, comment and edit: the secret name is only in --body or --title text.
    const g = ghWords(t);
    if (name === 'gh' && g[0] === 'pr' && /^(create|comment|edit)$/.test(g[1] ?? '')) {
      const rest = [];
      for (let k = 0; k < args.length; k++) {
        if (/^(-[bt]|--body|--title)$/.test(args[k])) k++;
        else if (!/^(-[bt].|--body=|--title=)/.test(args[k])) rest.push(args[k]);
      }
      if (!rest.some(named)) return null;
    }
    // git check-ignore tests names; git commit names the secret only in -m or --message text.
    if (name === 'git') {
      let k = 0;
      while (k < args.length && args[k].startsWith('-')) k += GIT_VALUE_OPTS.has(args[k]) ? 2 : 1;
      const sub = args[k];
      const rest = args.slice(0, k);
      for (k++; k < args.length; k++) {
        if (/^(-[a-zA-Z]*m|--message)$/.test(args[k])) k++;
        else if (!/^(-[a-zA-Z]*m.|--message=)/.test(args[k])) rest.push(args[k]);
      }
      if (sub === 'check-ignore' && !args.slice(0, args.indexOf(sub)).some(named)) return null;
      if (sub === 'commit' && !rest.some(named)) return null;
    }
    return reason;
  }

  // Positional words after gh, wherever it appears in the segment (so xargs and other wrappers count), skipping -R values.
  function ghWords(t) {
    const at = t.findIndex((w) => /(^|\/)gh$/.test(w));
    const out = [];
    for (let k = at < 0 ? t.length : at + 1; k < t.length; k++) {
      if (/^(-R|--repo)$/.test(t[k])) k++;
      else if (!t[k].startsWith('-')) out.push(t[k]);
    }
    return out;
  }

  // Agents may merge only a PR into staging, with the plain command and --match-head-commit <head> alone in its Bash call,
  // no hard-stop file, and a "low warn=0" merge-risk comment for the head commit by the gh user
  // (.claude/skills/merge-risk). Anything else is blocked.
  const MERGE_FORM =
    /^gh pr merge (\d+)(?: (?:--merge|--delete-branch=false|--repo[ =]design4pro\/money-tracker\.online|--match-head-commit [0-9a-f]{40}))*$/;
  const MERGE_FLAGS =
    /(^|\s)(--admin|--auto|--squash|-s|--rebase|-r|--body|-b|--body-file|-F|--subject|-t|--delete-branch(?!=false( |$))|-d)(=|\s|$)/;
  const HARD_STOPS = [
    /(^|\/)migrations\//, // D1 migrations
    /(^|\/)wrangler\.[^/]*$/, // bindings, crons, vars
    /(^|\/)\.dev\.vars/, // secrets
    /^\.claude\/(hooks\/|agents\/|skills\/|settings(\.local)?\.json$)/, // this guard, its registration, agent prompts
    /^((apps\/[^/]+\/)?package\.json|pnpm-lock\.yaml|turbo\.json)$/, // deploy scripts and build graph
    /^apps\/[^/]+\/(vite|astro)\.config\./,
    /^\.github\//, // CI, Dependabot, templates
    /^packages\/auth\//, // Better Auth and sessions
    /^apps\/api\/src\/middleware\/auth\./,
    /^apps\/web\/src\/lib\/auth-client\.ts$/,
    /^packages\/db\/src\/schema\/auth\./,
    /^(CLAUDE|NOTICE|LICENSING)\.md$|^LICENSE$|^\.mcp\.json$/, // agent instructions, MCP servers, licence notices
    /^\.agents\//, // skills symlinked into .claude/skills
    /^legacy\//, // the read-only AGPL upstream snapshot
  ];

  function mergeGate() {
    const plain = command.trim().replace(/[ \t]+/g, ' ');
    if (MERGE_FLAGS.test(plain))
      return 'Merge gate: --admin, --auto, --squash, --rebase, --delete-branch, --body and --subject are for the user.';
    const form = MERGE_FORM.exec(plain);
    const heads = [...plain.matchAll(/ --match-head-commit (\S+)/g)].map((m) => m[1]);
    if (!form || !/ --merge( |$)/.test(plain) || heads.length !== 1)
      return 'Merge gate: agents run only `gh pr merge <n> --merge --match-head-commit <head sha> [--delete-branch=false] [--repo design4pro/money-tracker.online]`, alone in its Bash call.';
    const repo = /--repo[ =](\S+)/.exec(plain)?.[1];
    try {
      const gh = (...args) =>
        JSON.parse(
          execFileSync('gh', args, { cwd, encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }),
        );
      const fields = 'baseRefName,headRefOid,files,changedFiles,comments';
      const pr = gh('pr', 'view', form[1], ...(repo ? ['--repo', repo] : []), '--json', fields);
      const me = gh('api', 'user').login;
      if (!me || typeof me !== 'string' || !/^[0-9a-f]{40}$/.test(pr.headRefOid))
        throw new Error('no gh login or head SHA');
      if (pr.baseRefName !== 'staging')
        return `Merge gate: PR #${form[1]} targets ${pr.baseRefName}; agents merge only into staging. The user merges it.`;
      if (heads[0] !== pr.headRefOid)
        return `Merge gate: --match-head-commit ${heads[0]} is not the head ${pr.headRefOid}. Assess the head commit.`;
      if (pr.files.length !== pr.changedFiles)
        return 'Merge gate: gh did not list every changed file, so the user merges this PR.';
      const stop = pr.files.find(
        (f) => !/^(ADDED|MODIFIED|DELETED|CHANGED)$/.test(f.changeType) || HARD_STOPS.some((r) => r.test(f.path)),
      );
      if (stop)
        return `Merge gate: ${stop.path} (${stop.changeType}) is a hard stop (migrations, auth, secrets or bindings, deploy or build config, .claude hooks, settings, agents or skills, .agents, CLAUDE.md, .mcp.json, legacy, NOTICE.md, LICENSING.md, LICENSE, .github, or a rename). The user merges this PR.`;
      // The latest comment by the gh user that mentions merge-risk at all must start with exactly this line.
      const mark = pr.comments.filter((c) => c.author?.login === me && /merge-risk/i.test(c.body)).at(-1);
      if (mark?.body.split(/\r?\n/)[0] !== `<!-- merge-risk: low warn=0 sha=${pr.headRefOid} -->`)
        return `Merge gate: the latest merge-risk comment by ${me} is not "low warn=0" for head ${pr.headRefOid}. Run the merge-risk skill; medium, high or any ⚠️ goes to the user.`;
      return null;
    } catch (error) {
      return `Merge gate: could not check the PR (${error?.message ?? 'unknown error'}), so the merge is blocked.`;
    }
  }

  // git global options that take the next word as their value (they also accept --opt=value).
  const GIT_VALUE_OPTS = new Set([
    '-C',
    '-c',
    '--git-dir',
    '--work-tree',
    '--namespace',
    '--super-prefix',
    '--config-env',
    '--attr-source',
  ]);
  // push options that take the next word as their value.
  const PUSH_VALUE_OPTS = ['push-option', 'repo', 'receive-pack', 'exec', 'recurse-submodules'];
  // git accepts any unique prefix of a long option, so --force-w is --force-with-lease.
  const isPrefixOf = (a, names) =>
    a.startsWith('--') && a.length > 2 && names.some((n) => n.startsWith(a.slice(2).split('=')[0]));

  function configReason(key) {
    if (/^alias\./i.test(key)) return 'Inline git aliases are blocked. Run the git command directly.';
    if (/^(remote\..+\.(push|mirror)|push\.default)$/i.test(key))
      return 'Config that changes what git push sends is blocked. Push one branch by name.';
    return null;
  }

  function checkGit(s, t) {
    const at = t.findIndex((w) => /(^|\/)git$/.test(w) && !w.includes('='));
    if (at < 0) return 'The guard could not find the git command in this segment. Write it plainly.';
    // Words that can run a command: env assignments, wrappers and global option values other than paths.
    const checked = t.slice(0, at);
    // Skip global options to reach the subcommand, following -C and --git-dir for the branch lookup.
    let dir = cwd;
    let gitDir;
    let workTree = false;
    const dashC = [];
    let i = at + 1;
    for (; i < t.length && t[i].startsWith('-'); i++) {
      const name = t[i].split('=')[0];
      const value = GIT_VALUE_OPTS.has(t[i]) ? (t[++i] ?? '') : t[i].slice(name.length + 1);
      if (name === '-C') {
        dir = resolve(dir, value);
        dashC.push(value);
      } else if (name === '--git-dir') gitDir = value;
      else if (name === '--work-tree') workTree = true;
      else checked.push(name, value);
      if ((name === '-c' || name === '--config-env') && configReason(value.split('=')[0]))
        return configReason(value.split('=')[0]);
    }
    const sub = t[i]?.replace(/&?[<>].*$/, '');
    if (sub === 'config' && t.slice(i + 1).some(configReason))
      return t
        .slice(i + 1)
        .map(configReason)
        .find(Boolean);
    // Any subcommand can run a push from a -c value or env variable, and other subcommands from an -x/--exec script,
    // an editor or an alias, so these words count, except the text values of commit -m/--message and log --grep/-S/-G.
    if (sub !== 'push') {
      const [textOpt, textAttached] =
        sub === 'commit'
          ? [/^(-[a-zA-Z]*m|--message)$/, /^(-[a-zA-Z]*m.|--message=)/]
          : sub === 'log'
            ? [/^(--grep|-S|-G)$/, /^(--grep=|-[SG].)/]
            : [/^$/, /^$/];
      for (let k = i; k < t.length; k++) {
        if (k > i && textOpt.test(t[k])) k++;
        else if (!textAttached.test(t[k])) checked.push(t[k]);
      }
    }
    if (/\bgit\b[\s\S]*\bpush\b/.test(checked.join(' ').replace(/['"\\]/g, '')))
      return 'This git command runs a git push (from -x/--exec, an editor, an alias, a -c value or a variable). Run the git push directly so the guard can check it.';
    const rest = t.slice(i + 1);
    const anywhere = forceDeletes(sub, rest);
    if (anywhere) return anywhere;
    const local = discards(sub, rest);
    if (local) {
      // The checkouts this may run in: every cd target of the call, and cwd unless the call starts with cd; then git -C.
      // GIT_DIR and friends point elsewhere, so they count as unreadable.
      const bases = /^\s*(cd|pushd)(\s|$)/.test(command) ? cdDirs : [cwd, ...cdDirs];
      const redirected = t.slice(0, at).some((w) => /^GIT_(DIR|WORK_TREE|COMMON_DIR|INDEX_FILE)=/.test(w));
      if (
        redirected ||
        workTree ||
        bases.some(
          (b) =>
            b === null ||
            isPrimary(
              dashC.reduce((d, v) => resolve(d, v), b),
              gitDir,
            ),
        )
      )
        return user(
          `git ${local} discards uncommitted work, so it is blocked in a primary checkout (one that is not a linked worktree), in another --work-tree, or where the checkout cannot be read. Run it in your own worktree, or ask the user.`,
        );
    }
    if (sub !== 'push') return null;

    // Push arguments without redirections (a target after > or 2> is not a refspec).
    const args = [];
    for (let k = i + 1; k < t.length; k++) {
      if (!/^(\d*|&)[<>]/.test(t[k])) args.push(t[k].replace(/&?[<>].*$/, ''));
      else if (/^(\d*|&)[<>]+[&|]?$/.test(t[k])) k++;
    }
    const isForce = (a) =>
      /^-[a-z]*f[a-z]*$/.test(a) ||
      a.startsWith('+') ||
      isPrefixOf(a, ['force-with-lease', 'force-if-includes', 'force']);
    if (/\s(--force|-f)(\s|$)/.test(s) || /\s\+\S+/.test(s) || args.some(isForce))
      return user('Force pushes are blocked. Push a new commit instead.');
    // Refspecs: non-empty words that are not options or option values.
    const refs = [];
    for (let k = 0; k < args.length; k++) {
      if (args[k] === '-o' || (isPrefixOf(args[k], PUSH_VALUE_OPTS) && !args[k].includes('='))) k++;
      else if (args[k] && !args[k].startsWith('-')) refs.push(args[k]);
    }
    if (
      args.some((a) => isPrefixOf(a, ['all', 'mirror', 'branches'])) ||
      refs.some((a) => a.includes('*') || /^\+?:$/.test(a))
    )
      return user(
        'Pushing every branch (--all, --mirror, --branches, a glob or ":") is blocked because it can update main. Push one branch by name.',
      );
    // The words after the first "push" token with quotes stripped, as the previous hook read them, also count.
    const tokens = s.split(/\s+/);
    const loose = tokens
      .slice(tokens.indexOf('push') + 1)
      .map((a) => a.replace(/['"]/g, ''))
      .filter((a) => a && !a.startsWith('-'));
    const plain = [...t.slice(i + 1), ...args, ...loose]
      .flatMap((a) => a.split(/\s+/))
      .filter((a) => !a.startsWith('-'));
    const target = plain.map((a) => /(^|:)(refs\/)?(heads\/)?(main|staging)$/.exec(a)?.[4]).find(Boolean);
    if (target) return user(`Pushing to ${target} is blocked. Push the feature branch and open a PR.`);
    if (refs.some((a) => /[$`{]/.test(a)))
      return 'A refspec built at run time ($, a backtick or {…}) is blocked. Write the branch name.';
    if (
      args.some((a) => /^-[a-zA-Z]*d[a-zA-Z]*$/.test(a) || isPrefixOf(a, ['delete'])) ||
      refs.some((a) => /^:./.test(a))
    )
      return user('Deleting a remote branch (push --delete, -d or :<branch>) is for the user.');
    // Pushes the current branch: no refspec, or HEAD or @ (with or without :<dst>).
    const pushesCurrent =
      refs.length < 2 || loose.length < 2 || plain.some((a) => /^(head|@)(:|$)/i.test(a) || /[$`]/.test(a));
    const branch = pushesCurrent ? currentBranch(dir, gitDir) : '';
    if (/^(main|staging)$/.test(branch))
      return user(
        `${dir} is on ${branch}, or its branch cannot be read (cd is not followed; git -C is). Push the branch by name: git push -u origin <branch>.`,
      );
    return null;
  }

  // Short options as one cluster (-fdx), and long options by any prefix git accepts.
  const hasShort = (a, c) => a.some((w) => /^-[a-zA-Z]+$/.test(w) && w.includes(c));
  const hasLong = (a, names) => a.some((w) => isPrefixOf(w, names));

  // Subcommands that lose work wherever they run: force-deleting a branch or a worktree.
  function forceDeletes(sub, a) {
    const force = hasShort(a, 'f') || hasLong(a, ['force']);
    if (sub === 'branch' && (hasShort(a, 'D') || ((hasShort(a, 'd') || hasLong(a, ['delete'])) && force)))
      return user(
        'Force-deleting a branch (branch -D, --delete --force) is for the user. git branch -d deletes a merged one.',
      );
    if (sub === 'worktree' && a.find((w) => !w.startsWith('-')) === 'remove' && force)
      return user(
        'git worktree remove --force discards uncommitted work; it is for the user. Remove a clean worktree without --force.',
      );
    return null;
  }

  // Subcommands that discard uncommitted work in the checkout they run in; the form, or null.
  function discards(sub, a) {
    const positional = a.filter((w) => !w.startsWith('-'));
    if (sub === 'reset' && hasLong(a, ['hard'])) return 'reset --hard';
    if (sub === 'clean' && !hasShort(a, 'n') && !hasLong(a, ['dry-run'])) return 'clean';
    if (
      sub === 'checkout' &&
      (a.includes('--') ||
        positional.some((w) => /^(\.|\.\/|:\/|\*)$/.test(w)) ||
        hasShort(a, 'f') ||
        hasLong(a, ['force']))
    )
      return 'checkout of paths or --force';
    if (
      sub === 'restore' &&
      (!(hasShort(a, 'S') || hasLong(a, ['staged'])) || hasShort(a, 'W') || hasLong(a, ['worktree']))
    )
      return 'restore of the working tree';
    if (sub === 'switch' && (hasShort(a, 'f') || hasLong(a, ['force', 'discard-changes'])))
      return 'switch --discard-changes';
    if (sub === 'stash' && /^(drop|clear)$/.test(positional[0] ?? '')) return `stash ${positional[0]}`;
    return null;
  }

  // A primary checkout's git dir is its common dir; a linked worktree's is not. Anything unreadable counts as primary.
  function isPrimary(dir, gitDir) {
    try {
      const gitDirArgs = gitDir === undefined ? [] : ['--git-dir', gitDir];
      const out = execFileSync(
        'git',
        [...gitDirArgs, 'rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir'],
        {
          cwd: dir,
          encoding: 'utf8',
          timeout: 3000,
          stdio: ['ignore', 'pipe', 'ignore'],
        },
      )
        .trim()
        .split('\n');
      return out.length !== 2 || !out[0] || realpathSync(out[0]) === realpathSync(out[1]);
    } catch {
      return true;
    }
  }

  function checkCloudflare(s) {
    // delete as any non-option word after wrangler (wrangler delete, d1 delete, kv namespace delete, r2 bucket delete,
    // queues delete, after option values too), in any environment.
    const w = words(s);
    const wr = w.findIndex((x) => /(^|\/)wrangler(@[^/\s]*)?$/.test(x));
    if (wr >= 0 && w.slice(wr + 1).includes('delete'))
      return user(
        'wrangler deletes (Workers, D1, KV, R2, queues, ...) cannot be undone; they are for the user in every environment.',
      );
    if (/\bwrangler\b/.test(s)) {
      if (/\b(deploy|versions\s+deploy|rollback)\b/.test(s) && !isStaging(s))
        return user(
          'Production deploys are blocked. Use --env staging (or the deploy:staging script); the user runs production.',
        );
      if (/\bsecret(s)?\b/.test(s) && /\b(put|delete|bulk)\b/.test(s) && !isStaging(s))
        return user('Production secrets are for the user. Use --env staging.');
      if (/\bd1\b/.test(s) && /--remote\b/.test(s) && !isStaging(s))
        return user('Remote production D1 is blocked. Use --env staging, or --local.');
    }
    if (/\b(pnpm|npm|yarn)\b/.test(s) && /(^|\s)(run\s+)?deploy(\s|$)/.test(s) && !isStaging(s))
      return user('The production deploy script is blocked. Use deploy:staging; the user runs production.');
    return null;
  }

  // Pipes. A later stage runs its input when a shell, eval, source, . or xargs is any of its words, so a wrapper the
  // guard does not know (stdbuf, doas, busybox, an option value) cannot hide one; git anywhere after xargs counts as
  // xargs git. Words split again at whitespace, =, parentheses and the like (env -S 'sh -e', --split-string=sh, >(sh),
  // $(sh)). A stage whose first word is a filter that runs nothing (grep, head, wc, jq, …) reads a shell name as text,
  // unless the stage holds a substitution, which reads the same pipe. A push or gh merge piped into a shell or xargs is
  // blocked before anything else.
  const SHELL = /^(?:\S*\/)?((?:ba|da|k|z|c|tc|mk|a|ya)?sh|pwsh|fish|busybox|eval|source|\.)$/;
  const FILTER = /^(e|f)?grep$|^(head|tail|wc|cut|tr|uniq|jq|cat|column|nl)$/;
  const feeds = (stage) => {
    const w = words(stage);
    if (FILTER.test(w[0] ?? '') && !/`|[$<>]\(/.test(stage)) return {};
    const parts = w.flatMap((v) => v.split(/[\s=()<>`;&|{}]+/)).map((v) => v.replace(/^-S(?=.)/, ''));
    const x = parts.findIndex((v) => /^(?:\S*\/)?xargs$/.test(v));
    return {
      shell: parts.some((v) => SHELL.test(v)),
      xargs: x >= 0,
      git: x >= 0 && parts.slice(x + 1).some((v) => /^(?:\S*\/)?git$/.test(v)),
    };
  };
  const lines = texts.flatMap(pipelines).map(([line, mask, stages]) => [line, mask, stages.slice(1).map(feeds)]);
  for (const [line, , fed] of lines)
    if (fed.some((f) => f.shell || f.xargs) && (/\bpush\b/.test(line) || GH_MERGE.test(line)))
      block(
        'Piping a push or gh merge into sh, bash, zsh or xargs is blocked. Run it directly so the guard can check it.',
      );
  const outer = new Set(shellSplit(texts[0]));
  for (const s of new Set([...segments, ...shellSegments])) {
    const reason = check(s, shellSegments.has(s), !outer.has(s));
    if (reason) block(reason);
  }
  // In a primary checkout, anything piped into a shell or xargs git, whose commands the guard cannot read; and,
  // anywhere, a secret file name piped into xargs (find … | xargs cat).
  const bases = /^\s*(cd|pushd)(\s|$)/.test(command) ? cdDirs : [cwd, ...cdDirs];
  for (const [line, mask, fed] of lines) {
    if (fed.some((f) => f.shell || f.git) && bases.some((b) => b === null || isPrimary(b)))
      block(
        user(
          'Piping into sh, bash, zsh or xargs git is blocked in a primary checkout, where the guard cannot read what runs. Run the commands directly, or in your own worktree.',
        ),
      );
    const parts = [];
    let start = 0;
    for (let i = 0; i <= mask.length; i++) {
      if (i < mask.length && mask[i] !== '|') continue;
      parts.push(globWords(line.slice(start, i)));
      start = i + 1;
    }
    if (parts.some((w) => w.some((v) => /(^|\/)xargs$/.test(v))) && parts.flat().some(isSecret))
      block(user(SECRET_READ));
  }
  process.exit(0);
} catch (error) {
  const why = typeof error?.message === 'string' ? error.message : 'unknown error';
  block(
    user(
      `the guard failed (${why}), so the command is blocked. Check the hook input and command; if this keeps happening, ask the user.`,
    ),
  );
}
