#!/usr/bin/env bash
# Runs the Publitor end-to-end test under a virtual display.
#   tests/e2e/run.sh                              all scenarios
#   E2E_ONLY=undo,save tests/e2e/run.sh           only these scenarios
#   E2E_PUB_DIR=/path/to/pubs tests/e2e/run.sh    also open real .pub files
# ELECTRON may point to the electron binary (default: app/node_modules).
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
ELECTRON="${ELECTRON:-$ROOT/app/node_modules/electron/dist/electron}"
export APPMAIN="${APPMAIN:-$ROOT/app/main.js}"
export E2E_OUT="${E2E_OUT:-$(mktemp -d)}"
# fresh settings folder per run (recent files, recovery copies, templates)
export XDG_CONFIG_HOME="$E2E_OUT/config"
mkdir -p "$XDG_CONFIG_HOME"
RUN=()
if [ -z "${DISPLAY:-}" ] && command -v xvfb-run >/dev/null; then RUN=(xvfb-run -a -s "-screen 0 1920x1200x24"); fi
"${RUN[@]}" "$ELECTRON" --no-sandbox "$HERE/e2e.js" 2>&1 | grep --line-buffered -v -E 'dbus|Fontconfig|libva|viz_main|gpu_init|sandbox_linux|:ERROR:|^$'
exit "${PIPESTATUS[0]}"
