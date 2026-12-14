# Contributing to Deckly

Thanks for wanting to help. Deckly runs real commands on people's PCs, so changes are reviewed with security first.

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
  after `audio/` run `npm run build:audio`.

## Before you open a pull request

- `npm test` passes.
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

**Adding an action type**
`actions.js` and `lib/validate.js` on the server, `public/js/action-types.js` (description, icon, validation) and a form
in `public/js/action-forms.js` in the panel. Types that run on the PC also go into `SERVER_TYPES` in `public/js/run.js`.

**Frontend**
- Plain ES modules, no framework and no build step. Build DOM with `h()`; use `innerHTML` only with `esc()`.
- UI text is Polish for now (an English UI is planned). Keep it human and short, without jargon, without emoji (use the
  line icons from `public/js/icons.js`) and without dashes as punctuation.
- Animate only `transform` and `opacity`, respect reduced motion. Hover means color and outline, no lifting and no
  shadows. Touch targets are at least 44 px.
- Colors come from tokens in `public/css/tokens.css`.

## Questions and ideas

Open an issue. For security problems, please follow [SECURITY.md](SECURITY.md) instead.
