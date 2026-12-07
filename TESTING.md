# Test status (Round 2)

Nothing below has been executed on a device. CI compiles the APK; the rest needs a phone.

| # | Test | Status |
|---|------|--------|
| 1 | Fresh APK install | UNTESTED |
| 2 | Automatic Debian setup | UNTESTED |
| 3 | Automatic PRoot setup | UNTESTED (PRoot comes from Termux packages, repo checksum verified in CI) |
| 4 | Automatic IDE installation | UNTESTED: needs `build-engine` to succeed once (workflow written, never run) |
| 5 | IDE startup | UNTESTED (depends on 4) |
| 6 | Terminal | UNTESTED (depends on 4) |
| 7 | Project create/save | UNTESTED |
| 8 | Public/private separation | UNTESTED (by design in code) |
| 9 | Folder picker | UNTESTED |
| 10-13 | Extensions, npm, pip, compilers | UNTESTED (depends on 4) |
| 14 | Local HTML preview | UNTESTED |
| 15 | Git | UNTESTED (git is installed in base step) |
| 16 | Offline startup / Airplane mode | UNTESTED |
| 17 | Restart / crash recovery | UNTESTED (supervisor retries 3x) |
| 18-20 | Storage, CPU/RAM, background service | UNTESTED |

Logs on device: filesDir/logs/setup.log and ide.log.

| 21 | Signed update installs over old APK | UNTESTED |
| 22 | Key bar (Esc/Tab/Ctrl/arrows/symbols) | UNTESTED |
| 23 | Preview overlay opens from Live Server / window.open, Back returns to IDE | UNTESTED |
| 24 | Built-in preview fallback when port 5500 resets | UNTESTED |
| 25 | Notification actions Folder / Restart / Stop | UNTESTED |

Known open question: why Live Server on 127.0.0.1:5500 resets inside PRoot is not diagnosed (no server log available). The fallback makes previews work regardless.
| 26 | Status bar swipes left/right and shows all items | UNTESTED |
| 27 | Taller status bar (needs a new build-engine run with statusbar_height) | UNTESTED |
| 28 | Status bar shows ALL items again and swipes (CSS reproduced and verified in headless Chromium on a mock DOM, not on the real VS Code) | PARTLY CHECKED |
| 29 | Status bar height 33 via ?sbh= (needs one more build-engine run) | UNTESTED |
| 30 | Status bar swipe (touch swipe + tap verified in headless Chromium on a mock page that blocks touches like VS Code; not yet on the real app) | PARTLY CHECKED |
| 31 | Volume-down toggles keyboard | UNTESTED |
