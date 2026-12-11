#!/bin/bash
# Runs INSIDE Debian before the IDE starts. Idempotent. Makes the terminal, the Code-OSS extension host and
# Tools & Runtimes use ONE shared environment: same PATH, same apt/dpkg setup, same /usr/local, ~/.cargo, ~/go, npm globals.
set -u
D=/root/.vscoderoid
mkdir -p "$D" /etc/apt/apt.conf.d /etc/dpkg/dpkg.cfg.d /usr/local/bin /usr/sbin

cat > "$D/env.sh" <<'ENV'
# VScoderoid shared environment (terminal, Code-OSS and Tools & Runtimes). The directories do not have to exist yet:
# tools installed later (cargo install, go install, npm -g, composer global) are found without restarting anything.
for d in /root/.cargo/bin /root/go/bin /usr/local/go/bin /root/.local/bin /root/.config/composer/vendor/bin; do
  case ":$PATH:" in *":$d:"*) ;; *) PATH="$PATH:$d" ;; esac
done
export PATH GOPATH=/root/go
ENV

for f in /root/.bashrc /root/.profile; do
  grep -q 'vscoderoid/env.sh' "$f" 2>/dev/null || \
    printf '\n# VScoderoid shared environment\n[ -f /root/.vscoderoid/env.sh ] && . /root/.vscoderoid/env.sh\n' >> "$f"
done

[ -f /etc/apt/apt.conf.d/01-vscoderoid-proot ] || echo 'APT::Sandbox::User "root";' > /etc/apt/apt.conf.d/01-vscoderoid-proot   # _apt cannot drop privileges under proot
[ -f /etc/dpkg/dpkg.cfg.d/01-vscoderoid ] || echo force-unsafe-io > /etc/dpkg/dpkg.cfg.d/01-vscoderoid
# Same minimal behaviour in the terminal as in Tools & Runtimes: apt does not silently add "recommended" packages
# (this is how installing one tool used to drag in unrelated toolchains). Use --install-recommends if you want them.
[ -f /etc/apt/apt.conf.d/02-vscoderoid-lean ] || printf 'APT::Install-Recommends "false";\nAPT::Install-Suggests "false";\n' > /etc/apt/apt.conf.d/02-vscoderoid-lean
# no systemd inside PRoot: stop package scripts from trying to start services during install
[ -f /usr/sbin/policy-rc.d ] || { printf '#!/bin/sh\nexit 101\n' > /usr/sbin/policy-rc.d; chmod +x /usr/sbin/policy-rc.d; }

# "sudo apt install ..." is what most guides say; we are already (fake) root, so sudo just runs the command.
if ! command -v sudo >/dev/null 2>&1; then
  printf '#!/bin/sh\nwhile [ $# -gt 0 ]; do case "$1" in -u|-g) shift 2 ;; --) shift; break ;; -*) shift ;; *) break ;; esac; done\nexec "$@"\n' > /usr/local/bin/sudo
  chmod +x /usr/local/bin/sudo
fi
exit 0
