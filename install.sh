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
#   ~/.local/bin/callback      the command you use (start, stop, logs, …)
#   ~/.callback/app/           the built app, run by Bun
#   ~/.callback/config.env     your settings
#   ~/.callback/callback.db    your data
#
# Set CALLBACK_HOME or CALLBACK_BIN_DIR to put them elsewhere. It needs Bun,
# and installs it (into ~/.bun) if it's missing.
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

# 2. Build: the web app needs the dev tools (Vite, Tailwind), the result doesn't.
say "Building Callback…"
bun install --frozen-lockfile
bun run build

# 3. Install. Assemble the new app next to the old one with only what runs
# (the same files as the Docker image), then swap the folders.
stage="$home/.app.new"
rm -rf "$stage" "$home/.app.old"
mkdir -p "$stage/apps/web" "$stage/packages" "$bin_dir"
cp package.json bun.lock bunfig.toml "$stage/"
cp -R apps/server "$stage/apps/server"
cp apps/web/package.json "$stage/apps/web/"
cp -R apps/web/dist "$stage/apps/web/dist"
cp -R packages/contracts packages/domain "$stage/packages/"
(cd "$stage" && bun install --frozen-lockfile --production >/dev/null)
[ ! -d "$home/app" ] || mv "$home/app" "$home/.app.old"
mv "$stage" "$home/app"
install -m 755 tools/callback "$bin_dir/.callback.new"
mv -f "$bin_dir/.callback.new" "$bin_dir/callback"
say "Installed $bin_dir/callback and $home/app"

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
  if [ -d "$home/.app.old" ]; then
    warn "Going back to the version you had."
    rm -rf "$home/app"
    mv "$home/.app.old" "$home/app"
    CALLBACK_HOME=$home "$bin_dir/callback" start || true
  fi
  exit 1
fi
rm -rf "$home/.app.old"

# callback-rs used the same folder, database and settings file, so only
# its server and web files go, once this version runs.
if [ -e "$home/bin/callback-server" ]; then
  rm -rf "${home:?}/bin" "${home:?}/web"
  say "Replaced the Larimar version (callback-rs). Your settings and data stay."
  warn "It had its own tailnet machine, \`callback\`. The app is now at the address above: pair your phone again, and remove the old machine in the Tailscale admin console."
fi
