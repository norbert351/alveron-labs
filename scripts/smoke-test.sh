#!/usr/bin/env bash
set -Eeuo pipefail

API_URL="${ALVERON_API_URL:-http://127.0.0.1:3100}"
WEB_URL="${ALVERON_WEB_URL:-http://127.0.0.1:3101}"
N8N_URL="${N8N_BASE_URL:-http://127.0.0.1:5678}"
SEARXNG_URL="${ALVERON_SEARXNG_URL:-http://127.0.0.1:8080}"

check() {
  local label="$1"
  local url="$2"
  if curl --silent --show-error --fail --max-time 10 "$url" >/dev/null; then
    printf '[OK] %s\n' "$label"
  else
    printf '[FAIL] %s (%s)\n' "$label" "$url" >&2
    exit 1
  fi
}

check "API liveness" "$API_URL/api/health"
check "API and database readiness" "$API_URL/api/ready"
check "Dashboard HTTP response" "$WEB_URL"
check "n8n health" "$N8N_URL/healthz"
check "SearXNG HTTP response" "$SEARXNG_URL/"

printf '\nBasic service smoke tests passed. Provider credentials, workflow activation and full opportunity-to-client delivery still require separate tests.\n'
