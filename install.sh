#!/usr/bin/env bash
# Install Callback and start it, with one command:
#
#   curl -fsSL https://raw.githubusercontent.com/henrypldev/callback/main/install.sh | bash
#
# Piped like that, it downloads the newest version into a temporary folder,
# builds and installs it from there, and deletes the folder. From a
# checkout, ./install.sh installs that checkout instead. Run it again, or
# `callback upgrade`, to upgrade: your settings and data stay.
#
# What goes where:
#   ~/.local/bin/callback               the command you use (start, stop, logs, …)
#   ~/.callback/bin/callback-server     the server (one executable)
#   ~/.callback/web/                    the web app it serves
#   ~/.callback/config.env              your settings
#   ~/.callback/callback.db             your data
#
# Set CALLBACK_HOME or CALLBACK_BIN_DIR to put them elsewhere. Building
# needs Bun, which it installs (into ~/.bun) if it's missing; running the
# result doesn't.
set -euo pipefail

say() { printf '\033[1m%s\033[0m\n' "$*"; }
warn() { printf '\033[33m%s\033[0m\n' "$*" >&2; }

repo=henrypldev/callback
ref=${CALLBACK_REF:-main}

# Piped in (no file of its own), or run from outside a checkout: fetch one.
script=${BASH_SOURCE[0]:-}
if [ -z "$script" ] || [ ! -f "$(dirname "$script")/apps/server/src/main.ts" ]; then
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  say "Downloading Callback ($ref)…"
  curl -fsSL "https://codeload.github.com/$repo/tar.gz/$ref" | tar -xz -C "$work"
  # Not from the pipe: what bash hasn't read of this script is still in it.
  bash "$work"/*/install.sh </dev/null
  exit
fi
cd "$(dirname "$script")"
root=$(pwd)

home=${CALLBACK_HOME:-$HOME/.callback}
bin_dir=${CALLBACK_BIN_DIR:-$HOME/.local/bin}

# 1. Bun
if ! command -v bun >/dev/null 2>&1; then
  if [ ! -x "$HOME/.bun/bin/bun" ]; then
    say "Installing Bun…"
    curl -fsSL https://bun.com/install | bash >/dev/null
  fi
  export PATH="$HOME/.bun/bin:$PATH"
fi

# 2. Build
say "Building Callback…"
build=$(mktemp -d)
bun install --frozen-lockfile
bun run build
bun tools/build-server.ts "$build/callback-server"

# 3. Install next to the old version, which stays (as .old) until the new
# one is running. Renaming a running executable is safe: the old process
# keeps running until the restart below. The web app's file names carry a
# hash of their contents, so the old and new ones never ask for each
# other's files.
#
# callback-rs used this same folder, settings and database, and bin/ and
# web/ the same way; it's the one without a bin/VERSION.
from_rs=""
[ ! -e "$home/bin/callback-server" ] || [ -f "$home/bin/VERSION" ] || from_rs=1
mkdir -p "$home/bin" "$bin_dir"
rm -rf "$home/bin/callback-server.old" "$home/web.new" "$home/web.old"
install -m 755 "$build/callback-server" "$home/bin/.callback-server.new"
rm -rf "$build"
[ ! -e "$home/bin/callback-server" ] || mv "$home/bin/callback-server" "$home/bin/callback-server.old"
mv "$home/bin/.callback-server.new" "$home/bin/callback-server"
cp -R apps/web/dist/client "$home/web.new"
[ ! -d "$home/web" ] || mv "$home/web" "$home/web.old"
mv "$home/web.new" "$home/web"
install -m 755 tools/callback "$bin_dir/.callback.new"
mv -f "$bin_dir/.callback.new" "$bin_dir/callback"
say "Installed $bin_dir/callback, $home/bin/callback-server and $home/web"

# Copies a SQLite database, including what's still in its -wal file (cp
# would miss that), and only if the target doesn't exist yet.
copy_db() {
  [ ! -f "$2" ] || return 0
  bun -e 'import { Database } from "bun:sqlite"; new Database(process.argv[1], { readonly: true }).run("VACUUM INTO ?", [process.argv[2]])' "$1" "$2"
  say "Copied your data from $1"
}

# 4. Move over from the checkout version. Copies, so the old files stay.
# Its launchd agent (`bun run serve`) ran in the
# checkout, with .env and data/job-tracker.db there.
old_plist="$HOME/Library/LaunchAgents/local.job-tracker.plist"
old_dir=""
if [ -f "$old_plist" ]; then
  old_dir=$(/usr/libexec/PlistBuddy -c 'Print :WorkingDirectory' "$old_plist" 2>/dev/null || true)
elif [ -f "$root/data/job-tracker.db" ]; then
  old_dir=$root
fi
# The plist goes last, so an interrupted run finds the old folder again.
if [ -n "$old_dir" ]; then
  if [ ! -f "$home/config.env" ] && [ -f "$old_dir/.env" ]; then
    cp "$old_dir/.env" "$home/config.env"
    say "Copied your settings from $old_dir/.env"
  fi
  [ ! -f "$old_dir/data/job-tracker.db" ] || copy_db "$old_dir/data/job-tracker.db" "$home/callback.db"
  if [ -f "$old_plist" ]; then
    say "Stopping the old tracker in ${old_dir}…"
    launchctl bootout "gui/$(id -u)/local.job-tracker" 2>/dev/null || true
    rm -f "$old_plist"
  fi
fi

# 5. Settings
if [ ! -f "$home/config.env" ]; then
  cp .env.example "$home/config.env"
  say "Created $home/config.env. Change settings any time with: callback config"
fi
chmod 600 "$home/config.env"

case ":$PATH:" in
  *":$bin_dir:"*) ;;
  *) warn "$bin_dir isn't on your PATH. Add this to your shell profile: export PATH=\"$bin_dir:\$PATH\"" ;;
esac

# 6. Start (or restart) it. If the new version doesn't come up, put the
# previous one back and start that.
if ! CALLBACK_HOME=$home "$bin_dir/callback" start; then
  if [ -e "$home/bin/callback-server.old" ]; then
    warn "Going back to the version you had."
    mv -f "$home/bin/callback-server.old" "$home/bin/callback-server"
    if [ -d "$home/web.old" ]; then
      rm -rf "$home/web"
      mv "$home/web.old" "$home/web"
    fi
    CALLBACK_HOME=$home "$bin_dir/callback" start || true
  fi
  exit 1
fi
rm -rf "$home/bin/callback-server.old" "$home/web.old"
version=$(git rev-parse --short HEAD 2>/dev/null || printf '%s' "$ref")
printf 'callback %s, installed %s\n' "$version" "$(date +%F)" >"$home/bin/VERSION"

if [ -n "$from_rs" ]; then
  say "Replaced the Larimar version (callback-rs). Your settings and data stay."
  warn "It had its own tailnet machine, \`callback\`. The app is now at the address above: pair your phone again, and remove the old machine in the Tailscale admin console."
fi
