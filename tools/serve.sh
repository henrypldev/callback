#!/usr/bin/env bash
# `bun run serve`: build and start the live tracker in Docker, then publish
# it to your tailnet with `tailscale serve`. Safe to run again any time: after
# a `git pull` it rebuilds and restarts, otherwise it changes nothing.
#
# Once it has run, nothing else is needed after a reboot: the containers
# restart on their own (restart: unless-stopped, with Docker set to open at
# login) and `tailscale serve --bg` is remembered by Tailscale.
set -euo pipefail
cd "$(dirname "$0")/.."

say() { printf '\033[1m%s\033[0m\n' "$*"; }
warn() { printf '\033[33m%s\033[0m\n' "$*" >&2; }

# The value of KEY in .env, or a default. Read with grep rather than
# `source`, because values like app passwords can contain spaces.
env_value() {
  local line
  line=$(grep -E "^$1=" .env 2>/dev/null | tail -n 1 || true)
  local value=${line#*=}
  value=${value%\"}
  value=${value#\"}
  printf '%s' "${value:-$2}"
}

# 1. Settings
if [ ! -f .env ]; then
  cp .env.example .env
  warn "Created .env from .env.example. Fill in IMAP_USER, IMAP_PASSWORD and TYPESAFE_API_KEY, then run this again."
  warn "(The app works without them; you can add jobs by hand.)"
fi
[ -n "$(env_value IMAP_USER '')" ] || warn "No IMAP_USER in .env: the mailbox sync is off."
[ -n "$(env_value APP_PASSWORD '')" ] || warn "No APP_PASSWORD in .env: anyone who can reach the URL gets in."
port=$(env_value APP_PORT 3000)

# 2. Docker
if ! docker info >/dev/null 2>&1; then
  if [ "$(uname)" = Darwin ]; then
    say "Starting Docker…"
    open -a OrbStack 2>/dev/null || open -a Docker 2>/dev/null || true
    for _ in $(seq 1 60); do
      docker info >/dev/null 2>&1 && break
      sleep 2
    done
  fi
  docker info >/dev/null 2>&1 || {
    warn "Docker isn't running. Start Docker Desktop or OrbStack and try again."
    exit 1
  }
fi

# Created here rather than by Docker, which would make it owned by root.
mkdir -p data
if [ ! -f data/job-tracker.db ] && docker volume inspect job-tracker_pgdata >/dev/null 2>&1; then
  warn "Your data is still in the old Postgres volume. Run \`bun run import:postgres\` first to bring it across."
  exit 1
fi

say "Building and starting the tracker…"
# --remove-orphans: drops the Postgres container older versions ran.
docker compose up -d --build --wait --remove-orphans
say "Running on http://127.0.0.1:$port"

# 3. Tailscale
tailscale_cli() {
  if command -v tailscale >/dev/null 2>&1; then
    tailscale "$@"
  elif [ -x /Applications/Tailscale.app/Contents/MacOS/Tailscale ]; then
    /Applications/Tailscale.app/Contents/MacOS/Tailscale "$@"
  else
    return 127
  fi
}

if ! tailscale_cli version >/dev/null 2>&1; then
  warn "Tailscale isn't installed, so the tracker is only reachable on this computer."
  exit 0
fi

# Publish to the tailnet only (serve, never funnel). If HTTPS isn't enabled
# for the tailnet yet, Tailscale prints a link to enable it and waits.
tailscale_cli serve --bg "$port" >/dev/null
host=$(tailscale_cli status --json | bun -e 'const s = await Bun.stdin.json(); console.log((s.Self?.DNSName ?? "").replace(/\.$/, ""))')
if [ -n "$host" ]; then
  say "On your tailnet: https://$host"
else
  tailscale_cli serve status
fi
