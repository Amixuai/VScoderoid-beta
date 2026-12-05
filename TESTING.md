# Test status (Round 1)

Nothing below has been executed on a device. CI compiles the APK; the rest needs a phone.

| # | Test | Status |
|---|------|--------|
| 1 | Fresh APK install | UNTESTED |
| 2 | Automatic Debian setup | UNTESTED |
| 3 | Automatic PRoot setup | UNTESTED (PRoot comes from Termux packages, repo checksum verified in CI) |
| 4 | Automatic IDE installation | BLOCKED: engine package comes from the engine build workflow (Round 2) |
| 5 | IDE startup | BLOCKED by 4 |
| 6 | Terminal | BLOCKED by 4 |
| 7 | Project create/save | UNTESTED |
| 8 | Public/private separation | UNTESTED (by design in code) |
| 9 | Folder picker | UNTESTED |
| 10-13 | Extensions, npm, pip, compilers | BLOCKED by 4 |
| 14 | Local HTML preview | UNTESTED |
| 15 | Git | UNTESTED (git is installed in base step) |
| 16 | Offline startup / Airplane mode | UNTESTED |
| 17 | Restart / crash recovery | UNTESTED (supervisor retries 3x) |
| 18-20 | Storage, CPU/RAM, background service | UNTESTED |

Logs on device: filesDir/logs/setup.log and ide.log.
