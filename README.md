<div align="center">

<img src="public/icons/icon.svg" width="96" alt="Deckly logo">

# Deckly

**A control deck for your computer that runs in the browser of any phone or tablet on your home network.**
Launch apps and terminals, control music and volume, watch your system, keep an eye on Claude Code sessions.
No cloud, no account, no build step.

[![License: MIT](https://img.shields.io/badge/license-MIT-22d3ee)](LICENSE)
![Windows 10/11](https://img.shields.io/badge/Windows-10%20%7C%2011-a78bfa)
![Linux](https://img.shields.io/badge/Linux-X11%20%7C%20Wayland-a78bfa)
![macOS preview](https://img.shields.io/badge/macOS-preview-a78bfa)
![Node.js 20.11+](https://img.shields.io/badge/Node.js-20.11%2B-34d399)
[![Sponsor @xSuri](https://img.shields.io/badge/Sponsor-%40xSuri-ea4aaa?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/xSuri)

[Polski opis](README.pl.md)

<a href="https://xsuri.cclabs.pl/images/projects/deckly/film.mp4"><img src="docs/media/film.webp" alt="Scenes from the Deckly film: tiles, music, Claude sessions, the panel on a phone and on a PC" width="100%"></a>

[Watch the full film with sound (41 s)](https://xsuri.cclabs.pl/images/projects/deckly/film.mp4)

</div>

Deckly speaks **English**, **German** and **Polish**. It follows the language of your system, and you can change it in Settings > Panel.
Some of the pictures below were taken with the Polish version.

## Why

Hardware stream decks are great until you want a tile that shows how much of your Claude limit is left, which dev
servers are running, or what your GPU is doing. Deckly turns the tablet on your desk (or the phone in your hand) into
that panel. A small Node server runs on your PC and executes actions; the panel is a fast, touch friendly web app
you open on any device in the same Wi-Fi.

<div align="center">
<img src="docs/media/tour-desktop.webp" alt="Deckly on the desktop: tiles, widgets, page switching and the full screen player" width="100%">
<img src="docs/media/phones.webp" alt="Deckly on a phone: home page, music page, full screen player and the Claude window" width="100%">
</div>

## Features

**Buttons for everything**
- Launch apps (with their real icons), files, folders and websites. Close them again with one tap.
- Open a terminal in a folder, with a command typed in or run: Windows Terminal with PowerShell or cmd, your Linux
  terminal with bash, zsh or fish, or Terminal on a Mac.
- Hotkeys, type text, media keys, volume, per app mixer, output device, microphone.
- System actions: lock, display off, sleep, restart, shut down, empty bin, flush DNS, power plans.
- **Presets**: several steps in one tap (mute Discord and Slack, pause music, open your tools), and a second tap
  restores what was there before.
- Timers, smart home lights and plugs (Smart Life / Tuya cloud), page links.
- A guided editor for every action type, where you can test a button before saving it, and a confirmation step for risky ones.

**Widgets that resize themselves**
Now playing (with cover colors and a full screen player with audio bars), volume, mixer, clock, system stats, timer,
dev servers on local ports, recent VS Code projects with Git status, and Claude Code.

**Made for developers**
- *Servers*: every dev server listening on a port, named after its project. Open it, or stop it.
- *Projects*: your recent VS Code folders with branch and changes. Open in VS Code, a terminal, Claude Code or Explorer.
- *Claude Code*: sessions on this PC and their state (waiting for you, working, background tasks, done), your 5 hour
  and weekly limits, token usage per day, week and month, per model and per place (VS Code, desktop app, terminal).
  Notifications when a session waits for you or finishes, also as push notifications on your phone.

**A real desktop app on Windows**
`Deckly.exe` keeps the server alive with a tray icon, opens the panel in its own WebView2 window, restarts after a
crash and allows only one copy. Next to the clock it can show live **CPU and GPU gauges** with temperatures; hovering
them opens a detailed flyout.

<div align="center">
<img src="docs/media/taskbar-flyouts.webp" alt="Taskbar flyouts: computer details and Claude Code limits" width="78%">
<img src="docs/media/tray-menu.png" alt="Tray menu" width="20%">
</div>

**System monitor**
Live CPU (per thread), memory, GPU, disks and network with an hour of history, processes and hardware details. On Windows
also fan control through an optional admin helper with hard safety limits.

<div align="center">
<img src="docs/media/monitor-live.webp" alt="System monitor with live charts and the process list" width="100%">
</div>

**Arrange it your way**
Drag tiles to any cell, resize them from 1x1 to 6x6, add pages, pick icons and colors. Phones get a dock and swipe
between pages; tablets and desktops get a sidebar.

<div align="center">
<img src="docs/media/arrange.webp" alt="Edit mode: dragging a tile to a new place" width="100%">
</div>

**And more**
Automations (at a time, after boot, when an app is in front, when idle, when it gets hot), a command palette
(Ctrl + K), touchpad and keyboard from the phone, shared clipboard, an iPhone lock screen widget (Scriptable),
history of actions, light and dark themes, reduced motion support.

| | |
| --- | --- |
| <img src="docs/media/claude.webp" alt="Claude window: limits, tokens and sessions"> | <img src="docs/media/editor.webp" alt="New button editor with action types"> |
| <img src="docs/media/player.webp" alt="Full screen player"> | <img src="docs/media/settings.webp" alt="Settings"> |

## Windows, Linux and macOS

Windows is where Deckly grew up and where it can do the most. Linux works with X11 and Wayland. **macOS is a preview**: it
was written without a Mac at hand, so expect rough edges and please [open an issue](https://github.com/xSuri/deckly/issues)
when something breaks.

| | Windows | Linux | macOS |
| --- | --- | --- | --- |
| Apps, files, websites, terminal, scripts | yes | yes | yes |
| Music and cover art | yes | yes (MPRIS players and browsers) | Spotify and Apple Music |
| Volume, output device, microphone | yes | yes (PipeWire, PulseAudio) | yes, output with `switchaudio-osx` |
| Volume per app | yes | yes | no |
| Hotkeys, typing, touchpad | yes | yes (`xdotool`, or `ydotool` on Wayland) | yes, after you allow it in Accessibility |
| Page that follows the app in front | yes | X11, Sway, Hyprland | yes |
| System monitor | yes | yes | yes |
| Dev servers, VS Code projects, Claude Code | yes | yes | yes |
| Tray icon, taskbar gauges, fans, audio bars | yes | no | no |

The panel shows only what works on your computer. **Settings > Computer** lists what is missing and gives you one command
that installs it. On Wayland, switching to a window works in Sway and Hyprland. GNOME and KDE show Deckly only the windows
of older X11 apps there.

## Install

### Windows

1. Download **`Deckly-<version>-setup.exe`** from the [latest release](https://github.com/xSuri/deckly/releases/latest).
   It installs for your Windows user only (no admin rights) and brings its own Node.js.
2. Windows SmartScreen may say it protected your PC, because the installer is not code signed yet. Choose
   **More info**, then **Run anyway**. Everything in the installer is built from this repository.
3. Deckly starts in the tray next to the clock and opens the panel.

### Linux and macOS

```bash
curl -fsSL https://github.com/xSuri/deckly/releases/latest/download/install.sh | sh
```

Run it as your normal user, without `sudo`. The [script](installer/install.sh) downloads Deckly and its own Node.js, checks
both, puts them in your home folder and opens the panel. Nothing is installed system wide. After that:

```bash
deckly                 # open the panel
deckly status          # is it running, and the address for your phone
deckly autostart on    # start with your computer
deckly stop            # close it
deckly help            # everything else
```

Deckly runs as a user service (systemd on Linux, launchd on a Mac). Systems without systemd work too, then it runs as a plain
background process.

### From source

Requirements: **Windows 10 or 11, Linux or macOS** and **Node.js 20.11+**.

```bash
git clone https://github.com/xSuri/deckly.git
cd deckly
npm install      # on Windows it also builds Deckly.exe and the small helpers with the C# compiler built into Windows
npm start        # on Windows you can also double click Deckly.exe for the tray app
```

On Linux and macOS `node bin/deckly.js` gives you the same commands as above. On Windows `npm install` downloads the WebView2 SDK from NuGet with a pinned version and SHA-512 and checks Microsoft's signature
on every DLL. Apart from npm packages, nothing else is downloaded at build time.

### First run

Open `http://localhost:7788` on the computer. To connect a phone or tablet, use **Connect phone** (QR code) in the panel or
in the tray menu. On first start Windows asks about the firewall: allow **private networks**, otherwise your phone cannot
reach the panel. On Linux allow the port if you use a firewall (`sudo ufw allow from 192.168.0.0/16 to any port 7788
proto tcp`). Set a **PIN** in Settings > Security right away.

Optional on Windows: an NVIDIA GPU for GPU stats, [HWiNFO](https://www.hwinfo.com/) for CPU temperature without admin rights
(enable "Report value in Gadget" for the CPU sensor), the [PawnIO](https://pawnio.eu) driver for fan control.
Logs live in `%LOCALAPPDATA%\Deckly\logs\app.log`.

## Updating

- **Windows installer:** Deckly checks [GitHub Releases](https://github.com/xSuri/deckly/releases) every 6 hours, and
  right away from the tray menu (*Check for updates*). It installs only releases signed with the project key,
  starts the new version on trial and goes back to the previous one if it does not come up. Your settings live in
  `%LOCALAPPDATA%\Deckly` and are kept.
- **Linux and macOS:** `deckly update`. It accepts only releases signed with the project key and goes back to the previous
  version if the new one does not start.
- **From source:** `git pull` and `npm install`. A running Deckly restarts its server when the files change (once no
  action or timer is running), and open panels reload when you are not using them. If `launcher/` changed, run
  `npm run build:app`: it rebuilds `Deckly.exe` and switches the running app over.
- When a new version brings a new admin helper, Windows asks for consent (UAC) once, the next time admin mode starts.

## Uninstall

- **Linux and macOS:** `deckly uninstall`. Your pages and settings stay in `~/.local/share/deckly` (on a Mac in
  `~/Library/Application Support/Deckly`) until you delete that folder.
- **Windows installer:** Windows Settings > Apps > Deckly. **From source:** turn off *Start with Windows* in the tray
  menu, quit Deckly and delete the folder.
- On Windows settings and logs stay in `%LOCALAPPDATA%\Deckly` until you delete that folder.
- Admin mode (fans, services) cleans up after itself: uninstalling removes its scheduled task, the helper in
  `%ProgramFiles%\Deckly` and its registry key. With *confirm on this PC* turned on, Windows shows one question first.
  From source, use *Settings > Computer > Remove from the computer* before deleting the folder. If something is left over,
  remove it from an administrator PowerShell:

  ```powershell
  schtasks /Delete /TN "Deckly (tryb administratora)" /F
  Remove-Item "$env:ProgramFiles\Deckly" -Recurse -Force
  Remove-Item "HKLM:\SOFTWARE\Deckly" -Recurse -ErrorAction SilentlyContinue
  ```

### Building your own installer

Forks can ship their own signed releases:

```bash
npm run release -- keygen   # once: your signing key (outside the project) and its public half in app.json
npm run release -- --node   # on Windows: the zip, the Linux and macOS package, install.sh, signed release.json
                            # and an Inno Setup 6 installer with Node.js, in dist/
```

Point `update.channel` in `app.json` (and `CHANNEL` in `installer/install.sh`) at the place where you publish everything from
`dist/channel` (an https URL, on Windows also a folder). Installed copies accept only releases signed with the key whose public half they ship with.

## Security

Deckly runs real commands on your computer, so the server is strict by design:

- **LAN only.** Never forward port 7788 (or 7789) to the internet. Push notifications reach your phone through
  Apple's or Google's push service, not through an open port.
- **PIN** stored as a salted hash, compared in constant time, with a lockout after wrong attempts. A separate
  **guest PIN** can only press the buttons on the pages you choose.
- **Host and Origin checks** on every request (no CSRF, no DNS rebinding), rate limits, and server side validation of
  every action and of the whole config. The client never sends file paths or process names to act on: the server
  looks them up in its own lists.
- **Admin rights only where needed.** The server never runs elevated, and the `deckly` command refuses to run with `sudo`.
  On Windows fan control and service restarts go through a tiny helper (`admin/`) with a closed list of commands, started
  once through UAC by a person at the PC.
- **No telemetry.** The only outgoing requests are the ones you enable: smart home (Tuya cloud), push notifications,
  Claude account limits (below), and the update check of the installed copy (on Linux and macOS only when you run
  `deckly update`).

Found a security problem? Please report it privately, see [SECURITY.md](SECURITY.md).

## Claude Code integration

Deckly reads what Claude Code already keeps on your PC:

- **Sessions** come from `claude agents --json`, run only when the session files change.
- **Limits** come from a status line script Deckly can install for you (one click on the PC; it keeps a backup of
  your `settings.json` and never replaces someone else's status line).
- **Tokens** are counted from local transcripts. Only message ids, model names, token counts and timestamps are read.
  Conversation content is never read, stored or sent anywhere.
- **Account limits (optional, off by default).** With the switch in the Claude window, Deckly uses the Claude Code
  login on this PC to read your plan and limits from `api.anthropic.com/api/oauth/usage`, at most every 5 minutes,
  read only. This endpoint is not a documented public API and may stop working at any time. The token never leaves
  the server module. On a Mac Claude Code keeps its login in the Keychain, which Deckly does not touch, so this option works
  on Windows and Linux.

Deckly is an independent project, not affiliated with or endorsed by Anthropic. It is also not related to Elgato
Stream Deck.

## Project layout

```
server.js          Express + WebSocket server, routes, guards
actions.js         action runner (open, media, volume, hotkey, terminal, system, preset, ...)
bin/               the deckly command for Linux and macOS
lib/               validation, live stats, Claude, dev servers, projects, push, certificates
lib/platform/      everything that differs between Windows, Linux and macOS, one object per system
public/            the panel: ES modules and CSS, no framework, no build
launcher/          Deckly.exe for Windows (C# 5, built with the csc.exe that ships with .NET Framework 4.8)
admin/, audio/     optional Windows helpers: fan control (admin) and audio bars for the player
test/              node --test suite (npm test)
```

Want to help? See [CONTRIBUTING.md](CONTRIBUTING.md). Third-party licenses: [THIRD-PARTY.md](THIRD-PARTY.md).

## Roadmap

- More languages. [CONTRIBUTING.md](CONTRIBUTING.md#languages) explains how to add yours.
- macOS out of preview, once it has run on enough real Macs.
- A tray icon and audio bars on Linux and macOS.

## Support

Deckly is free and open source under the [MIT license](LICENSE), and every feature stays free. If it saves you time
or makes your desk a little nicer, consider sponsoring its development on GitHub:

[![Sponsor @xSuri](https://img.shields.io/badge/Sponsor-%40xSuri-ea4aaa?style=for-the-badge&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/xSuri)

You can also find the heart in the app: in the panel's top bar, in Settings > Support and in the tray menu.
