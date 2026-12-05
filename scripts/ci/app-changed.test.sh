#!/bin/sh
# Fixture tests for app-changed.sh: `sh scripts/ci/app-changed.test.sh` exits 1 on any wrong answer.
set -eu

script="$(dirname "$0")/app-changed.sh"
failures=0

# expect <true|false> <label> <file names, one per line>
expect() {
  want=$1
  label=$2
  got=$(printf '%s' "$3" | sh "$script")
  if [ "$got" = "$want" ]; then
    echo "ok   $label -> $got"
  else
    echo "FAIL $label -> $got (want $want)"
    failures=$((failures + 1))
  fi
}

nl='
'

expect false 'docs page' 'docs/a.md'
expect false 'agent settings' '.claude/settings.json'
expect false 'top-level markdown' 'README.md'
expect false 'shared agent skill' '.agents/skills/shadcn/SKILL.md'
expect false 'only skippable files' "docs/a.md${nl}.claude/agents/lead.md${nl}CLAUDE.md${nl}"
expect false 'empty input' ''
expect false 'blank lines only' "${nl}${nl}"
expect true 'web source' 'apps/web/src/x.tsx'
expect true 'site content markdown' 'apps/site/src/content/a.md'
expect true 'workflow' '.github/workflows/ci.yml'
expect true 'MCP config' '.mcp.json'
expect true 'docs and package.json' "docs/a.md${nl}package.json"
expect true 'nested markdown outside docs' 'apps/web/README.md'
expect true 'markdown-like name' 'README.md.ts'
expect true 'directory named like docs' 'apps/docs/x.ts'
expect true 'CI script' 'scripts/ci/app-changed.sh'
expect true 'no trailing newline after an app file' "docs/a.md${nl}apps/api/src/x.ts"

if [ "$failures" -ne 0 ]; then
  echo "$failures app-changed case(s) failed"
  exit 1
fi
echo 'app-changed: all cases passed'
