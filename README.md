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

## Previews and links (Round 3)
- No toolbar above the IDE any more. Folder / Restart / Stop are actions on the running notification.
- Links and `window.open` from the IDE: `127.0.0.1:<other port>` (Live Server, Vite, Flask...) opens in a preview overlay on top of the IDE.
  Back closes the overlay and returns to the IDE. Back on the IDE itself moves the app to the background (server keeps running).
  Everything that is not localhost opens in the phone browser.
- If the dev server cannot be reached (e.g. `ERR_CONNECTION_RESET`), the same path is served from the workspace by a built-in
  loopback server (`127.0.0.1:8766`, random token, workspace only, auto-reload when files change).

## Status bar
- Swipeable: the bottom status bar scrolls left/right so every item is reachable (CSS injected into the IDE page, no extra UI).
- Taller: `build-engine` has an input `statusbar_height` (default 30, VS Code's own is 22). It patches the Code-OSS source so VS Code's
  layout stays correct. It fails fast (before the long build) if the source no longer matches; set it to 0 to skip the patch.

## Keyboard
Volume-down toggles the soft keyboard while the IDE is on screen (volume-up and all other screens keep normal volume behaviour).
