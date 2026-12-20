# Security policy

Deckly executes real actions on a computer, so security reports are taken seriously.

## Reporting a vulnerability

Please do not open a public issue. Report it privately through GitHub: open the **Security** tab of this repository
and choose **Report a vulnerability**. Include the version, what an attacker needs (same Wi-Fi, a PIN, a guest PIN,
code on the computer), your system and the steps to reproduce.

Deckly is maintained in spare time. You can expect a first answer within a week, and a fix in the next release once
the problem is confirmed. Reporters are credited in the release notes unless they prefer otherwise.

## Supported versions

Only the latest release gets security fixes. On Windows the installed app updates itself from signed releases, on Linux and
macOS run `deckly update`.

## In scope

- Running actions, reading data or changing settings without the right PIN, or as a guest beyond the guest's pages.
- Using the panel from another device while no PIN is set. Without a PIN only the computer itself may use it.
- Bypassing the Host and Origin checks (CSRF, DNS rebinding) or the rate limits and PIN lockout.
- Command injection through actions, config, file names or anything the server passes to PowerShell, a shell,
  AppleScript or a command line tool.
- Escalation through the admin helper (`admin/`) or its named pipe.
- Installing an update that is not signed with the project key.
- Leaking tokens or keys (Claude login, Tuya keys, push keys) to the panel, logs or the network.

## Out of scope

- Exposing the port to the internet. Deckly is built for the local network only and the README says so.
- Attacks that require running code as the same user. Such code can already do what Deckly can.
