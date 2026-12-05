#!/bin/bash
# Runs INSIDE Debian (via PRoot) during first-time setup. Installs only what the IDE/terminal needs.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive LANG=C.UTF-8
echo 'APT::Sandbox::User "root";' > /etc/apt/apt.conf.d/01-vscoderoid-proot   # _apt cannot drop privileges under proot
echo 'force-unsafe-io' > /etc/dpkg/dpkg.cfg.d/01-vscoderoid
apt-get update
apt-get install -y --no-install-recommends ca-certificates curl git procps less locales xz-utils openssh-client bash-completion
for p in ca-certificates curl git procps; do
  dpkg -s "$p" >/dev/null 2>&1 || { echo "missing package: $p" >&2; exit 1; }
done
echo "BASE_OK"
