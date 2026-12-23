#!/usr/bin/env bash
# Run JetBrains WebStorm's own inspections and formatter headlessly over the
# repo, using the shared settings committed in .idea/ (inspection profile
# "SkyRun" and the project code style). Same engine as the IDE's
# Code > Inspect Code and Code > Reformat Code.
#
#   WEBSTORM_HOME=/path/to/WebStorm-2026.3.2 tools/jetbrains-check.sh
#
# Writes the raw XML results to docs/jetbrains/raw/ and a summary to stdout.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WS="${WEBSTORM_HOME:?set WEBSTORM_HOME to an unpacked WebStorm}"
OUT="$ROOT/docs/jetbrains/raw"
rm -rf "$OUT"; mkdir -p "$OUT"
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/tmp/xdg-$$}"; mkdir -p "$XDG_RUNTIME_DIR"; chmod 700 "$XDG_RUNTIME_DIR"

if [[ "${1:-}" == "--format" ]]; then
  "$WS/bin/format.sh" -r -s "$ROOT/.idea/codeStyles/Project.xml" -m "*.js,*.mjs,*.css,*.html" \
    "$ROOT/public" "$ROOT/test" "$ROOT/tools" "$ROOT/worker"
fi

"$WS/bin/inspect.sh" "$ROOT" "$ROOT/.idea/inspectionProfiles/SkyRun.xml" "$OUT" -v2 -format xml
echo "--- WebStorm inspection results ($(ls "$OUT" | wc -l) result files) ---"
for f in "$OUT"/*.xml; do
  [[ -e "$f" ]] || continue
  n=$(grep -c "<problem>" "$f" || true)
  echo "$(basename "$f" .xml): $n"
done
