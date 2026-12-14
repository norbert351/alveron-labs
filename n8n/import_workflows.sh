#!/usr/bin/env bash
# Import the maintained Alveron workflows into a running self-hosted n8n instance.
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
WORKFLOWS_DIR="$SCRIPT_DIR/workflows"
N8N_BASE_URL="${N8N_BASE_URL:-http://127.0.0.1:5678}"

: "${N8N_API_KEY:?Set N8N_API_KEY to an n8n public API key before importing workflows}"

WORKFLOWS=(
  alveron-company-analysis.json
  alveron-lead-discovery.json
  alveron-email-send.json
  alveron-follow-up.json
  alveron-opportunity-discovery.json
  alveron-company-intelligence-discovery.json
  alveron-daily-opportunity-briefing.json
  alveron-daily-analytics.json
  alveron-error-handling.json
  alveron-reply-detection.json
  alveron-weekly-website-audit.json
  alveron-public-contact-discovery.json
  alveron-project-event-notifications.json
  alveron-opportunity-source-verification.json
  research-global-business-discovery.json
  research-company-enrichment.json
  research-website-crawl.json
  research-signal-extraction.json
  research-ai-problem-detection.json
  research-opportunity-detection.json
  research-solution-recommendation.json
  research-pipeline-coordinator.json
)

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

for filename in "${WORKFLOWS[@]}"; do
  file="$WORKFLOWS_DIR/$filename"
  if [[ ! -f "$file" ]]; then
    echo "Missing workflow file: $file" >&2
    exit 1
  fi

  echo "== importing $filename =="
  python3 - "$file" "$TMP_DIR/workflow.json" <<'PY'
import json
import sys
with open(sys.argv[1], encoding="utf-8") as source:
    workflow = json.load(source)
workflow.pop("active", None)
with open(sys.argv[2], "w", encoding="utf-8") as target:
    json.dump(workflow, target)
PY

  response_file="$TMP_DIR/response.json"
  workflows_file="$TMP_DIR/workflows.json"
  list_status="$(curl --silent --show-error --output "$workflows_file" --write-out '%{http_code}' \
    --max-time 30 --request GET \
    --header "X-N8N-API-KEY: $N8N_API_KEY" \
    "$N8N_BASE_URL/api/v1/workflows?limit=250")"
  if [[ "$list_status" != "200" ]]; then
    echo "Could not list existing workflows (HTTP $list_status)." >&2
    cat "$workflows_file" >&2
    exit 1
  fi

  existing_info="$(python3 - "$workflows_file" "$TMP_DIR/workflow.json" <<'PY'
import json
import sys
with open(sys.argv[1], encoding="utf-8") as source:
    listing = json.load(source)
with open(sys.argv[2], encoding="utf-8") as source:
    target = json.load(source)
items = listing.get("data", listing if isinstance(listing, list) else [])
match = next((item for item in items if item.get("name") == target.get("name")), None)
if match:
    print(str(match.get("id", "")) + "|" + str(bool(match.get("active", False))).lower())
else:
    print("|false")
PY
)"

  IFS='|' read -r existing_id existing_active <<< "$existing_info"
  if [[ -n "$existing_id" && "$existing_active" == "true" ]]; then
    echo "Skipping active workflow $existing_id. Deactivate it in n8n before importing an update."
    continue
  fi

  method="POST"
  endpoint="$N8N_BASE_URL/api/v1/workflows"
  if [[ -n "$existing_id" ]]; then
    method="PUT"
    endpoint="$N8N_BASE_URL/api/v1/workflows/$existing_id"
    echo "Updating inactive workflow $existing_id"
  fi
  status="$(curl --silent --show-error --output "$response_file" --write-out '%{http_code}' \
    --max-time 30 --request "$method" \
    --header "X-N8N-API-KEY: $N8N_API_KEY" \
    --header "Content-Type: application/json" \
    --data-binary "@$TMP_DIR/workflow.json" \
    "$endpoint")"

  if [[ "$status" != "200" && "$status" != "201" ]]; then
    echo "Import/update failed for $filename (HTTP $status):" >&2
    cat "$response_file" >&2
    exit 1
  fi

  python3 - "$response_file" <<'PY'
import json
import sys
with open(sys.argv[1], encoding="utf-8") as source:
    result = json.load(source)
workflow = result.get("data", result)
print(f"Imported: {workflow.get('name', 'unknown')} (id: {workflow.get('id', 'unknown')})")
PY
done

echo "Import complete. Review each workflow in the n8n editor and activate only the workflows you intend to run."
