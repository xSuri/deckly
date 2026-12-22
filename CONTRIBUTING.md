# Contributing to Deckly

Thanks for wanting to help. Deckly runs real commands on people's computers, so changes are reviewed with security first.

## Getting started

```bash
git clone https://github.com/xSuri/deckly.git
cd deckly
npm install
npm start
npm test
```

- Run a second copy for experiments with its own config and port, so your real setup stays untouched:
  `DECK_CONFIG=<file> PORT=7790 node server.js`.
- `DECK_WATCH=0` turns off the automatic restart and panel reload while you edit files.
- After changes in `launcher/` run `npm run build:app`, after `admin/` run `npm run build:admin`,
  after `audio/` run `npm run build:audio`. These three need Windows, everything else works on Linux and macOS too.

## Before you open a pull request

- `npm test` passes.
- After changes in the panel, the browser tests pass too. They have their own dependencies:
  `npm ci --prefix e2e`, once `npx --prefix e2e playwright install chromium webkit`, then `npm run test:browser`.
- GitHub runs both on every pull request, on Windows and Linux.
- When you test actions on a live server, use harmless and reversible ones (for example a media key), never shutdown,
  file or process actions. Browser tests should intercept `/api/action`, because clicking a tile runs it for real.
- One topic per pull request, with a short description of what changes for the user.
- Commit messages: `type: description` (`feat:`, `fix:`, `docs:`, `refactor:`), in the imperative.

## Rules of the codebase

**Security**
- The panel is for the local network only. Never add anything that expects the port to be reachable from the internet.
- Every new API route sits behind the PIN and the Host and Origin checks. Decide whether guests may use it
  (`GUEST_ROUTES` in `server.js`); the default is no.
- Validate everything on the server (`lib/validate.js` returns a new object with known fields only). Never accept file
  paths, process names or commands from the client: the server looks them up in its own lists.
- PowerShell runs through `-EncodedCommand` or the worker's stdin, never through a concatenated command line. User data
  inside scripts goes through `psq()`.
- The admin helper (`admin/`) accepts a closed list of narrow commands. New admin features get a new narrow command on
  both sides, never a generic one.

**Style**
- The code has no comments. Use clear names and small functions; explain the why in the pull request description.

**Windows, Linux and macOS**
- Everything that differs between systems sits behind one object from `lib/platform/` (`windows.js`, `linux.js`, `macos.js`)
  with the same parts on every system. Routes and actions ask it and never check `process.platform` themselves.
- `can` says what works. The panel gets it as `window.DECKLY_PLATFORM` and reads it through `public/js/platform.js`, so a
  button that can't work is not offered. A new capability goes into all three files; a test compares them.
- Programs are started with an argument list, never through a shell string. Parsers are plain functions with tests in
  `test/unix.test.js`, so you can work on them without the system at hand.
- Not sure how something behaves on a Mac or on your distribution? Say what you tested and where in the pull request.

**Adding an action type**
`actions.js` and `lib/validate.js` on the server, `public/js/action-types.js` (description, icon, validation) and a form
in `public/js/action-forms.js` in the panel. Types that run on the PC also go into `SERVER_TYPES` in `public/js/run.js`.

**Frontend**
- Plain ES modules, no framework and no build step. Build DOM with `h()`; use `innerHTML` only with `esc()`.
- UI text goes through `tr()`, see [Languages](#languages). Keep it human and short, without jargon, without emoji (use
  the line icons from `public/js/icons.js`) and without dashes as punctuation.
- Animate only `transform` and `opacity`, respect reduced motion. Hover means color and outline, no lifting and no
  shadows. Touch targets are at least 44 px.
- Colors come from tokens in `public/css/tokens.css`.

## Languages

Deckly speaks Polish, English and German. The Polish text in the code is the key, the other languages sit in
dictionaries: `public/lang/<code>.json` for the panel, `lib/lang/<code>.json` for the server, `launcher/Lang.cs` for
`Deckly.exe`, `admin/Say.cs` for the admin helper and `installer/setup.iss` for the installer.

- A text is `tr("...")`, a text with values is ``tr`Page ${name}` `` (the key becomes `Page {0}`), and a counted noun is
  `plural(n, one, few, many)` (the value is `one|many`).
- Write whole sentences, never glue one together from translated pieces.
- `node scripts/i18n.js` lists missing and unused texts. `npm test` fails when one is missing or when a text does not fit
  the taskbar flyouts and the tray menu.
- A text without a translation shows in Polish, so nothing breaks while you work.
- You do not speak Polish or German? Open the pull request with the languages you know and say so, the rest gets filled in.

To add a language, add its code to `LANGS`, `LANG_NAMES` and `LOCALES` in `lib/i18n.js`, to `LANG_NAMES` in
`public/js/i18n.js` and to `LANGS` in `scripts/i18n.js`, then create both JSON files. `Deckly.exe`, the admin helper and
the installer have their own lists in the files above.

## Questions and ideas

Open an issue. For security problems, please follow [SECURITY.md](SECURITY.md) instead.
