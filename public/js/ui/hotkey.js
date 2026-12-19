import { h, icon, animate, EASE, haptic } from "../utils.js";
import { createSelect } from "./select.js";
import { toggleRow } from "./controls.js";
import { MODIFIERS, KEY_GROUPS, keyLabel, keyFromEvent, normalizeCombo, parseSendKeys, comboText } from "../action-types.js";
import { byOs, onWindows } from "../platform.js";
import { tr } from "../i18n.js";

const PRESETS = byOs({
  windows: [
    ["CTRL", "C"], ["CTRL", "V"], ["CTRL", "Z"], ["ALT", "TAB"], ["WIN", "D"], ["WIN", "E"],
    ["SHIFT", "WIN", "S"], ["CTRL", "SHIFT", "ESC"], ["ALT", "F4"], ["WIN", "L"], ["CTRL", "ALT", "DELETE"], ["WIN", "TAB"],
  ],
  macos: [
    ["WIN", "C"], ["WIN", "V"], ["WIN", "Z"], ["WIN", "TAB"], ["WIN", "SPACE"], ["CTRL", "UP"],
    ["SHIFT", "WIN", "4"], ["SHIFT", "WIN", "5"], ["WIN", "W"], ["WIN", "Q"], ["WIN", "H"], ["CTRL", "WIN", "F"],
  ],
  other: [["CTRL", "C"], ["CTRL", "V"], ["CTRL", "Z"], ["ALT", "TAB"], ["WIN"], ["ALT", "F4"], ["PRINTSCREEN"], ["CTRL", "ALT", "T"], ["F11"]],
});
const ALONE = byOs({ windows: tr("Np. sam Win otwiera menu Start"), linux: tr("Np. sam Super otwiera przegląd okien"), other: "" });

export function keycaps(combo, { large = false } = {}) {
  const row = h("span", { class: `kc-row${large ? " lg" : ""}` });
  normalizeCombo(combo).forEach((k, i) => {
    if (i) row.append(h("span", { class: "kc-plus", "aria-hidden": "true" }, "+"));
    row.append(h("kbd", { class: "kc", text: keyLabel(k) }));
  });
  return row;
}

export function createHotkeyEditor({ action, onChange }) {
  let combo = Array.isArray(action.combo) ? normalizeCombo(action.combo) : parseSendKeys(action.keys);
  let advanced = onWindows && !combo && Boolean(action.keys);
  let keys = action.keys || "";
  if (!combo) combo = [];

  const mods = () => combo.filter((k) => MODIFIERS.includes(k));
  const mainKey = () => combo.find((k) => !MODIFIERS.includes(k)) || "";

  const preview = h("div", { class: "hk-preview", "aria-live": "polite" });
  const modChips = h("div", { class: "chips hk-mods", role: "group", "aria-label": tr("Modyfikatory") });
  const recordBtn = h("button", { class: "btn btn-soft hk-record", type: "button", onClick: () => (recording ? stopRecording() : startRecording()) }, icon("circle-dot"), h("span", { text: tr("Nagraj z klawiatury") }));

  const keySelect = createSelect({
    label: tr("Klawisz główny"),
    placeholder: tr("Wybierz klawisz"),
    searchable: true,
    showLead: false,
    value: mainKey(),
    options: [
      { value: "", label: tr("Brak (sam modyfikator)"), desc: ALONE, group: tr("Specjalne") },
      ...KEY_GROUPS.flatMap((g) => g.keys.map((k) => ({ value: k, label: keyLabel(k), desc: keyLabel(k) !== k ? k : "", group: g.name, keywords: k }))),
    ],
    onChange: (v) => {
      combo = normalizeCombo([...mods(), ...(v ? [v] : [])]);
      paint(true);
      emit();
    },
  });

  const presets = h(
    "div",
    { class: "hk-presets" },
    PRESETS.map((p) =>
      h(
        "button",
        {
          class: "chip hk-preset",
          type: "button",
          onClick: () => {
            combo = normalizeCombo(p);
            keySelect.set(mainKey());
            paint(true);
            emit();
          },
        },
        comboText(p)
      )
    )
  );

  const keysInput = h("textarea", { class: "textarea input-mono", rows: "2", maxlength: "200", spellcheck: "false", autocomplete: "off", placeholder: tr("Np. ^c  %{F4}  ^+{ESC}  {ENTER}") });
  keysInput.value = keys;
  keysInput.addEventListener("input", () => {
    keys = keysInput.value;
    emit();
  });

  const simple = h(
    "div",
    { class: "hk-simple" },
    h("div", { class: "field" }, h("span", { class: "field-label", text: tr("Modyfikatory") }), modChips),
    h("div", { class: "field" }, h("span", { class: "field-label", text: tr("Klawisz") }), keySelect.el),
    h("div", { class: "field" }, h("span", { class: "field-label", text: tr("Popularne skróty") }), presets)
  );
  const adv = h(
    "div",
    { class: "field hk-adv" },
    h("label", { class: "field-label", text: tr("Sekwencja SendKeys") }),
    keysInput,
    h("p", { class: "field-hint" }, tr("^ = Ctrl, % = Alt, + = Shift, klawisze specjalne w nawiasach: {ENTER}, {TAB}, {F5}. Klawisza Win tu nie ma, użyj trybu prostego."))
  );

  const advToggle = toggleRow({
    title: tr("Tryb zaawansowany"),
    desc: tr("Sekwencja SendKeys, np. kilka klawiszy po kolei"),
    iconName: "code",
    checked: advanced,
    onChange: (v) => {
      advanced = v;
      if (v && !keys && combo.length) keys = comboToSendKeys(combo) || "";
      keysInput.value = keys;
      layout();
      emit();
    },
  });

  function paintMods() {
    modChips.replaceChildren(
      ...MODIFIERS.map((m) =>
        h(
          "button",
          {
            class: "chip",
            type: "button",
            "aria-pressed": String(combo.includes(m)),
            onClick: () => {
              combo = combo.includes(m) ? combo.filter((k) => k !== m) : normalizeCombo([...combo, m]);
              haptic(6);
              paint(true);
              emit();
            },
          },
          keyLabel(m)
        )
      )
    );
  }

  let lastShown = "";
  function paint(animated = false) {
    paintMods();
    const sig = combo.join("+");
    preview.replaceChildren();
    if (advanced) {
      preview.append(h("span", { class: "hk-adv-preview", text: keys || tr("Wpisz sekwencję poniżej") }));
    } else if (!combo.length) {
      preview.append(h("span", { class: "hk-empty", text: recording ? tr("Naciśnij skrót na klawiaturze…") : tr("Wybierz klawisze poniżej") }));
    } else {
      const row = keycaps(combo, { large: true });
      preview.append(row);
      if (animated && sig !== lastShown) {
        const prev = new Set(lastShown.split("+"));
        [...row.querySelectorAll(".kc")].forEach((kc, i) => {
          if (!prev.has(combo[i])) animate(kc, [{ transform: "translateY(6px) scale(0.9)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 260, easing: EASE.spring });
        });
      }
    }
    lastShown = sig;
  }

  function layout() {
    simple.hidden = advanced;
    adv.hidden = !advanced;
    recordBtn.hidden = advanced;
    paint();
  }

  function emit() {
    if (advanced) onChange?.({ type: "hotkey", keys });
    else onChange?.({ type: "hotkey", combo: [...combo] });
  }

  let recording = false;
  function onKey(e) {
    if (!recording) return;
    if (!el.isConnected) return stopRecording();
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) return stopRecording();
    const k = keyFromEvent(e);
    const set = [];
    if (e.ctrlKey) set.push("CTRL");
    if (e.altKey) set.push("ALT");
    if (e.shiftKey) set.push("SHIFT");
    if (e.metaKey) set.push("WIN");
    if (k) set.push(k);
    combo = normalizeCombo(set).slice(0, 5);
    keySelect.set(mainKey());
    paint(true);
    if (k && !MODIFIERS.includes(k)) {
      emit();
      stopRecording(true);
    }
  }
  function startRecording() {
    recording = true;
    combo = [];
    recordBtn.classList.add("is-rec");
    recordBtn.lastElementChild.textContent = tr("Nagrywam… (Esc przerywa)");
    paint();
    window.addEventListener("keydown", onKey, true);
  }
  function stopRecording(ok = false) {
    recording = false;
    recordBtn.classList.remove("is-rec");
    recordBtn.lastElementChild.textContent = tr("Nagraj z klawiatury");
    window.removeEventListener("keydown", onKey, true);
    if (ok) haptic(10);
    paint();
  }

  const el = h(
    "div",
    { class: "hk" },
    h("div", { class: "hk-stage" }, preview, recordBtn),
    simple,
    adv,
    onWindows ? advToggle.el : null
  );
  layout();
  if (!Array.isArray(action.combo) && !advanced && combo.length) emit();
  return { el };
}

function comboToSendKeys(combo) {
  if (combo.includes("WIN")) return "";
  const pre = combo.map((k) => (k === "CTRL" ? "^" : k === "ALT" ? "%" : k === "SHIFT" ? "+" : "")).join("");
  const main = combo.find((k) => !MODIFIERS.includes(k));
  if (!main) return "";
  const special = { ENTER: "{ENTER}", ESC: "{ESC}", TAB: "{TAB}", SPACE: " ", BACKSPACE: "{BACKSPACE}", DELETE: "{DELETE}", INSERT: "{INSERT}", HOME: "{HOME}", END: "{END}", PAGEUP: "{PGUP}", PAGEDOWN: "{PGDN}", LEFT: "{LEFT}", UP: "{UP}", RIGHT: "{RIGHT}", DOWN: "{DOWN}" };
  if (/^F\d+$/.test(main)) return `${pre}{${main}}`;
  if (/^[A-Z0-9]$/.test(main)) return `${pre}${main.toLowerCase()}`;
  return special[main] ? `${pre}${special[main]}` : "";
}
