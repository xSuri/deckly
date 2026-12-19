"use strict";

const path = require("path");

const TERMINALS = [
  ["ptyxis", { run: ["--"], tab: ["--tab"], window: ["--new-window"] }],
  ["gnome-terminal", { run: ["--"], tab: ["--tab"], window: ["--window"] }],
  ["konsole", { run: ["-e"], tab: ["--new-tab"], window: [] }],
  ["xfce4-terminal", { run: ["-x"], tab: ["--tab"], window: ["--window"] }],
  ["kgx", { run: ["--"], tab: ["--tab"], window: [] }],
  ["ghostty", { run: ["-e"] }],
  ["kitty", { run: [] }],
  ["wezterm", { run: ["start", "--"] }],
  ["alacritty", { run: ["-e"] }],
  ["foot", { run: [] }],
  ["tilix", { run: ["-e"] }],
  ["terminator", { run: ["-x"], tab: ["--new-tab"] }],
  ["mate-terminal", { run: ["-x"], tab: ["--tab"], window: ["--window"] }],
  ["lxterminal", { run: ["-e"] }],
  ["qterminal", { run: ["-e"] }],
  ["x-terminal-emulator", { run: ["-e"] }],
  ["xterm", { run: ["-e"] }],
];
const SHELLS = ["bash", "zsh", "fish"];

const ENTER_DIR = 'if [ -n "$1" ]; then cd -- "$1" || cd; fi; ';
const SCRIPTS = {
  posix: {
    open: `${ENTER_DIR}exec "$3" -i`,
    run: `${ENTER_DIR}printf '> %s\\n' "$2"; "$3" -ic "$2"; exec "$3" -i`,
  },
  bash: `${ENTER_DIR}exec "$3" -ic 'IFS= read -r -e -p "> " -i "$0" l && history -s -- "$l" && eval "$l"; exec "$BASH" -i' "$2"`,
  zsh: `${ENTER_DIR}exec "$3" -ic 'l="$0"; vared -p "> " l && print -s -- "$l" && eval "$l"; exec zsh -i' "$2"`,
  fish: `${ENTER_DIR}DECKLY_LINE="$2" exec "$3" -ic 'read -P "> " -c "$DECKLY_LINE" -l l; and eval $l; exec fish -i'`,
};

function shellCommand({ dir = "", command = "", run = false, shell }) {
  const kind = path.posix.basename(shell);
  const script = !command ? SCRIPTS.posix.open : run ? SCRIPTS.posix.run : SCRIPTS[kind] || SCRIPTS.posix.open;
  return ["sh", "-c", script, "deckly", dir, command, shell];
}

function pickTerminal({ env = process.env, which }) {
  const own = path.posix.basename(env.TERMINAL || "");
  const desktop = String(env.XDG_CURRENT_DESKTOP || "");
  const first = [own, /KDE/i.test(desktop) && "konsole", /XFCE/i.test(desktop) && "xfce4-terminal", /MATE/i.test(desktop) && "mate-terminal", /LXQt/i.test(desktop) && "qterminal"].filter(Boolean);
  const order = [...first, ...TERMINALS.map(([n]) => n)];
  for (const name of order) {
    const file = which(name);
    const def = TERMINALS.find(([n]) => n === name)?.[1];
    if (file && def) return { name, file, ...def };
  }
  return null;
}

function terminalCommand(term, action, shell) {
  const place = action.window === "window" ? term.window : term.tab;
  return [term.file, ...(place || []), ...term.run, ...shellCommand({ ...action, shell })];
}

module.exports = { TERMINALS, SHELLS, pickTerminal, terminalCommand, shellCommand };
