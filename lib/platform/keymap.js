"use strict";

const NAMED = {
  CTRL: ["Control_L", 29, 59],
  ALT: ["Alt_L", 56, 58],
  SHIFT: ["Shift_L", 42, 56],
  WIN: ["Super_L", 125, 55],

  ENTER: ["Return", 28, 36],
  ESC: ["Escape", 1, 53],
  TAB: ["Tab", 15, 48],
  SPACE: ["space", 57, 49],
  BACKSPACE: ["BackSpace", 14, 51],
  DELETE: ["Delete", 111, 117],
  INSERT: ["Insert", 110, 114],
  HOME: ["Home", 102, 115],
  END: ["End", 107, 119],
  PAGEUP: ["Prior", 104, 116],
  PAGEDOWN: ["Next", 109, 121],
  LEFT: ["Left", 105, 123],
  UP: ["Up", 103, 126],
  RIGHT: ["Right", 106, 124],
  DOWN: ["Down", 108, 125],
  PRINTSCREEN: ["Print", 99, null],
  PAUSE: ["Pause", 119, null],
  CAPSLOCK: ["Caps_Lock", 58, 57],
  NUMLOCK: ["Num_Lock", 69, 71],
  SCROLLLOCK: ["Scroll_Lock", 70, null],
  APPS: ["Menu", 127, 110],

  NUMMULTIPLY: ["KP_Multiply", 55, 67],
  NUMADD: ["KP_Add", 78, 69],
  NUMSUBTRACT: ["KP_Subtract", 74, 78],
  NUMDECIMAL: ["KP_Decimal", 83, 65],
  NUMDIVIDE: ["KP_Divide", 98, 75],

  SEMICOLON: ["semicolon", 39, 41],
  EQUALS: ["equal", 13, 24],
  COMMA: ["comma", 51, 43],
  MINUS: ["minus", 12, 27],
  PERIOD: ["period", 52, 47],
  SLASH: ["slash", 53, 44],
  BACKQUOTE: ["grave", 41, 50],
  BRACKETLEFT: ["bracketleft", 26, 33],
  BACKSLASH: ["backslash", 43, 42],
  BRACKETRIGHT: ["bracketright", 27, 30],
  QUOTE: ["apostrophe", 40, 39],

  VOLUMEUP: ["XF86AudioRaiseVolume", 115, null],
  VOLUMEDOWN: ["XF86AudioLowerVolume", 114, null],
  VOLUMEMUTE: ["XF86AudioMute", 113, null],
  MEDIANEXT: ["XF86AudioNext", 163, null],
  MEDIAPREV: ["XF86AudioPrev", 165, null],
  MEDIASTOP: ["XF86AudioStop", 166, null],
  MEDIAPLAY: ["XF86AudioPlay", 164, null],
  BROWSERBACK: ["XF86Back", 158, null],
  BROWSERFORWARD: ["XF86Forward", 159, null],
  BROWSERREFRESH: ["XF86Reload", 173, null],
  BROWSERHOME: ["XF86HomePage", 172, null],
};

const LETTERS_EV = { Q: 16, W: 17, E: 18, R: 19, T: 20, Y: 21, U: 22, I: 23, O: 24, P: 25, A: 30, S: 31, D: 32, F: 33, G: 34, H: 35, J: 36, K: 37, L: 38, Z: 44, X: 45, C: 46, V: 47, B: 48, N: 49, M: 50 };
const LETTERS_MAC = { A: 0, S: 1, D: 2, F: 3, H: 4, G: 5, Z: 6, X: 7, C: 8, V: 9, B: 11, Q: 12, W: 13, E: 14, R: 15, Y: 16, T: 17, O: 31, U: 32, I: 34, P: 35, L: 37, J: 38, K: 40, N: 45, M: 46 };
const DIGITS_MAC = [29, 18, 19, 20, 21, 23, 22, 26, 28, 25];
const PAD_MAC = [82, 83, 84, 85, 86, 87, 88, 89, 91, 92];
const PAD_EV = [82, 79, 80, 81, 75, 76, 77, 71, 72, 73];
const F_MAC = [122, 120, 99, 118, 96, 97, 98, 100, 101, 109, 103, 111, 105, 107, 113, 106, 64, 79, 80, 90];

const KEYS = { ...NAMED };
for (const [k, ev] of Object.entries(LETTERS_EV)) KEYS[k] = [k.toLowerCase(), ev, LETTERS_MAC[k]];
for (let i = 0; i < 10; i++) {
  KEYS[String(i)] = [String(i), i ? i + 1 : 11, DIGITS_MAC[i]];
  KEYS[`NUM${i}`] = [`KP_${i}`, PAD_EV[i], PAD_MAC[i]];
}
for (let i = 1; i <= 24; i++) KEYS[`F${i}`] = [`F${i}`, i <= 10 ? 58 + i : i <= 12 ? 76 + i : 170 + i, F_MAC[i - 1] ?? null];

const pick = (combo, at) => combo.map((k) => KEYS[k]?.[at] ?? null);
const xKeys = (combo) => pick(combo, 0);
const evKeys = (combo) => pick(combo, 1);
const macKeys = (combo) => pick(combo, 2);

module.exports = { KEYS, xKeys, evKeys, macKeys };
