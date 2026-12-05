#!/usr/bin/env bash
# Fetches PRoot (+loader, +libtalloc) for aarch64 from the Termux repository, verifies the repo's SHA256,
# and places them in jniLibs so Android extracts them to nativeLibraryDir (the only place exec is allowed).
# Needs: curl, ar, tar, awk, sha256sum, patchelf, readelf (apt install patchelf binutils)
set -euo pipefail
BASE="https://packages.termux.dev/apt/termux-main"
OUT="$(cd "$(dirname "$0")/.." && pwd)/app/src/main/jniLibs/arm64-v8a"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
mkdir -p "$OUT"

curl -fsSL "$BASE/dists/stable/main/binary-aarch64/Packages" -o "$WORK/Packages"

field() { # <package> <field>
  awk -v p="$1" -v f="$2" 'BEGIN{RS="";FS="\n"}
    { hit=0; val="";
      for(i=1;i<=NF;i++){ if($i=="Package: " p) hit=1; if(index($i,f": ")==1) val=substr($i,length(f)+3) }
      if(hit){ print val; exit } }' "$WORK/Packages"
}

fetch_deb() {
  local p="$1" file sha
  file="$(field "$p" Filename)"; sha="$(field "$p" SHA256)"
  [ -n "$file" ] && [ -n "$sha" ] || { echo "ERROR: package '$p' not found in Termux index" >&2; exit 1; }
  curl -fsSL "$BASE/$file" -o "$WORK/$p.deb"
  echo "$sha  $WORK/$p.deb" | sha256sum -c -
  mkdir -p "$WORK/$p"
  ( cd "$WORK/$p" && ar x "../$p.deb" && tar -xf data.tar.* )
}

PFX="data/data/com.termux/files/usr"
fetch_deb proot
fetch_deb libtalloc

cp "$WORK/proot/$PFX/bin/proot" "$OUT/libproot.so"
cp "$WORK/proot/$PFX/libexec/proot/loader" "$OUT/libproot-loader.so"
TL="$(ls "$WORK/libtalloc/$PFX/lib/"libtalloc.so.2* | head -n1)"
cp -L "$TL" "$OUT/libtalloc.so"
chmod 755 "$OUT"/*.so

# Android only packages lib*.so names, so point proot at the renamed talloc and drop Termux paths.
patchelf --replace-needed libtalloc.so.2 libtalloc.so "$OUT/libproot.so"
patchelf --remove-rpath "$OUT/libproot.so" || true
patchelf --set-soname libtalloc.so "$OUT/libtalloc.so"

readelf -h "$OUT/libproot.so" | grep -q AArch64 || { echo "ERROR: proot is not AArch64" >&2; exit 1; }
for n in $(readelf -d "$OUT/libproot.so" | awk '/NEEDED/{gsub(/[\[\]]/,"",$5); print $5}'); do
  case "$n" in
    libtalloc.so|libc.so|libdl.so|libm.so|liblog.so) ;;
    *) echo "ERROR: proot needs unexpected library '$n' - extend this script to bundle it" >&2; exit 1 ;;
  esac
done
echo "proot ready in $OUT"
ls -l "$OUT"
