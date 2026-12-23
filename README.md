<div align="center">

<img src="public/icons/icon.svg" width="96" alt="Deckly logo">

# Deckly

**A control deck for your computer that runs in the browser of any phone or tablet on your home network.**
Launch apps and terminals, control music and volume, watch your system, keep an eye on Claude Code and Codex sessions.
No cloud, no account, no build step.

[![License: MIT](https://img.shields.io/badge/license-MIT-22d3ee)](LICENSE)
![Windows 10/11](https://img.shields.io/badge/Windows-10%20%7C%2011-a78bfa)
![Linux](https://img.shields.io/badge/Linux-X11%20%7C%20Wayland-a78bfa)
![macOS preview](https://img.shields.io/badge/macOS-preview-a78bfa)
![Node.js 20.11+](https://img.shields.io/badge/Node.js-20.11%2B-34d399)
[![Sponsor @xSuri](https://img.shields.io/badge/Sponsor-%40xSuri-ea4aaa?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/xSuri)

[Install](#install) · [Windows](#windows) · [Linux](#linux) · [macOS](#macos-preview) · [Roadmap](#roadmap) · [Polski opis](README.pl.md)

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
<img src="docs/media/en/tour-desktop.webp" alt="Deckly on the desktop: tiles, widgets, page switching and the full screen player" width="100%">
<img src="docs/media/en/phones.webp" alt="Deckly on a phone: home page, music page, full screen player and the Claude window" width="100%">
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
- Timers, smart home (Smart Life / Tuya cloud, Home Assistant), page links.
- A guided editor for every action type, where you can test a button before saving it, and a confirmation step for risky ones.

**Widgets that resize themselves**
Now playing (with cover colors and a full screen player with audio bars), volume, mixer, clock, system stats, timer,
dev servers on local ports, recent VS Code projects with Git status, Claude Code and Codex. Optional add-ons bring
GitHub, a focus mode, a site monitor, your calendar and time per project.

**Made for developers**
- *Servers*: every dev server listening on a port, named after its project. Open it, or stop it.
- *Projects*: your recent VS Code folders with branch and changes. Open in VS Code, a terminal, Claude Code or Explorer.
- *Claude Code*: sessions on this PC and their state (waiting for you, working, background tasks, done), your 5 hour
  and weekly limits, token usage per day, week and month, per model and per place (VS Code, desktop app, terminal).
  Notifications when a session waits for you or finishes, also as push notifications on your phone.
- *Codex (ChatGPT)*: the same for OpenAI Codex, off until you turn it on in the Claude and Codex window.

**A real desktop app on Windows**
`Deckly.exe` keeps the server alive with a tray icon, opens the panel in its own WebView2 window, restarts after a
crash and allows only one copy. Next to the clock it can show live **CPU and GPU gauges** with temperatures; hovering
them opens a detailed flyout. To the left of them is a gauge with your limit and sessions from Claude Code or Codex. With both
on, **double click** it or rest the mouse on it for five seconds to switch between them; the flyout always shows the one you
see on the taskbar.

<div align="center">
<img src="docs/media/en/taskbar-flyouts.webp" alt="Taskbar flyouts: computer details and Claude Code limits" width="78%">
<img src="docs/media/en/tray-menu.png" alt="Tray menu" width="20%">
</div>

**System monitor**
Live CPU (per thread), memory, GPU, disks and network with an hour of history, processes and hardware details. On Windows
also fan control through an optional admin helper with hard safety limits.

<div align="center">
<img src="docs/media/en/monitor-live.webp" alt="System monitor with live charts and the process list" width="100%">
</div>

**Arrange it your way**
Drag tiles to any cell, resize them from 1x1 to 6x6, add pages, pick icons and colors. Phones get a dock and swipe
between pages; tablets and desktops get a sidebar.

<div align="center">
<img src="docs/media/en/arrange.webp" alt="Edit mode: dragging a tile to a new place" width="100%">
</div>

**And more**
Automations (at a time, after boot, when an app is in front, when idle, when it gets hot), a command palette
(Ctrl + K), touchpad and keyboard from the phone, shared clipboard, an iPhone lock screen widget (Scriptable),
history of actions, light and dark themes, reduced motion support.

| | |
| --- | --- |
| <img src="docs/media/en/claude.webp" alt="Claude window: limits, tokens and sessions"> | <img src="docs/media/en/editor.webp" alt="New button editor with action types"> |
| <img src="docs/media/en/player.webp" alt="Full screen player"> | <img src="docs/media/en/settings.webp" alt="Settings"> |

## Windows, Linux and macOS

Windows is where Deckly grew up and where it can do the most. Linux works with X11 and Wayland. **macOS is a preview**: it
was written without a Mac at hand.

| | Windows | Linux | macOS |
| --- | --- | --- | --- |
| Apps, files, websites, terminal, scripts | yes | yes | yes |
| Music and cover art | yes | yes (MPRIS players and browsers) | Spotify and Apple Music |
| Volume, output device, microphone | yes | yes (PipeWire, PulseAudio) | yes, output with `switchaudio-osx` |
| Volume per app | yes | yes | no |
| Hotkeys, typing, touchpad | yes | yes (`xdotool`, or `ydotool` on Wayland) | yes, after you allow it in Accessibility |
| Page that follows the app in front | yes | X11, Sway, Hyprland | yes |
| System monitor | yes | yes | yes |
| Dev servers, VS Code projects, Claude Code, Codex | yes | yes | yes |
| Tray icon, taskbar gauges, fans, audio bars | yes | no | no |

The panel shows only what works on your computer. **Settings > Computer** lists what is missing and gives you one command
that installs it. On Wayland, switching to a window works in Sway and Hyprland. GNOME and KDE show Deckly only the windows
of older X11 apps there.

Hotkeys, typing and the touchpad on Wayland need `ydotool` 1.0 or newer with its `ydotoold` service running. Ubuntu 24.04
and Debian 13 install version 0.1.8, which is too old. Debian has a newer one in backports.

## Install

Pick your system. Each guide covers installing, updating and removing Deckly.

**[Windows](#windows)** · **[Linux](#linux)** · **[macOS](#macos-preview)** · **[From source](#from-source)**

When it runs, go to [Connect your phone](#connect-your-phone).

### Windows

For Windows 10 and 11. No admin rights needed, Node.js is included.

1. Download **`Deckly-<version>-setup.exe`** from the [latest release](https://github.com/xSuri/deckly/releases/latest) and run it.
   It installs for your Windows user only.
2. Windows SmartScreen may say it protected your PC, because the installer is not code signed yet. Choose
   **More info**, then **Run anyway**. Everything in the installer is built from this repository.
3. Deckly starts in the tray next to the clock and opens the panel.
4. When Windows asks about the firewall, allow **private networks**. Otherwise your phone cannot reach the panel.

**Start with Windows:** the switch is in the tray menu.

**Update:** Deckly checks [GitHub Releases](https://github.com/xSuri/deckly/releases) every 6 hours, and right away with
*Check for updates* in the tray menu. When a new version is ready, an *Update* button appears in the top right of the panel,
so you choose the moment. If you leave it, the version is installed the next time Deckly starts. It accepts only releases
signed with the project key, starts the new version on trial and goes back to the previous one if it does not come up.

**Remove:** Windows Settings > Apps > Deckly. Your pages, settings and logs stay in `%LOCALAPPDATA%\Deckly` until you delete
that folder.

<details>
<summary><b>Optional: temperatures, GPU stats and fan control</b></summary>

- GPU stats need an NVIDIA card.
- CPU temperature without admin rights comes from [HWiNFO](https://www.hwinfo.com/) (enable *Report value in Gadget* for the
  CPU sensor).
- Fan control needs the [PawnIO](https://pawnio.eu) driver and admin mode, which you turn on in Settings > Computer. Windows
  asks for consent (UAC) once, and once more when a new version brings a new admin helper.

Logs live in `%LOCALAPPDATA%\Deckly\logs\app.log`.

</details>

<details>
<summary><b>Removing admin mode by hand</b></summary>

Uninstalling Deckly also removes the scheduled task of admin mode, its helper in `%ProgramFiles%\Deckly` and its registry key.
With *confirm on this PC* turned on, Windows shows one question first. If something is left over, remove it from an
administrator PowerShell:

```powershell
schtasks /Delete /TN "Deckly (tryb administratora)" /F
Remove-Item "$env:ProgramFiles\Deckly" -Recurse -Force
Remove-Item "HKLM:\SOFTWARE\Deckly" -Recurse -ErrorAction SilentlyContinue
```

</details>

### Linux

For x64, arm64 and armv7 with glibc 2.28 or newer (Ubuntu 20.04, Debian 11, Fedora, Arch and newer), on X11 or Wayland.

1. Run this in a terminal as your normal user, without `sudo`:

   ```bash
   curl -fsSL https://github.com/xSuri/deckly/releases/latest/download/install.sh | sh
   ```

   The [script](installer/install.sh) downloads Deckly and its own Node.js, checks both and puts them in your home folder.
   Nothing is installed system wide. Then the panel opens.
2. Open **Settings > Computer** in the panel. It lists the small tools Deckly uses for hotkeys, windows, sound and the clipboard,
   and gives you one command that installs the missing ones. On Ubuntu with X11 that is usually:

   ```bash
   sudo apt install xdotool wmctrl xclip pulseaudio-utils
   ```

3. If you use a firewall, let your home network in:

   ```bash
   sudo ufw allow from 192.168.0.0/16 to any port 7788 proto tcp
   ```

**Start with your computer:** `deckly autostart on`

**Update:** an *Update* button appears in the top right of the panel when a new version is out, or run `deckly update`. Deckly
accepts only releases signed with the project key and goes back to the previous version if the new one does not start.

**Remove:** `deckly uninstall`. Your pages and settings stay in `~/.local/share/deckly` until you delete that folder.

<details>
<summary><b>All commands and how it runs</b></summary>

```bash
deckly                 # open the panel
deckly status          # is it running, and the address for your phone
deckly pin             # set the first PIN, phones can't connect without it
deckly restart         # start it again
deckly stop            # close it
deckly logs            # what happened lately
deckly help            # everything else
```

Deckly runs as a systemd service of your user. Without systemd it runs as a plain background process. If the terminal
does not know the `deckly` command, add `~/.local/bin` to your `PATH`.

Alpine and other systems with musl need their own Node.js 20.11 or newer. The script finds it.

</details>

### macOS (preview)

For macOS 11 or newer, Apple silicon and Intel. **This version was written without a Mac at hand**, so expect rough edges and
please [open an issue](https://github.com/xSuri/deckly/issues) when something breaks.

1. Open Terminal and run this, without `sudo`:

   ```bash
   curl -fsSL https://github.com/xSuri/deckly/releases/latest/download/install.sh | sh
   ```

   The [script](installer/install.sh) downloads Deckly and its own Node.js, checks both and puts them in your home folder. Then
   the panel opens.
2. Hotkeys, typing and the touchpad need your permission: **System Settings > Privacy & Security > Accessibility**. Look for
   `node` on that list.
3. macOS asks once before Deckly may control Spotify or Music. Allow it to get the track and the cover in the panel.
4. To switch the sound output from the panel, install one more tool: `brew install switchaudio-osx`

**Start with your Mac:** `deckly autostart on`

**Update:** an *Update* button appears in the top right of the panel when a new version is out, or run `deckly update`. Deckly
accepts only releases signed with the project key and goes back to the previous version if the new one does not start.

**Remove:** `deckly uninstall`. Your pages and settings stay in `~/Library/Application Support/Deckly` until you delete that
folder.

The commands are the same as on Linux: `deckly help` lists them. Deckly runs as a launchd agent of your user.

### Connect your phone

1. In the panel on your computer click the logo in the corner and set a **PIN**. Until there is one, Deckly works only on the
   computer itself and turns other devices away.
2. Scan the QR code with your phone and type the PIN. The phone has to be in the same Wi-Fi.
3. Add the page to your home screen, and it opens like an app.

On the computer itself the panel is at `http://localhost:7788`.

### From source

For Windows, Linux and macOS with **Node.js 20.11+**.

```bash
git clone https://github.com/xSuri/deckly.git
cd deckly
npm install
npm start
```

- **Windows:** `npm install` also builds `Deckly.exe` and the small helpers with the C# compiler built into Windows, and
  downloads the WebView2 SDK from NuGet (pinned version and SHA-512, every DLL checked for Microsoft's signature). Double click
  `Deckly.exe` to get the tray app.
- **Linux and macOS:** `node bin/deckly.js` gives you the same commands as `deckly`.
- **Update:** `git pull` and `npm install`. A running Deckly restarts its server when the files change (once no action or timer
  is running), and open panels reload when you are not using them. If `launcher/` changed, run `npm run build:app`.
- **Remove:** turn off starting with the computer, close Deckly and delete the folder. On Windows use *Settings > Computer >
  Remove from the computer* first if you turned on admin mode. On Linux and macOS run `node bin/deckly.js uninstall` first.

<details>
<summary><b>Ship your own signed builds</b></summary>

```bash
npm run release -- keygen   # once: your signing key (outside the project) and its public half in app.json
npm run release -- --node   # on Windows: the zip, the Linux and macOS package, install.sh, signed release.json
                            # and an Inno Setup 6 installer with Node.js, in dist/
```

Point `update.channel` in `app.json` (and `CHANNEL` in `installer/install.sh`) at the place where you publish everything from
`dist/channel` (an https URL, on Windows also a folder). Installed copies accept only releases signed with the key whose public
half they ship with.

</details>

### Something not working?

Open Settings, About, **Copy diagnostics**. You get the version, the system and the last errors from the log, without your PIN,
addresses, user name or folders. Read it first, then paste it into a [new issue](https://github.com/xSuri/deckly/issues/new/choose).

## Security

Deckly runs real commands on your computer, so the server is strict by design:

- **LAN only.** Never forward port 7788 (or 7789) to the internet. Push notifications reach your phone through
  Apple's or Google's push service, not through an open port.
- **No PIN, no other devices.** Without a PIN the panel answers only the computer it runs on, and the first PIN can be set only there.
- **PIN** stored as a salted hash, compared in constant time, with a lockout after wrong attempts. A separate
  **guest PIN** can only press the buttons on the pages you choose.
- **Host and Origin checks** on every request (no CSRF, no DNS rebinding), rate limits, and server side validation of
  every action and of the whole config. The client never sends file paths or process names to act on: the server
  looks them up in its own lists.
- **Admin rights only where needed.** The server never runs elevated, and the `deckly` command refuses to run with `sudo`.
  On Windows fan control and service restarts go through a tiny helper (`admin/`) with a closed list of commands, started
  once through UAC by a person at the PC.
- **No telemetry.** The only outgoing requests are the ones you enable: smart home (Tuya cloud, your Home Assistant), push
  notifications, GitHub, the sites you monitor, your calendars, Claude account limits (below), and the update check of the installed copy (a signed file on GitHub, every 6 hours).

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

## Codex (ChatGPT) integration

Off by default. Turn it on in the panel (command palette > Codex) or in Settings > Computer. It works with the Codex CLI,
the desktop app and the editor extension, because they all keep their sessions in `~/.codex`.

- **Sessions, limits and tokens** come from the session files on your PC. Deckly takes the session name and folder, its state,
  model names, token counts, limits and times. Conversation content is never stored or sent anywhere.
- **No login and no requests.** Deckly never opens your ChatGPT login and asks no server. The limits are the last ones Codex
  wrote down, so work on another computer shows up after the next Codex message on this one.
- **Turning it off** stops the reading and deletes what Deckly counted.

Deckly is an independent project, not affiliated with or endorsed by Anthropic or OpenAI. It is also not related to Elgato
Stream Deck.

## Project layout

```
server.js          Express + WebSocket server, routes, guards
actions.js         action runner (open, media, volume, hotkey, terminal, system, preset, ...)
bin/               the deckly command for Linux and macOS
lib/               validation, live stats, Claude, Codex, dev servers, projects, push, certificates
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
- Add-ons you install separately, described below.

### Add-ons

Not everyone needs everything. The plan is to keep Deckly itself small and let you add the rest one piece at a time: install an
add-on, switch it on or off (also for a single phone or tablet), remove it.

**GitHub is the first one.** Turn it on in Settings > Add-ons or in its widget: your pull requests, test results and the reviews that
wait for you, with a notification when the tests finish. It only reads, through the [GitHub CLI](https://cli.github.com) you are
signed in to, so Deckly never sees your password or token. It still comes with Deckly itself. Separate installation is the next step:

1. **Switches first.** What is built in today but not for everyone gets its own switch in Settings > Add-ons: Claude Code, Codex,
   smart home, dev servers, projects, the resting screen.
2. **A smaller download.** Fan control and audio bars on Windows become separate downloads.
3. **Add-ons made by anyone.** An add-on can bring a widget, a type of button, a command or a whole page. One that runs something
   on the computer has to list what it wants to do, and a person at that computer has to agree.
4. **A gallery in the panel** to find, install, update and remove them. Every file is checked before it runs.

Ideas so far:

| | |
| --- | --- |
| **Coding** | Docker (containers, logs, start and stop), more coding agents next to Claude Code and Codex, local models in Ollama and the memory they take |
| **Work day** | Mute and camera for Discord, Teams and Zoom |
| **Home** | Philips Hue without a cloud, weather, waking up other computers in the network |
| **Media** | Spotify (playlists, liked songs, queue), OBS (scenes, recording, microphone) |
| **Look** | Themes, icon packs, ready made pages |

Missing yours, or want one of these first? [Open an issue](https://github.com/xSuri/deckly/issues).

## Support

Deckly is free and open source under the [MIT license](LICENSE), and every feature stays free. If it saves you time
or makes your desk a little nicer, consider sponsoring its development on GitHub:

[![Sponsor @xSuri](https://img.shields.io/badge/Sponsor-%40xSuri-ea4aaa?style=for-the-badge&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/xSuri)

You can also find the heart in the app: in the panel's top bar, in Settings > Support and in the tray menu.
