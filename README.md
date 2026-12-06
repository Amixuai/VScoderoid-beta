# VScoderoid Pro

Native Android host (Kotlin) + ONE Code-OSS server (with its own matching Node.js) + Debian 13 arm64 via PRoot.

## Builds and updates (beta)
Signing key: `signing/beta.keystore` is committed in the repo on purpose (testing build, no secrets needed). It must never change,
or Android will refuse to install new APKs over the old one. (Anyone can read it, so this is NOT for a public release.)
1. Push to `main` -> `build` workflow -> signed APK under Releases. Install over the old app, no uninstall.
2. Run `build-engine` once (Actions tab, 40-90 min); it triggers a new APK build when done.

## Storage
- Public: `/storage/emulated/0/.VScoderoid-pro/` (+ `.nomedia` marker file). Projects only; changeable with the folder picker; mounted as `/workspace`.
- Private (`filesDir`): Debian rootfs, PRoot, engine, extensions, downloads, logs.

## Setup flow (automatic on first launch)
device check -> Debian download (sha256) -> extract + validate + atomic rename -> configure -> apt base packages -> engine (sha256 from `assets/engine.json`, written by CI).

## Mobile keys
Bottom bar: Esc, Tab, sticky Ctrl/Alt/Shift (also apply to the next letter typed on the soft keyboard), F1 (Command Palette), arrows, Home/End/PgUp/PgDn, symbols.
