# VScoderoid Pro

Native Android host (Kotlin) + ONE Code-OSS server (with its own matching Node.js) + Debian 13 arm64 via PRoot.

## One-time setup (phone is enough)
1. Repo > Settings > Secrets and variables > Actions > New secret: `KEY_PASSWORD` = long random string (25+ chars). Save it somewhere safe.
2. Actions > `make-keystore` > Run workflow (creates the permanent signing key; never overwrites it).
3. Actions > `build-engine` > Run workflow (builds Code-OSS arm64; it triggers the APK build when done).
After that: every push to `main` builds a signed APK and publishes it under Releases. Install it over the old app - no uninstall.
The signing key and `KEY_PASSWORD` must never change, or Android will refuse updates.

## Storage
- Public: `/storage/emulated/0/.VScoderoid-pro/` (+ `.nomedia` marker file). Projects only; changeable with the folder picker; mounted as `/workspace`.
- Private (`filesDir`): Debian rootfs, PRoot, engine, extensions, downloads, logs.

## Setup flow (automatic on first launch)
device check -> Debian download (sha256) -> extract + validate + atomic rename -> configure -> apt base packages -> engine (sha256 from `assets/engine.json`, written by CI).

## Mobile keys
Bottom bar: Esc, Tab, sticky Ctrl/Alt/Shift (also apply to the next letter typed on the soft keyboard), F1 (Command Palette), arrows, Home/End/PgUp/PgDn, symbols.
