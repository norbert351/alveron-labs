#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="${ALVERON_HOME:-/opt/alveron-labs}"
API_ENV="${ALVERON_API_ENV:-/etc/alveron/api.env}"
WEB_ENV="${ALVERON_WEB_ENV:-/etc/alveron/web.env}"
N8N_ENV="${ALVERON_N8N_ENV:-$ROOT/n8n/.env}"
RESEARCH_ENV="${ALVERON_RESEARCH_ENV:-$ROOT/research/.env}"
FAIL=0
WARN=0

ok() { printf '[OK] %s\n' "$1"; }
warn() { printf '[WARN] %s\n' "$1"; WARN=$((WARN+1)); }
fail() { printf '[FAIL] %s\n' "$1"; FAIL=$((FAIL+1)); }

for command in node npm docker curl python3; do
  if command -v "$command" >/dev/null 2>&1; then ok "$command is installed"; else fail "$command is missing"; fi
done

if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
  if (( NODE_MAJOR >= 20 )); then ok "Node.js $NODE_MAJOR"; else fail "Node.js 20 or newer is required"; fi
fi

if docker compose version >/dev/null 2>&1; then ok "Docker Compose plugin is available"; else fail "Docker Compose plugin is missing"; fi

for file in "$API_ENV" "$WEB_ENV" "$N8N_ENV" "$RESEARCH_ENV"; do
  if [[ -f "$file" ]]; then
    if grep -Eq 'CHANGE_ME|REPLACE_ME|example\.com' "$file"; then warn "$file still contains placeholder values"; else ok "$file exists and has no obvious placeholders"; fi
  else
    warn "$file is missing. Copy the matching .env.example and configure secrets outside Git."
  fi
done

if [[ -d "$ROOT" ]]; then ok "Repository directory exists at $ROOT"; else warn "Repository directory $ROOT does not exist yet"; fi

DISK_AVAIL_KB="$(df -Pk / | awk 'NR==2 {print $4}')"
DISK_AVAIL_GB=$((DISK_AVAIL_KB / 1024 / 1024))
if (( DISK_AVAIL_GB >= 8 )); then ok "Root filesystem has ${DISK_AVAIL_GB} GB available"; else warn "Only ${DISK_AVAIL_GB} GB available on root filesystem. Free disk space before builds and backups."; fi

MEM_AVAIL_MB="$(awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo)"
if (( MEM_AVAIL_MB >= 1200 )); then ok "Available memory is ${MEM_AVAIL_MB} MB"; else warn "Available memory is ${MEM_AVAIL_MB} MB. Avoid building API, web, n8n, SearXNG and Ollama concurrently."; fi

if curl -fsS --max-time 3 http://127.0.0.1:3100/api/health >/dev/null 2>&1; then ok "Alveron API health endpoint responds"; else warn "Alveron API is not responding on 127.0.0.1:3100"; fi
if curl -fsS --max-time 3 http://127.0.0.1:3100/api/ready >/dev/null 2>&1; then ok "Alveron API and PostgreSQL readiness check passes"; else warn "Alveron API or PostgreSQL is not ready"; fi
if curl -fsS --max-time 3 http://127.0.0.1:5678/healthz >/dev/null 2>&1; then ok "n8n health endpoint responds"; else warn "n8n is not responding on 127.0.0.1:5678"; fi
if curl -fsS --max-time 3 http://127.0.0.1:8080/ >/dev/null 2>&1; then ok "SearXNG responds on 127.0.0.1:8080"; else warn "SearXNG is not responding on 127.0.0.1:8080"; fi

printf '\nPreflight summary: %s failure(s), %s warning(s).\n' "$FAIL" "$WARN"
if (( FAIL > 0 )); then exit 1; fi
