#!/usr/bin/env bash
# `bun run import:postgres`: one-time move of your data from the old Postgres
# container to the SQLite file the app uses now (./data/job-tracker.db).
#
# Stops the tracker, starts the old Postgres from its Docker volume on a
# random local port, copies every row, then stops Postgres again. The old
# volume is left as it was; delete it yourself once you're happy:
#   docker volume rm job-tracker_pgdata
set -euo pipefail
cd "$(dirname "$0")/../../.."

say() { printf '\033[1m%s\033[0m\n' "$*"; }

volume=job-tracker_pgdata
target=data/job-tracker.db
name=job-tracker-pg-export

if ! docker volume inspect "$volume" >/dev/null 2>&1; then
  echo "No $volume Docker volume, so there's no old Postgres data to import." >&2
  exit 1
fi

# Nothing else may use either database while we copy: stop the tracker
# (and the old Postgres container, if it's still around).
for id in $(docker ps -q --filter label=com.docker.compose.project=job-tracker); do
  docker stop "$id" >/dev/null
done
[ "$(uname)" = Darwin ] && launchctl bootout "gui/$(id -u)/local.job-tracker" 2>/dev/null || true

if [ -e "$target" ]; then
  echo "$target already exists. Move it aside first if you want to import again." >&2
  exit 1
fi

# The password the old Postgres was created with. Passed in PGPASSWORD, not
# the URL, so any character works and it stays out of `ps`.
password=$(grep -E '^POSTGRES_PASSWORD=' .env 2>/dev/null | tail -n 1 | cut -d= -f2- || true)
password=${password%\"}
password=${password#\"}
export PGPASSWORD=${password:-postgres}

say "Starting the old Postgres…"
docker run -d --rm --name "$name" -v "$volume:/var/lib/postgresql/data" -p 127.0.0.1::5432 postgres:16 >/dev/null
trap 'docker stop "$name" >/dev/null' EXIT
for _ in $(seq 1 30); do
  docker exec "$name" pg_isready -U postgres -d job_tracker >/dev/null 2>&1 && break
  sleep 1
done
port=$(docker port "$name" 5432/tcp | head -n 1 | sed 's/.*://')

say "Copying your data…"
mkdir -p data
bun apps/server/scripts/import-postgres.ts "postgres://postgres@127.0.0.1:$port/job_tracker" "$target"

say "Done. Install it with ./install.sh, which moves this data into ~/.callback."
