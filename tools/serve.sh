#!/usr/bin/env bash
# `bun run serve`: build and start the live tracker, then publish it to your
# tailnet with `tailscale serve`. Safe to run again any time: after a
# `git pull` it rebuilds and restarts, otherwise nothing changes.
#
#   tools/serve.sh          start, or restart after a change
#   tools/serve.sh logs     follow the server's log
#   tools/serve.sh stop     stop it (and don't start it at login)
#
# On a Mac it runs with Bun as a launchd agent: macOS starts it at login and
# restarts it if it crashes. Anywhere else, or with SERVE_WITH=docker, it
# runs in Docker instead (compose.yaml). Either way the data is
# data/job-tracker.db, and `tailscale serve --bg` is remembered by Tailscale.
set -euo pipefail
cd "$(dirname "$0")/.."
root=$(pwd)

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

mode=${SERVE_WITH:-$([ "$(uname)" = Darwin ] && echo launchd || echo docker)}
label=local.job-tracker
plist="$HOME/Library/LaunchAgents/$label.plist"
log="$HOME/Library/Logs/job-tracker.log"
port=$(env_value APP_PORT 3000)

have_docker() { command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; }

stop_launchd() {
  launchctl bootout "gui/$(id -u)/$label" 2>/dev/null || true
}

case "${1:-start}" in
  logs)
    if [ "$mode" = launchd ]; then exec tail -n 100 -f "$log"; else exec docker compose logs -f app; fi
    ;;
  stop)
    if [ "$mode" = launchd ]; then
      stop_launchd
      rm -f "$plist"
    else
      docker compose down
    fi
    say "Stopped. Your data is still in data/. Start again with: bun run serve"
    exit 0
    ;;
  start) ;;
  *)
    warn "Unknown command: $1 (use start, logs or stop)"
    exit 1
    ;;
esac

# 1. Settings
if [ ! -f .env ]; then
  cp .env.example .env
  warn "Created .env from .env.example. Fill in IMAP_USER, IMAP_PASSWORD and TYPESAFE_API_KEY, then run this again."
  warn "(The app works without them; you can add jobs by hand.)"
fi
[ -n "$(env_value IMAP_USER '')" ] || warn "No IMAP_USER in .env: the mailbox sync is off."
[ -n "$(env_value APP_PASSWORD '')" ] || warn "No APP_PASSWORD in .env: anyone who can reach the URL gets in."

# Created here rather than by Docker, which would make it owned by root.
mkdir -p data
# First run only: make sure data from the old Postgres version isn't left
# behind in Docker. That needs Docker running, once.
if [ ! -f data/job-tracker.db ] && command -v docker >/dev/null 2>&1; then
  if ! docker info >/dev/null 2>&1; then
    warn "Start Docker once so I can check for data from the old Postgres version, then run this again."
    exit 1
  fi
  if docker volume inspect job-tracker_pgdata >/dev/null 2>&1; then
    warn "Your data is still in the old Postgres volume. Run \`bun run import:postgres\` first to bring it across."
    exit 1
  fi
fi

wait_healthy() {
  for _ in $(seq 1 30); do
    curl -fsS "http://127.0.0.1:$port/healthz" >/dev/null 2>&1 && return 0
    sleep 1
  done
  warn "The tracker didn't come up. See the log: bun run serve:logs"
  exit 1
}

# 2. Run it
if [ "$mode" = launchd ]; then
  # An older install ran in Docker on the same port.
  if have_docker && [ -n "$(docker ps -q --filter label=com.docker.compose.project=job-tracker)" ]; then
    say "Stopping the Docker version…"
    docker compose down --remove-orphans >/dev/null
  fi

  say "Building the tracker…"
  bun install --frozen-lockfile
  bun run build

  bun=$(command -v bun)
  mkdir -p "$(dirname "$plist")" "$(dirname "$log")"
  # launchd starts it at login (RunAtLoad) and restarts it if it exits
  # (KeepAlive). Bun reads .env from the working directory; the variables
  # here win over it. HOST keeps it on this computer: Tailscale publishes it.
  # HOME and USER are where the built-in agent finds your Claude Code sign-in
  # (~/.claude and your login Keychain); launchd sets them too, this is to be sure.
  cat >"$plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key>
  <array><string>$bun</string><string>apps/server/src/main.ts</string></array>
  <key>WorkingDirectory</key><string>$root</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>NODE_ENV</key><string>production</string>
    <key>DATABASE_PATH</key><string>$root/data/job-tracker.db</string>
    <key>HOST</key><string>127.0.0.1</string>
    <key>PORT</key><string>$port</string>
    <key>HOME</key><string>$HOME</string>
    <key>USER</key><string>$(id -un)</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$log</string>
  <key>StandardErrorPath</key><string>$log</string>
</dict>
</plist>
EOF

  say "Starting the tracker…"
  stop_launchd
  # bootout can return before the old service is gone; bootstrap then fails
  # with an I/O error for a moment.
  for attempt in 1 2 3 4 5; do
    launchctl bootstrap "gui/$(id -u)" "$plist" 2>/dev/null && break
    [ "$attempt" = 5 ] && launchctl bootstrap "gui/$(id -u)" "$plist"
    sleep 1
  done
  wait_healthy
else
  if ! have_docker; then
    if [ "$(uname)" = Darwin ]; then
      say "Starting Docker…"
      open -a OrbStack 2>/dev/null || open -a Docker 2>/dev/null || true
      for _ in $(seq 1 60); do
        docker info >/dev/null 2>&1 && break
        sleep 2
      done
    fi
    have_docker || {
      warn "Docker isn't running. Start Docker Desktop or OrbStack and try again."
      exit 1
    }
  fi
  say "Building and starting the tracker in Docker…"
  # --remove-orphans: drops the Postgres container older versions ran.
  docker compose up -d --build --wait --remove-orphans
fi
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
