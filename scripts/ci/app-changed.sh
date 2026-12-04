#!/bin/sh
# Reads changed file names, one per line, on stdin and prints `true` when the change can affect the apps, so CI runs
# the e2e jobs, and `false` when every name is skippable: under `docs/`, `.claude/` or `.agents/`, or a top-level
# `*.md`. Any other name prints `true`, so an unexpected path runs e2e. Empty input prints `false`.
# Feed it `git diff --no-renames --name-only`, so a file moved out of an app still lists its old path.
set -eu

app=false
while IFS= read -r name || [ -n "$name" ]; do
  case $name in
    '') ;;
    docs/* | .claude/* | .agents/*) ;;
    */*) app=true ;;
    *.md) ;;
    *) app=true ;;
  esac
done
echo "$app"
