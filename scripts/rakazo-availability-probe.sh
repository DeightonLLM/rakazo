#!/usr/bin/env bash
set -euo pipefail

PUBLIC_URL=${RAKAZO_PROBE_PUBLIC_URL:-https://agents.core-distro.com/}
PUBLIC_API_URL=${RAKAZO_PROBE_PUBLIC_API_URL:-https://agents.core-distro.com/rakazo/health}
WEB_UPSTREAM_URL=${RAKAZO_PROBE_WEB_URL:-http://127.0.0.1:5173/}
API_UPSTREAM_URL=${RAKAZO_PROBE_API_URL:-http://127.0.0.1:3100/health}
CURL_BIN=${RAKAZO_PROBE_CURL:-curl}
TIMEOUT_SECONDS=${RAKAZO_PROBE_TIMEOUT_SECONDS:-10}

fail() {
  printf 'FAIL rakazo-availability %s\n' "$1" >&2
  exit 1
}

http_metadata() {
  local label=$1 url=$2 response status content_type
  if ! response=$("$CURL_BIN" --silent --show-error --fail \
    --max-time "$TIMEOUT_SECONDS" --output /dev/null \
    --write-out '%{http_code}\t%{content_type}' "$url" 2>/dev/null); then
    fail "$label request failed"
  fi
  status=${response%%$'\t'*}
  content_type=${response#*$'\t'}
  [[ $status == 200 ]] || fail "$label returned HTTP $status"
  printf '%s\n' "$content_type"
}

if ! public_html=$("$CURL_BIN" --silent --show-error --fail \
  --max-time "$TIMEOUT_SECONDS" "$PUBLIC_URL" 2>/dev/null); then
  fail 'public page request failed'
fi
if ! grep -Fq '<title>C.O.R.E.' <<<"$public_html"; then
  fail 'public page title mismatch'
fi
printf '%s\n' 'PASS public-page'

http_metadata public-api "$PUBLIC_API_URL" | grep -qi '^application/json' \
  || fail 'public API route is not JSON'
printf '%s\n' 'PASS public-api-route'

http_metadata web-upstream "$WEB_UPSTREAM_URL" >/dev/null
printf '%s\n' 'PASS web-upstream'

http_metadata api-upstream "$API_UPSTREAM_URL" | grep -qi '^application/json' \
  || fail 'local API health route is not JSON'
printf '%s\n' 'PASS api-upstream'

printf '%s\n' 'PASS rakazo-availability-probe'
