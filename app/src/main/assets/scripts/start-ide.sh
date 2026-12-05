#!/bin/bash
# Runs INSIDE Debian. Starts the one Code-OSS server. Bound to loopback only, token-protected.
set -euo pipefail
export HOME=/root SHELL=/bin/bash LANG=C.UTF-8
D=/root/.vscoderoid
mkdir -p "$D/data" "$D/extensions" /workspace
# IDE node is intentionally NOT on PATH: users install their own Node/Python/etc. with apt/nvm like on desktop.
exec /opt/vscoderoid/node/bin/node /opt/vscoderoid/engine/out/server-main.js \
  --host 127.0.0.1 --port "${VSC_PORT:?VSC_PORT not set}" \
  --connection-token-file "$D/token" \
  --accept-server-license-terms \
  --server-data-dir "$D/data" --extensions-dir "$D/extensions" \
  --telemetry-level off
