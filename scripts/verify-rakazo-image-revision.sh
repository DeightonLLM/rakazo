#!/usr/bin/env bash
set -euo pipefail

repo_root=$(git rev-parse --show-toplevel)
cd "$repo_root"
if git status --porcelain=v1 --untracked-files=all | grep -q .; then
  printf '%s\n' 'rakazo revision proof: refusing dirty checkout; run from the exact clean build commit' >&2
  exit 64
fi

expected_revision=$(git rev-parse --verify HEAD)
expected_source=$(git remote get-url origin | node "$repo_root/scripts/rakazo-source-url.mjs")
if [[ -z $expected_revision || -z $expected_source ]]; then
  printf '%s\n' 'rakazo revision proof: unable to derive revision or source URL' >&2
  exit 64
fi

for image in rakazo-web:latest rakazo-api:latest rakazo-worker:latest; do
  labels=$(docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}{{ "\t" }}{{ index .Config.Labels "org.opencontainers.image.source" }}' "$image")
  actual_revision=${labels%%$'\t'*}
  actual_source=${labels#*$'\t'}
  if [[ $actual_source == *://*@* ]]; then
    printf 'rakazo revision proof: refusing credential-bearing source label on %s\n' "$image" >&2
    exit 65
  fi
  if [[ $actual_revision != "$expected_revision" || $actual_source != "$expected_source" ]]; then
    printf 'FAIL image=%s expected_revision=%s actual_revision=%s source_match=%s\n' \
      "$image" "$expected_revision" "$actual_revision" "$([[ $actual_source == "$expected_source" ]] && printf yes || printf no)" >&2
    exit 1
  fi
  printf 'PASS image=%s revision=%s source=%s\n' "$image" "$actual_revision" "$actual_source"
done
