#!/usr/bin/env bash
set -euo pipefail

if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi

cd "$CLAUDE_PROJECT_DIR"
settings=.claude/settings.json

bun install

installed=$(claude plugin list 2>/dev/null || true)

jq -r '.extraKnownMarketplaces // {} | to_entries[] | select(.value.source.source == "github") | .value.source.repo' "$settings" |
  while read -r repo; do
    claude plugin marketplace add "$repo" >/dev/null 2>&1 || echo "could not add marketplace $repo" >&2
  done

jq -r '(.extraKnownMarketplaces // {} | keys) as $known
  | .enabledPlugins // {} | to_entries[]
  | select(.value == true) | .key
  | select((split("@")[1]) as $m | $known | index($m))' "$settings" |
  while read -r plugin; do
    case "$installed" in *"$plugin"*) continue ;; esac
    claude plugin install "$plugin" --scope user >/dev/null || echo "could not install $plugin" >&2
  done
