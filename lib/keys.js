"use strict";

const VK = {
  CTRL: [0x11, false],
  ALT: [0x12, false],
  SHIFT: [0x10, false],
  WIN: [0x5b, true],

  ENTER: [0x0d, false],
  ESC: [0x1b, false],
  TAB: [0x09, false],
  SPACE: [0x20, false],
  BACKSPACE: [0x08, false],
  DELETE: [0x2e, true],
  INSERT: [0x2d, true],
  HOME: [0x24, true],
  END: [0x23, true],
  PAGEUP: [0x21, true],
  PAGEDOWN: [0x22, true],
  LEFT: [0x25, true],
  UP: [0x26, true],
  RIGHT: [0x27, true],
  DOWN: [0x28, true],
  PRINTSCREEN: [0x2c, true],
  PAUSE: [0x13, false],
  CAPSLOCK: [0x14, false],
  NUMLOCK: [0x90, true],
  SCROLLLOCK: [0x91, false],
  APPS: [0x5d, true],

  NUMMULTIPLY: [0x6a, false],
  NUMADD: [0x6b, false],
  NUMSUBTRACT: [0x6d, false],
  NUMDECIMAL: [0x6e, false],
  NUMDIVIDE: [0x6f, true],

  SEMICOLON: [0xba, false],
  EQUALS: [0xbb, false],
  COMMA: [0xbc, false],
  MINUS: [0xbd, false],
  PERIOD: [0xbe, false],
  SLASH: [0xbf, false],
  BACKQUOTE: [0xc0, false],
  BRACKETLEFT: [0xdb, false],
  BACKSLASH: [0xdc, false],
  BRACKETRIGHT: [0xdd, false],
  QUOTE: [0xde, false],

  VOLUMEUP: [0xaf, false],
  VOLUMEDOWN: [0xae, false],
  VOLUMEMUTE: [0xad, false],
  MEDIANEXT: [0xb0, false],
  MEDIAPREV: [0xb1, false],
  MEDIASTOP: [0xb2, false],
  MEDIAPLAY: [0xb3, false],
  BROWSERBACK: [0xa6, false],
  BROWSERFORWARD: [0xa7, false],
  BROWSERREFRESH: [0xa8, false],
  BROWSERHOME: [0xac, false],
};

for (let i = 0; i < 26; i++) VK[String.fromCharCode(65 + i)] = [0x41 + i, false];
for (let i = 0; i < 10; i++) {
  VK[String(i)] = [0x30 + i, false];
  VK[`NUM${i}`] = [0x60 + i, false];
}
for (let i = 1; i <= 24; i++) VK[`F${i}`] = [0x6f + i, false];

const MODIFIERS = ["CTRL", "ALT", "SHIFT", "WIN"];

function normalizeCombo(combo) {
  const keys = [...new Set(combo.map((k) => String(k).toUpperCase()))];
  const mods = MODIFIERS.filter((m) => keys.includes(m));
  const rest = keys.filter((k) => !MODIFIERS.includes(k));
  return [...mods, ...rest];
}

module.exports = { VK, normalizeCombo };
