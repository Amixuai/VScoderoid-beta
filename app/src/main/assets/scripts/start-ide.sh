#!/bin/bash
# Runs INSIDE Debian. Starts the one Code-OSS server. Bound to loopback only, token-protected.
set -euo pipefail
export HOME=/root SHELL=/bin/bash LANG=C.UTF-8
E=/opt/vscoderoid/engine
D=/root/.vscoderoid
mkdir -p "$D/data" "$D/extensions" /workspace
[ -x "$E/node" ] || { echo "engine node missing: $E/node" >&2; exit 1; }

# shared environment: the server (and therefore every terminal and extension) gets the same PATH as Tools & Runtimes
bash /opt/vscoderoid/scripts/prepare-env.sh || true
. "$D/env.sh"

# The engine's own node is NOT on PATH: users install their own Node/Python/etc. with apt/nvm like on desktop.
exec "$E/node" "$E/out/server-main.js" \
  --host 127.0.0.1 --port "${VSC_PORT:?VSC_PORT not set}" \
  --connection-token-file "$D/token" \
  --accept-server-license-terms \
  --server-data-dir "$D/data" --extensions-dir "$D/extensions" \
  --telemetry-level off
