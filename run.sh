#!/bin/sh
# Svara on Linux: ./run.sh [--doctor|--test 5|--list-devices|-v ...]
cd "$(dirname "$0")" || exit 1
[ -x .venv/bin/python ] || { uv venv --python 3.13 .venv && uv pip install --python .venv/bin/python -r requirements-linux.txt; } || exit 1

# The live engine is built here once, and again whenever its sources change.
engine=engine/dist/svara-engine.mjs
if [ ! -f "$engine" ] || [ -n "$(find engine/src engine/vendor engine/build.mjs engine/package-lock.json -newer "$engine" | head -n 1)" ]; then
  node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 15) ? 0 : 1)' 2>/dev/null ||
    { echo "Svara needs Node.js 22.15 or newer on your PATH: https://nodejs.org" >&2; exit 1; }
  echo "Building the speech engine (once)…" >&2
  # The CUDA files npm would fetch are not used: speech runs on Vulkan or the CPU.
  (cd engine && export ONNXRUNTIME_NODE_INSTALL=skip &&
    npm ci --include=dev --no-fund --no-audit --loglevel=error && npm run --silent build && npm prune --omit=dev --no-save --silent) >&2 || exit 1
  # npm can refresh the lockfile timestamp during pruning. A second launch must work offline.
  touch "$engine" || exit 1
fi

[ "$1" = "--onboard" ] && exec sh -c 'echo onboard > "$XDG_RUNTIME_DIR/svara-hotkey.fifo"'   # toggle the voice session in the running Svara
exec .venv/bin/python -m mywhisper --config config-linux.yaml --no-tray "$@"
