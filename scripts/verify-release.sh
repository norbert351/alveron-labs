#!/usr/bin/env bash
set -Eeuo pipefail
ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"

echo "== API build and unit tests =="
(cd "$ROOT/api" && npm ci && npm run build && npm run test:unit)

echo "== Dashboard typecheck and production build =="
(cd "$ROOT/web" && npm ci && npx tsc --noEmit && npm run build)

echo "== Workflow JSON and shell syntax =="
python3 - "$ROOT/n8n/workflows" <<'PY'
import json
import pathlib
import sys
directory = pathlib.Path(sys.argv[1])
files = sorted(directory.glob("*.json"))
if not files:
    raise SystemExit("No n8n workflow JSON files found")
for path in files:
    with path.open(encoding="utf-8") as source:
        workflow = json.load(source)
    if not isinstance(workflow.get("nodes"), list) or not isinstance(workflow.get("connections"), dict):
        raise SystemExit(f"Invalid workflow structure: {path.name}")
print(f"Validated {len(files)} workflow JSON files")
PY

while IFS= read -r script; do bash -n "$script"; done < <(find "$ROOT/scripts" "$ROOT/n8n" -maxdepth 1 -type f -name '*.sh' -print)
echo "Release verification completed. This does not replace live provider or VPS smoke tests."
