# VScoderoid Pro

Native Android host (Kotlin) + one Code-OSS server + Debian 13 arm64 via PRoot + Node.js (IDE runtime only).

## Build (GitHub Actions or Codespaces)
CI (`.github/workflows/build.yml`) does it all. Locally: `sudo apt install patchelf binutils`, `bash tools/fetch-proot.sh`,
then `gradle :app:assembleDebug` (Gradle 8.10+, JDK 17). The build fails on purpose if PRoot is missing.

## Storage
- Public: `/storage/emulated/0/.VScoderoid-pro/` (+ `.nomedia` marker file). Projects only. Changeable with the folder picker. Bind-mounted as `/workspace`.
- Private (`filesDir`): Debian rootfs, PRoot, Node.js, engine, extensions, downloads, logs. Deleting projects cannot break the IDE.

## Setup flow (automatic on first launch)
device check -> download Debian (sha256 from the same release dir) -> extract to `debian.partial`, validate, atomic rename ->
configure -> apt base packages -> Node.js (sha256 from SHASUMS256.txt) -> Code-OSS engine (sha256 from `assets/engine.json`).
State is in `setup-state.properties`; interrupted runs resume, failed runs stop with the error shown and a Retry button.

## Status of this round
See TESTING.md. Nothing has been compiled or run on a device yet.
