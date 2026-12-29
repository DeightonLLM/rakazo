#!/usr/bin/env bash
set -euo pipefail

usage() {
  printf '%s\n' \
    'Usage: scripts/build-rakazo-images-with-revision.sh [docker-compose build arguments...]' \
    'Derives the full Git revision and sanitized origin URL, then builds web/api/worker with OCI labels.' \
    'Refuses a dirty checkout. It never starts, recreates, or deploys a service.'
}

if [[ ${1:-} == --help ]]; then
  usage
  exit 0
fi

repo_root=$(git rev-parse --show-toplevel)
cd "$repo_root"
if git status --porcelain=v1 --untracked-files=all | grep -q .; then
  printf '%s\n' 'rakazo build: refusing dirty checkout; build only from a clean, recorded release commit' >&2
  exit 64
fi

revision=$(git rev-parse --verify HEAD)
source_url=$(git remote get-url origin | node "$repo_root/scripts/rakazo-source-url.mjs")
if [[ -z $revision || -z $source_url ]]; then
  printf '%s\n' 'rakazo build: unable to derive revision or repository source' >&2
  exit 64
fi

export RAKAZO_GIT_SHA=$revision
export RAKAZO_GIT_SOURCE=$source_url
overlay=$(mktemp --suffix=.yaml "$repo_root/infra/compose/.rakazo-revision.XXXXXX")
trap 'rm -f -- "$overlay"' EXIT
node "$repo_root/scripts/rakazo-compose-override.mjs" >"$overlay"

docker compose --env-file .env \
  -f infra/compose/docker-compose.yml \
  -f infra/compose/docker-compose.rakazo-hostpi.override.yml \
  -f infra/compose/docker-compose.rakazo-ollama.override.yml \
  -f "$overlay" \
  build "$@"
