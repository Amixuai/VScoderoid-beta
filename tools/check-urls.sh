#!/usr/bin/env bash
# CI guard: the URLs hard-coded in Config.kt must exist, otherwise the first-run installer would fail on devices.
set -euo pipefail
CFG="$(cd "$(dirname "$0")/.." && pwd)/app/src/main/java/com/vscoderoid/pro/Config.kt"
ROOTFS_BASE="$(grep -oP 'https://raw\.githubusercontent\.com/[^"]+' "$CFG" | head -n1)"
NODE_VERSION="$(grep -oP 'NODE_VERSION = "\K[^"]+' "$CFG")"
[ -n "$ROOTFS_BASE" ] && [ -n "$NODE_VERSION" ] || { echo "ERROR: cannot parse Config.kt" >&2; exit 1; }
for u in "${ROOTFS_BASE}rootfs.tar.xz" "${ROOTFS_BASE}rootfs.tar.xz.sha256" \
         "https://nodejs.org/dist/v${NODE_VERSION}/SHASUMS256.txt" \
         "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-arm64.tar.xz"; do
  echo "checking $u"; curl -fsIL "$u" >/dev/null || { echo "ERROR: not reachable: $u" >&2; exit 1; }
done
echo "all installer URLs reachable"
