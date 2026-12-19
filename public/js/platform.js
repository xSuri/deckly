const given = globalThis.DECKLY_PLATFORM || {};
const flags = given.can || {};

export const OS = given.id || "windows";
export const onWindows = OS === "windows";
export const onMac = OS === "macos";

const ADDABLE = {
  linux: ["windows", "focus", "media", "mixer", "outputs", "mic", "keys", "mouse", "clipboard", "terminal"],
  macos: ["outputs"],
};

export const can = (what) => flags[what] !== false || Boolean(ADDABLE[OS]?.includes(what));
export const offers = (what, value) => !Array.isArray(flags[what]) || flags[what].includes(value);
export const byOs = (map) => map[OS] ?? map.other;
