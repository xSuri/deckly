import { h, icon, animate, EASE, haptic, uid, reduceMotion, plural } from "./utils.js";
import { createSelect } from "./ui/select.js";
import { numberStepper } from "./ui/stepper.js";
import { createSlider, createSegmented, createSwatches, toggleRow } from "./ui/controls.js";
import { createHotkeyEditor } from "./ui/hotkey.js";
import { ACTION_TYPES, MEDIA_KEYS, VOLUME_KEYS, SYSTEM_KEYS, FAN_PROFILES, WIDGETS, MACRO_STEP_TYPES, LIMITS, SMART_OPS, SMART_GROUPS, SMART_COLORS, SMART_COLOR_NAMES, SMART_MOODS, SMART_CYCLE, AUDIO_OPS, MUTE_MODES, TIMER_THEN, SERVICES, SERVICE_OPS, TOOLS, TERM_SHELLS, TERM_WINDOWS, folderName, minutesText, smartDeviceIcon, smartOpSupported, defaultAction, describeAction, actionIcon, accentVar, targetName } from "./action-types.js";
import { openAppPicker, appTarget } from "./apps.js";
import { appIconEl, appIdFromTarget } from "./app-icons.js";
import { loadSmartDevices, openSmartSettings } from "./smarthome.js";
import { loadAudio, appName } from "./audio.js";
import { on, allButtons } from "./state.js";
import { buttonIconName, pageIconName } from "./glyphs.js";

export function radioCards({ options, value, onChange, compact = false, label = "" }) {
  const el = h("div", { class: `tcards${compact ? " compact" : ""}`, role: "radiogroup", "aria-label": label || null });
  const cards = options.map((o) =>
    h(
      "button",
      {
        class: "tcard",
        type: "button",
        role: "radio",
        "aria-checked": String(o.value === value),
        style: { "--accent": accentVar(o.color || "cyan") },
        onClick: () => {
          value = o.value;
          cards.forEach((c, i) => c.setAttribute("aria-checked", String(options[i].value === value)));
          haptic(6);
          onChange?.(value);
        },
      },
      o.art
        ? h("span", { class: "tcard-icon tcard-art", "aria-hidden": "true" }, h("img", { src: o.art, alt: "", loading: "lazy", decoding: "async", draggable: "false" }))
        : h("span", { class: "tcard-icon", "aria-hidden": "true" }, icon(o.icon || "circle-dot")),
      h("span", { class: "tcard-title", text: o.label }),
      !compact && o.desc ? h("span", { class: "tcard-desc", text: o.desc }) : null,
      o.danger ? h("span", { class: "tag err tcard-tag", text: "Uwaga" }) : o.admin ? h("span", { class: "tag tcard-tag", text: "Administrator" }) : null,
      h("span", { class: "tcard-check", "aria-hidden": "true" }, icon("check"))
    )
  );
  el.append(...cards);
  el.addEventListener("keydown", (e) => {
    const i = cards.indexOf(document.activeElement);
    if (i < 0) return;
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (d) {
      e.preventDefault();
      cards[(i + d + cards.length) % cards.length].focus();
    }
  });
  return el;
}

function field(label, control, hint, { id } = {}) {
  return h(
    "div",
    { class: "field" },
    label ? h("label", { class: "field-label", for: id || null, text: label }) : null,
    control,
    hint ? h("p", { class: "field-hint", text: hint }) : null
  );
}

const OPEN_SUGGESTIONS = [
  ["spotify:", "Spotify"],
  ["https://", "Strona WWW"],
  ["explorer.exe", "Eksplorator"],
  ["shell:Downloads", "Pobrane"],
  ["ms-settings:", "Ustawienia"],
  ["notepad.exe", "Notatnik"],
  ["calc.exe", "Kalkulator"],
];

function openForm(a, emit) {
  const id = uid("f");
  const target = h("input", { class: "input input-mono", id, type: "text", maxlength: "1024", autocomplete: "off", spellcheck: "false", autocapitalize: "none", placeholder: "Np. C:\\Program Files\\App\\app.exe, https://…, spotify:", value: a.target || "" });
  const chosen = h("div", { class: "app-chosen" });
  const paintChosen = () => {
    const appId = appIdFromTarget(a.target);
    chosen.hidden = !appId;
    if (appId) chosen.replaceChildren(appIconEl({ app: appId }, { size: 64, className: "app-chosen-ico" }), h("div", { class: "app-chosen-text" }, h("b", { text: targetName(a.target) }), h("small", { text: "Aplikacja z komputera" })));
  };
  target.addEventListener("input", () => {
    a.target = target.value;
    paintChosen();
    emit();
  });
  const pickBtn = h("button", { class: "btn btn-soft app-pick-btn", type: "button", onClick: () =>
    openAppPicker({
      mode: "single",
      onPick: (app) => {
        a.target = appTarget(app.id);
        target.value = a.target;
        paintChosen();
        emit({ app });
      },
    }) }, icon("app-window"), "Wybierz z aplikacji na komputerze");
  paintChosen();
  const sug = h(
    "div",
    { class: "chips sm" },
    OPEN_SUGGESTIONS.map(([v, l]) =>
      h("button", { class: "chip", type: "button", onClick: () => {
        target.value = v;
        a.target = v;
        paintChosen();
        emit();
        target.focus();
        if (v.endsWith("//")) target.setSelectionRange(v.length, v.length);
      } }, l)
    )
  );
  const argsId = uid("f");
  const args = h("input", { class: "input input-mono", id: argsId, type: "text", maxlength: "1024", autocomplete: "off", spellcheck: "false", autocapitalize: "none", placeholder: "Np. --profile-directory=Default", value: a.args || "" });
  args.addEventListener("input", () => {
    a.args = args.value;
    if (!a.args) delete a.args;
    emit();
  });
  const argsField = field("Argumenty (opcjonalnie)", args, "Przekazywane do programu przy uruchomieniu.", { id: argsId });
  argsField.hidden = !a.args;
  const focusRow = toggleRow({
    title: "Przełącz na okno, jeśli już działa",
    desc: "Zamiast otwierać program drugi raz. Kafelek pokazuje kropkę, gdy program jest otwarty.",
    iconName: "app-window",
    checked: a.focus !== false,
    onChange: (v) => {
      if (v) delete a.focus;
      else a.focus = false;
      emit();
    },
  });
  const more = h("button", { class: "btn btn-ghost btn-sm", type: "button", hidden: Boolean(a.args), onClick: () => {
    argsField.hidden = false;
    more.hidden = true;
    animate(argsField, [{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { duration: 200 });
    args.focus();
  } }, icon("plus"), "Dodaj argumenty");

  const forceRow = toggleRow({
    title: "Wymuś zamknięcie",
    desc: "Kończy też programy działające w zasobniku (Discord, Spotify, Steam). Niezapisane zmiany przepadną.",
    iconName: "triangle-alert",
    checked: a.force === true,
    onChange: (v) => {
      if (v) a.force = true;
      else delete a.force;
      emit();
    },
  });
  const targetField = field("Co uruchomić", target, "Ścieżka do programu lub pliku, folder, adres strony albo link aplikacji (np. spotify:).", { id });
  const paintMode = () => {
    const close = a.close === true;
    targetField.querySelector(".field-label").textContent = close ? "Który program zamknąć" : "Co uruchomić";
    const hint = targetField.querySelector(".field-hint");
    if (hint) hint.textContent = close ? "Wybierz aplikację z listy albo wpisz plik .exe lub link aplikacji (np. discord:). Zamyka się jak po kliknięciu X." : "Ścieżka do programu lub pliku, folder, adres strony albo link aplikacji (np. spotify:).";
    focusRow.el.hidden = close;
    more.hidden = close || !argsField.hidden;
    argsField.hidden = close || !a.args;
    forceRow.el.hidden = !close;
  };
  const mode = createSegmented({
    full: true,
    label: "Co zrobić z programem",
    value: a.close ? "close" : "open",
    options: [
      { value: "open", label: "Otwórz", icon: "rocket" },
      { value: "close", label: "Zamknij", icon: "circle-x" },
    ],
    onChange: (v) => {
      if (v === "close") {
        a.close = true;
        delete a.args;
        delete a.focus;
        args.value = "";
      } else {
        delete a.close;
        delete a.force;
        forceRow.set(false, false);
      }
      paintMode();
      emit();
    },
  });
  paintMode();
  return h(
    "div",
    { class: "form-stack" },
    mode.el,
    pickBtn,
    chosen,
    h("div", { class: "divider-text" }, h("span", { text: "albo wpisz sam" })),
    targetField,
    sug,
    focusRow.el,
    forceRow.el,
    more,
    argsField
  );
}

function mediaForm(a, emit) {
  return field("Klawisz multimedialny", radioCards({ options: MEDIA_KEYS.map((m) => ({ ...m, color: "violet" })), value: a.key, compact: true, label: "Klawisz", onChange: (v) => { a.key = v; emit(); } }));
}

function volumeForm(a, emit) {
  const extra = h("div", { class: "form-stack" });
  function paintExtra(animated) {
    extra.replaceChildren();
    if (a.key === "set") {
      a.level = a.level ?? 50;
      delete a.steps;
      const val = h("span", { class: "slider-val", text: `${a.level}%` });
      const s = createSlider({ min: 0, max: 100, step: 5, value: a.level, label: "Poziom głośności", format: (v) => `${v}%`, onInput: (v) => { a.level = v; val.textContent = `${v}%`; emit(); } });
      extra.append(field("Poziom głośności", h("div", { class: "slider-row" }, icon("volume-1"), s.el, val)));
    } else if (a.key === "up" || a.key === "down") {
      a.steps = a.steps || 3;
      delete a.level;
      const seg = createSegmented({
        label: "Krok",
        value: [1, 3, 5, 10].includes(a.steps) ? a.steps : 3,
        options: [1, 3, 5, 10].map((n) => ({ value: n, label: `${n * 2}%` })),
        onChange: (v) => { a.steps = v; emit(); },
      });
      extra.append(field("O ile zmienić", seg.el, "Jeden krok Windows to 2% głośności."));
    } else {
      delete a.steps;
      delete a.level;
    }
    if (animated && extra.firstChild) animate(extra, [{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { duration: 200 });
  }
  paintExtra(false);
  return h(
    "div",
    { class: "form-stack" },
    field("Działanie", radioCards({ options: VOLUME_KEYS.map((m) => ({ ...m, color: "blue" })), value: a.key, compact: true, label: "Działanie", onChange: (v) => { a.key = v; paintExtra(true); emit(); } })),
    extra
  );
}

function textForm(a, emit) {
  const id = uid("f");
  const ta = h("textarea", { class: "textarea", id, rows: "4", maxlength: "4000", placeholder: "Tekst do wpisania. Polskie znaki działają.", spellcheck: "true" });
  ta.value = a.text || "";
  const count = h("span", { class: "field-count" });
  const paintCount = () => (count.textContent = `${ta.value.length} / 4000`);
  ta.addEventListener("input", () => {
    a.text = ta.value;
    paintCount();
    emit();
  });
  paintCount();
  const enter = toggleRow({ title: "Naciśnij Enter na końcu", desc: "Np. wysyła wiadomość na czacie", iconName: "corner-down-left", checked: Boolean(a.enter), onChange: (v) => { if (v) a.enter = true; else delete a.enter; emit(); } });
  return h("div", { class: "form-stack" }, h("div", { class: "field" }, h("label", { class: "field-label", for: id }, "Tekst", count), ta, h("p", { class: "field-hint", text: "Wpisywany w aktywnym oknie na komputerze, tak jakbyś pisał z klawiatury." })), enter.el);
}

function systemForm(a, emit) {
  const groups = [
    ["Komputer", SYSTEM_KEYS.filter((s) => !s.group && !s.admin), null],
    ["Dla programisty", SYSTEM_KEYS.filter((s) => s.group === "dev"), null],
    ["W trybie administratora", SYSTEM_KEYS.filter((s) => s.admin), "Działa, gdy na komputerze jest włączony tryb administratora (menu ikony Deckly albo Ustawienia)."],
  ];
  const lists = [];
  const sync = () => lists.forEach(({ el, opts }) => el.querySelectorAll(".tcard").forEach((c, i) => c.setAttribute("aria-checked", String(opts[i].value === a.key))));
  const wrap = h("div", { class: "form-stack" });
  for (const [label, opts, hint] of groups) {
    const el = radioCards({
      options: opts.map((s) => ({ ...s, color: s.danger ? "rose" : s.admin ? "violet" : s.group ? "cyan" : "slate" })),
      value: a.key,
      label,
      onChange: (v) => {
        a.key = v;
        sync();
        emit();
      },
    });
    lists.push({ el, opts });
    wrap.append(field(label, el, hint));
  }
  return wrap;
}

function fansForm(a, emit) {
  const options = FAN_PROFILES.map((p) => ({ ...p, color: p.value === "full" ? "rose" : p.value === "auto" ? "slate" : p.value === "custom" ? "violet" : "cyan" }));
  return field(
    "Profil wentylatorów",
    radioCards({ options, value: a.profile, label: "Profil", onChange: (v) => { a.profile = v; emit(); } }),
    "Działa w trybie administratora. Gdy jest włączony na stałe, wraca sam po restarcie, bez pytania. Bezpiecznik temperatury działa zawsze."
  );
}

function serviceForm(a, emit) {
  a.name = a.name || "postgres";
  a.op = a.op || "toggle";
  return h(
    "div",
    { class: "form-stack" },
    field("Usługa", radioCards({ options: SERVICES.map((x) => ({ ...x, color: "blue" })), value: a.name, compact: true, label: "Usługa", onChange: (v) => { a.name = v; emit(); } })),
    field(
      "Co zrobić",
      radioCards({ options: SERVICE_OPS.map((o) => ({ ...o, color: o.value === "stop" ? "rose" : o.value === "toggle" ? "green" : "blue" })), value: a.op, label: "Działanie", onChange: (v) => { a.op = v; emit(); } }),
      "Włączanie i wyłączanie usług Windows wymaga trybu administratora (menu ikony na komputerze). Kafelek pokazuje na żywo, czy usługa działa."
    )
  );
}

const LAMP_WHITE = "#ffd9a8";
const hexHsv = (hex) => {
  const n = parseInt(String(hex || "").replace("#", ""), 16) || 0;
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => x / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let hh = 0;
  if (d) hh = max === r ? 60 * (((g - b) / d) % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
  return { h: (hh + 360) % 360, s: max ? d / max : 0, v: max };
};
const hueHex = (hue) => {
  const f = (n) => {
    const k = (n + hue / 60) % 6;
    return 1 - Math.max(0, Math.min(k, 4 - k, 1));
  };
  return "#" + [f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join("");
};
const hueDist = (x, hue) => Math.min(Math.abs(x - hue), 360 - Math.abs(x - hue));
const nearestCycle = (hue) => SMART_CYCLE.reduce((best, c, i) => (hueDist(c.h, hue) < hueDist(SMART_CYCLE[best].h, hue) ? i : best), 0);
const lampColorName = (hex) => {
  const c = hexHsv(hex);
  return c.s < 0.18 ? "białe światło" : `kolor ${SMART_CYCLE[nearestCycle(c.h)].name}`;
};

function lampTarget(a, st) {
  const cur = { on: st?.on ?? null, color: st?.color || (st?.mode === "white" ? LAMP_WHITE : null), level: st?.level ?? null };
  const lvl = cur.level ?? 100;
  const color = cur.color || LAMP_WHITE;
  const lit = (extra, text) => ({ on: true, color, level: lvl, ...extra, text });
  switch (a.op) {
    case "toggle":
      if (cur.on === null) return lit({}, "Włączy albo wyłączy");
      return cur.on ? { on: false, text: "Wyłączy się" } : lit({}, "Włączy się");
    case "on":
      return lit({}, cur.on ? "Zostanie włączona" : "Włączy się");
    case "off":
      return { on: false, text: cur.on === false ? "Zostanie wyłączona" : "Wyłączy się" };
    case "sleep":
      if (cur.on === false) return { on: false, text: "Jest wyłączona, nic się nie stanie" };
      return lit({}, `Wyłączy się za ${minutesText(a.minutes ?? 30)}`);
    case "brightness":
      return lit({ level: a.level ?? 60 }, `Jasność ${a.level ?? 60}%`);
    case "brighter": {
      const next = cur.on === false ? lvl : Math.min(100, lvl + (a.step ?? 20));
      return lit({ level: next }, cur.on === false ? `Włączy się, jasność ${next}%` : `Jaśniej, do ${next}%`);
    }
    case "dimmer":
      if (cur.on === false) return { on: false, text: "Jest wyłączona, nic się nie stanie" };
      return lit({ level: Math.max(1, lvl - (a.step ?? 20)) }, `Ciemniej, do ${Math.max(1, lvl - (a.step ?? 20))}%`);
    case "color": {
      const mood = SMART_MOODS.find((m) => m.color === a.color && m.level === a.level);
      const lv = a.level ?? 100;
      return { on: true, color: a.color || LAMP_WHITE, level: lv, text: `${mood ? `${mood.label}: ` : ""}${lampColorName(a.color)}, ${lv}%` };
    }
    case "cycle": {
      const hsv = cur.color && cur.on !== false && st?.mode === "colour" ? hexHsv(cur.color) : null;
      const i = hsv ? (nearestCycle(hsv.h) + 1) % SMART_CYCLE.length : 0;
      return { on: true, color: hueHex(SMART_CYCLE[i].h), level: hsv ? lvl : 100, text: `Kolor ${SMART_CYCLE[i].name}` };
    }
    case "white":
      return lit({ color: LAMP_WHITE }, "Białe światło");
    case "scene":
      return { on: true, scene: true, level: 100, text: "Scena z aplikacji Smart Life" };
    default:
      return { on: cur.on, color, level: lvl, text: "" };
  }
}

function lampStage() {
  const layers = [h("i", { class: "sh-orb-l" }), h("i", { class: "sh-orb-l" })];
  const orb = h("span", { class: "sh-orb", "aria-hidden": "true" }, ...layers);
  const next = h("b", { class: "sh-next" });
  const now = h("span", { class: "sh-now" });
  const el = h("div", { class: "sh-stage" }, orb, h("div", { class: "sh-stage-text" }, h("span", { class: "sh-cap", text: "Po dotknięciu" }), next, now));
  let front = 0;
  let sig = "";
  const paint = (layer, t) => {
    layer.classList.toggle("is-off", !t.on);
    layer.classList.toggle("is-scene", Boolean(t.scene));
    layer.style.setProperty("--lc", t.color || LAMP_WHITE);
    return t.on ? 0.42 + 0.58 * Math.min(1, Math.max(0.01, (t.level ?? 100) / 100)) : 1;
  };
  return {
    el,
    set(t, nowText) {
      if (next.textContent !== t.text) next.textContent = t.text;
      if (now.textContent !== nowText) now.textContent = nowText;
      const key = `${t.on}|${t.scene}|${t.color}|${t.level}`;
      if (key === sig) return;
      const first = !sig;
      sig = key;
      const old = layers[front];
      front = 1 - front;
      const cur = layers[front];
      const op = paint(cur, t);
      cur.getAnimations().forEach((x) => x.cancel());
      old.getAnimations().forEach((x) => x.cancel());
      cur.style.opacity = String(op);
      if (first || reduceMotion()) {
        old.style.opacity = "0";
        return;
      }
      const from = Number(old.style.opacity) || 0;
      old.style.opacity = "0";
      animate(cur, [{ opacity: 0, transform: "scale(0.9)" }, { opacity: op, transform: "none" }], { duration: 380, easing: EASE.out });
      animate(old, [{ opacity: from }, { opacity: 0 }], { duration: 320, easing: "ease-out" });
    },
  };
}

function smartOps(caps, value, onChange) {
  const btns = [];
  const desc = h("p", { class: "field-hint sh-op-desc" });
  const groups = SMART_GROUPS.map((g) => {
    const ops = SMART_OPS.filter((o) => o.group === g.id && smartOpSupported(o.value, caps));
    if (!ops.length) return null;
    const row = h(
      "div",
      { class: "sh-op-row" },
      ...ops.map((o) => {
        const b = h(
          "button",
          { class: "sh-op fx", type: "button", role: "radio", "aria-checked": String(o.value === value), "aria-label": `${o.label}. ${o.desc}`, dataset: { op: o.value } },
          h("span", { class: "sh-op-ico", "aria-hidden": "true" }, icon(o.icon)),
          h("span", { class: "sh-op-label", text: o.short })
        );
        b.addEventListener("click", () => {
          if (value === o.value) return;
          value = o.value;
          mark(true);
          haptic(6);
          onChange(value);
        });
        btns.push(b);
        return b;
      })
    );
    return h("div", { class: "sh-op-group" }, h("span", { class: "sh-op-head", text: g.label }), row);
  }).filter(Boolean);
  function mark(animated = false) {
    btns.forEach((b) => b.setAttribute("aria-checked", String(b.dataset.op === value)));
    const text = SMART_OPS.find((o) => o.value === value)?.desc || "";
    if (desc.textContent === text) return;
    desc.textContent = text;
    if (animated) animate(desc, [{ opacity: 0, transform: "translateY(-3px)" }, { opacity: 1, transform: "none" }], { duration: 200 });
  }
  const el = h("div", { class: "sh-ops", role: "radiogroup", "aria-label": "Co zrobić" }, ...groups, desc);
  el.addEventListener("keydown", (e) => {
    const i = btns.indexOf(document.activeElement);
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (i < 0 || !d) return;
    e.preventDefault();
    btns[(i + d + btns.length) % btns.length].focus();
  });
  mark();
  return el;
}

function quickRow(items, current, onPick, label) {
  const btns = items.map((it) =>
    h("button", { class: "chip sh-quick", type: "button", "aria-pressed": String(it.value === current), onClick: () => { onPick(it.value); haptic(5); } }, it.label)
  );
  return {
    el: h("div", { class: "sh-quick-row", role: "group", "aria-label": label }, ...btns),
    mark: (v) => btns.forEach((b, i) => b.setAttribute("aria-pressed", String(items[i].value === v))),
  };
}

function smartForm(a, emit) {
  const host = h("div", { class: "form-stack" }, h("p", { class: "field-hint", text: "Wczytuję urządzenia ze Smart Life…" }));
  const stage = lampStage();
  const opHost = h("div");
  const extra = h("div", { class: "form-stack sh-extra" });
  let devices = [];
  const device = () => devices.find((d) => d.id === a.device);

  const settingsBtn = (text) => h("button", { class: "btn btn-soft", type: "button", onClick: openSmartSettings }, icon("settings"), text);
  const nowText = (d) => {
    if (!d) return "";
    if (!d.online) return "Teraz: lampa jest offline";
    const st = d.state || {};
    if (st.on === false) return "Teraz: wyłączona";
    if (st.on == null) return "";
    const what = st.mode === "colour" && st.color ? lampColorName(st.color) : st.mode === "white" ? "białe światło" : st.mode === "scene" ? "scena" : st.mode === "music" ? "tryb muzyki" : "";
    return `Teraz: włączona${what ? `, ${what}` : ""}${st.level && st.mode !== "white" ? `, ${st.level}%` : ""}`;
  };
  const refreshStage = () => {
    const d = device();
    stage.el.hidden = !d;
    if (d) stage.set(lampTarget(a, d.state), nowText(d));
  };
  const change = () => {
    refreshStage();
    emit();
  };

  function levelSlider(get, set, label = "Jasność") {
    const val = h("span", { class: "slider-val", text: `${get()}%` });
    const s = createSlider({ min: 1, max: 100, step: 1, value: get(), label, format: (v) => `${v}%`, onInput: (v) => { set(v); val.textContent = `${v}%`; quick.mark(v); change(); } });
    const quick = quickRow([5, 25, 50, 75, 100].map((v) => ({ value: v, label: `${v}%` })), get(), (v) => { set(v); s.set(v); val.textContent = `${v}%`; quick.mark(v); change(); }, `${label}: szybki wybór`);
    return { el: h("div", { class: "form-stack sh-level" }, h("div", { class: "slider-row" }, icon("sun"), s.el, val), quick.el), sync: (v) => { s.set(v); val.textContent = `${v}%`; quick.mark(v); } };
  }

  function paintExtra(animated) {
    extra.replaceChildren();
    const keep = { color: ["color", "level"], brightness: ["level"], sleep: ["minutes"], brighter: ["step"], dimmer: ["step"] }[a.op] || [];
    for (const k of ["level", "color", "step", "minutes"]) if (!keep.includes(k)) delete a[k];
    if (a.op === "brightness") {
      a.level = a.level ?? 60;
      extra.append(field("Jasność", levelSlider(() => a.level, (v) => (a.level = v)).el, "Lampka przy okazji się włączy."));
    } else if (a.op === "brighter" || a.op === "dimmer") {
      a.step = a.step ?? 20;
      const seg = createSegmented({ options: [10, 20, 30, 50].map((v) => ({ value: v, label: `${v}%` })), value: a.step, label: "Krok", onChange: (v) => { a.step = v; change(); } });
      extra.append(field(a.op === "brighter" ? "O ile jaśniej" : "O ile ciemniej", seg.el, a.op === "brighter" ? "Wyłączona lampa po dotknięciu tylko się włączy." : "Dwa takie przyciski obok siebie działają jak ściemniacz."));
    } else if (a.op === "sleep") {
      a.minutes = a.minutes ?? 30;
      const step = numberStepper({ value: a.minutes, min: 1, max: 1440, unit: "min", label: "Minuty", onChange: (v) => { a.minutes = v; quick.mark(v); change(); } });
      const quick = quickRow([5, 15, 30, 60, 120].map((v) => ({ value: v, label: minutesText(v) })), a.minutes, (v) => { a.minutes = v; step.set(v); quick.mark(v); change(); }, "Czas: szybki wybór");
      extra.append(field("Po jakim czasie", h("div", { class: "form-stack sh-level" }, step.el, quick.el), "Odlicza sama lampa, więc wyłączy się nawet przy wyłączonym komputerze. Wyłączona lampa zostaje wyłączona."));
    } else if (a.op === "color") {
      a.color = a.color || SMART_MOODS[0].color;
      a.level = a.level ?? (SMART_MOODS.find((m) => m.color === a.color)?.level || 100);
      let sw;
      let lv;
      const moods = h(
        "div",
        { class: "sh-moods", role: "radiogroup", "aria-label": "Gotowe nastroje" },
        ...SMART_MOODS.map((m) =>
          h(
            "button",
            { class: "sh-mood fx", type: "button", role: "radio", "aria-checked": "false", dataset: { mood: m.id }, style: { "--mc": m.color }, onClick: () => { a.color = m.color; a.level = m.level; sw.set(m.color); lv.sync(m.level); markMoods(); haptic(6); change(); } },
            h("span", { class: "sh-mood-dot", "aria-hidden": "true" }, icon(m.icon)),
            h("span", { class: "sh-mood-text" }, h("b", { text: m.label }), h("small", { text: `${m.level}%` }))
          )
        )
      );
      const markMoods = () => moods.querySelectorAll(".sh-mood").forEach((b) => {
        const m = SMART_MOODS.find((x) => x.id === b.dataset.mood);
        b.setAttribute("aria-checked", String(m.color === a.color && m.level === a.level));
      });
      sw = createSwatches({
        colors: SMART_COLORS.map((c, i) => ({ value: c, hex: c, label: SMART_COLOR_NAMES[i] })),
        value: a.color,
        label: "Kolor światła",
        custom: { label: "Własny kolor", title: "Kolor lampki" },
        onChange: (c) => { a.color = String(c).toLowerCase(); markMoods(); change(); },
      });
      lv = levelSlider(() => a.level, (v) => { a.level = v; markMoods(); });
      markMoods();
      extra.append(
        field("Gotowe nastroje", moods),
        field("Albo własny kolor", sw.el),
        field("Jasność", lv.el, "Lampka przełączy się w tryb koloru i przy okazji włączy.")
      );
    } else if (a.op === "cycle") {
      const dots = h("div", { class: "sh-cycle", "aria-hidden": "true" }, ...SMART_CYCLE.map((c) => h("i", { style: { "--mc": hueHex(c.h) } })));
      extra.append(field("Kolejność kolorów", dots, `Każde dotknięcie: ${SMART_CYCLE.map((c) => c.name).join(", ")} i od nowa. Jasność zostaje taka, jaka była.`));
    } else if (a.op === "scene") {
      extra.append(h("div", { class: "note" }, icon("info"), h("span", { text: "Lampka włączy scenę ostatnio wybraną w aplikacji Smart Life. Inną scenę zmienisz w aplikacji, przycisk zostaje ten sam." })));
    }
    if (animated && extra.firstChild) animate(extra, [{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { duration: 200 });
  }

  function paintOps() {
    const caps = device()?.caps;
    const ok = SMART_OPS.filter((o) => smartOpSupported(o.value, caps));
    if (ok.length && !ok.some((o) => o.value === a.op)) a.op = ok[0].value;
    opHost.replaceChildren(field("Co zrobić", smartOps(caps, a.op, (v) => { a.op = v; paintExtra(true); change(); })));
  }

  async function load(refresh = false) {
    try {
      devices = await loadSmartDevices({ refresh });
    } catch (err) {
      host.replaceChildren(
        err.status === 409
          ? h("div", { class: "note" }, icon("lightbulb"), h("div", {}, h("b", { text: "Smarthome nie jest jeszcze połączony. " }), "Połącz konto Smart Life w Ustawieniach (jednorazowo, z instrukcją krok po kroku), a urządzenia pojawią się tutaj."))
          : h("div", { class: "note warn" }, icon("triangle-alert"), h("span", { text: err.message })),
        err.status === 409 ? settingsBtn("Połącz Smart Life") : h("button", { class: "btn btn-soft", type: "button", onClick: () => load(true) }, icon("refresh-cw"), "Spróbuj ponownie")
      );
      return;
    }
    if (!devices.length) {
      host.replaceChildren(h("div", { class: "note" }, icon("info"), h("span", { text: "Na koncie Smart Life połączonym z projektem Tuya nie ma urządzeń." })), settingsBtn("Ustawienia smarthome"));
      return;
    }
    const sel = createSelect({
      label: "Urządzenie",
      placeholder: "Wybierz urządzenie",
      value: device() ? a.device : undefined,
      options: devices.map((d) => ({ value: d.id, label: d.name, icon: smartDeviceIcon(d.category), desc: d.online ? d.product || "" : "offline", keywords: d.product })),
      onChange: (v) => {
        a.device = v;
        const d = device();
        a.name = d.name.slice(0, 80);
        paintOps();
        paintExtra(false);
        refreshStage();
        emit({ device: d });
      },
    });
    const gone = a.device && !device();
    const refreshBtn = h("button", { class: "btn btn-ghost btn-sm sh-refresh", type: "button", "data-tip": "Pobierz stan i listę urządzeń jeszcze raz", onClick: () => load(true) }, icon("refresh-cw"), "Odśwież");
    host.replaceChildren(
      ...[
        gone ? h("div", { class: "note warn" }, icon("triangle-alert"), h("span", { text: `Urządzenia „${a.name || a.device}” nie ma już na liście Smart Life. Wybierz inne albo sprawdź aplikację.` })) : null,
        field("Urządzenie", h("div", { class: "sh-device" }, sel.el, refreshBtn)),
        stage.el,
        opHost,
        extra,
      ].filter(Boolean)
    );
    paintOps();
    paintExtra(false);
    refreshStage();
  }

  load();
  const off = on("smarthome", () => (host.isConnected ? load(true) : off()));
  return host;
}

function audioForm(a, emit) {
  const extra = h("div", { class: "form-stack" });
  let audio = null;
  let loading = null;
  const ensure = () => (loading ||= loadAudio({ force: true }).then((d) => (audio = d)).catch((err) => { loading = null; throw err; }));
  const errNote = (err) => h("div", { class: "note warn" }, icon("triangle-alert"), h("span", { text: err.status === 0 ? "Brak połączenia z komputerem" : err.message }));

  function deviceField() {
    const host = h("div", { class: "form-stack" }, h("p", { class: "field-hint", text: "Wczytuję urządzenia dźwięku…" }));
    ensure().then(() => {
      const list = audio.devices || [];
      if (!list.length) return host.replaceChildren(h("div", { class: "note" }, icon("info"), h("span", { text: "Nie znaleziono urządzeń wyjścia dźwięku." })));
      const gone = a.device && !list.some((d) => d.id === a.device);
      const sel = createSelect({
        label: "Urządzenie",
        placeholder: "Wybierz głośniki lub słuchawki",
        value: gone ? undefined : a.device,
        options: list.map((d) => ({ value: d.id, label: d.name, icon: /słuch|head|buds/i.test(d.name) ? "headphones" : "speaker", desc: d.default ? "teraz używane" : "" })),
        onChange: (v) => {
          const d = list.find((x) => x.id === v);
          a.device = v;
          a.name = d?.name.slice(0, 120) || "";
          emit({ device: d });
        },
      });
      host.replaceChildren(
        ...[
          gone ? h("div", { class: "note warn" }, icon("triangle-alert"), h("span", { text: `Urządzenia „${a.name || "?"}” nie ma teraz w komputerze (odłączone?). Przycisk zadziała, gdy wróci.` })) : null,
          field("Urządzenie", sel.el, "Dźwięk wszystkich aplikacji przejdzie na to urządzenie."),
        ].filter(Boolean)
      );
    }, (err) => host.replaceChildren(errNote(err)));
    return host;
  }

  function appField() {
    const host = h("div", { class: "form-stack" }, h("p", { class: "field-hint", text: "Wczytuję aplikacje grające dźwięk…" }));
    ensure().then(() => {
      const apps = audio.apps || [];
      const opts = apps.map((x) => ({ value: x.key, label: appName(x), desc: x.active ? "gra teraz" : x.key === "_system" ? "" : x.proc, icon: x.key === "_system" ? "bell" : "audio-lines" }));
      if (a.app && !opts.some((o) => o.value === a.app)) opts.unshift({ value: a.app, label: a.name || a.app, desc: "nie gra teraz", icon: "audio-lines" });
      const sel = createSelect({
        label: "Aplikacja",
        placeholder: "Wybierz aplikację",
        value: a.app || undefined,
        searchable: opts.length > 8,
        options: opts,
        onChange: (v) => {
          const x = apps.find((p) => p.key === v);
          a.app = v;
          a.name = x ? appName(x).slice(0, 80) : a.name || v;
          emit();
        },
      });
      host.replaceChildren(field("Aplikacja", sel.el, apps.length ? "Lista aplikacji, które mają teraz otwarty dźwięk (np. przeglądarka, Spotify, gra)." : "Żadna aplikacja nie odtwarza teraz dźwięku. Włącz ją i otwórz listę jeszcze raz."));
    }, (err) => host.replaceChildren(errNote(err)));
    return host;
  }

  function paintExtra(animated) {
    extra.replaceChildren();
    for (const k of ["device", "name", "mode", "app", "level"]) if (!keep(k)) delete a[k];
    if (a.op === "output") extra.append(deviceField());
    else if (a.op === "mic" || a.op === "appmute") {
      a.mode = a.mode || "toggle";
      if (a.op === "appmute") extra.append(appField());
      const seg = createSegmented({ label: "Tryb", value: a.mode, options: MUTE_MODES, onChange: (v) => { a.mode = v; emit(); } });
      extra.append(field("Tryb", seg.el, a.op === "mic" ? "Kafelek mikrofonu świeci na czerwono, gdy mikrofon jest wyciszony." : ""));
    } else if (a.op === "appvol") {
      a.level = a.level ?? 50;
      extra.append(appField());
      const val = h("span", { class: "slider-val", text: `${a.level}%` });
      const s = createSlider({ min: 0, max: 100, step: 5, value: a.level, label: "Głośność aplikacji", format: (v) => `${v}%`, onInput: (v) => { a.level = v; val.textContent = `${v}%`; emit(); } });
      extra.append(field("Głośność po kliknięciu", h("div", { class: "slider-row" }, icon("volume-1"), s.el, val), "Przytrzymaj kafelek i przesuń palcem w górę lub w dół, aby regulować płynnie."));
    }
    if (animated && extra.firstChild) animate(extra, [{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { duration: 200 });
  }
  const keep = (k) =>
    (a.op === "output" && (k === "device" || k === "name")) ||
    (a.op === "mic" && k === "mode") ||
    (a.op === "appmute" && (k === "app" || k === "name" || k === "mode")) ||
    (a.op === "appvol" && (k === "app" || k === "name" || k === "level"));
  paintExtra(false);
  return h(
    "div",
    { class: "form-stack" },
    field("Co zrobić", radioCards({ options: AUDIO_OPS.map((o) => ({ ...o, color: o.value === "mic" ? "rose" : "blue" })), value: a.op, compact: true, label: "Działanie", onChange: (v) => { a.op = v; paintExtra(true); emit(); } })),
    extra
  );
}

function timerForm(a, emit, { inMacro } = {}) {
  a.minutes = a.minutes || 25;
  a.then = a.then || "none";
  if (inMacro) delete a.ask;
  const presets = [1, 5, 10, 15, 25, 30, 45, 60, 90];
  const chips = h("div", { class: "chips sm" }, presets.map((m) => h("button", { class: "chip", type: "button", "aria-pressed": String(m === a.minutes), dataset: { m: String(m) }, onClick: () => setMin(m) }, minutesText(m))));
  const stepper = numberStepper({ value: a.minutes, min: 1, max: 1440, unit: "minut", label: "Minuty", onChange: (m) => setMin(m, true) });
  function setMin(m, fromStepper = false) {
    a.minutes = Math.min(1440, Math.max(1, Math.round(Number(m) || 1)));
    if (!fromStepper) stepper.set(a.minutes);
    chips.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", String(Number(c.dataset.m) === a.minutes)));
    emit();
  }

  const btnHost = h("div");
  function paintBtn(animated) {
    btnHost.replaceChildren();
    if (a.then !== "button") {
      delete a.button;
      return;
    }
    const opts = allButtons()
      .filter(({ button: b }) => !["page", "widget", "tool", "timer"].includes(b.action?.type))
      .map(({ button: b, page }) => ({ value: b.id, label: b.label || describeAction(b.action), desc: page.name, icon: buttonIconName(b) }));
    const sel = createSelect({ label: "Przycisk", placeholder: "Wybierz przycisk", value: a.button || undefined, options: opts, searchable: opts.length > 8, onChange: (v) => { a.button = v; emit(); } });
    btnHost.append(field("Który przycisk", sel.el, "Po czasie komputer wykona akcję tego przycisku."));
    if (animated) animate(btnHost, [{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { duration: 200 });
  }
  paintBtn(false);
  const thenCards = radioCards({
    options: TIMER_THEN.map((t) => ({ ...t, color: t.value === "sleep" ? "violet" : t.value === "pause" ? "violet" : "orange" })),
    value: a.then,
    compact: true,
    label: "Po czasie",
    onChange: (v) => { a.then = v; paintBtn(true); emit(); },
  });
  const nameIn = h("input", { class: "input", type: "text", maxlength: "40", placeholder: "Np. Pranie, Skupienie, Wyłącznik", value: a.label || "" });
  nameIn.addEventListener("input", () => {
    a.label = nameIn.value;
    if (!a.label.trim()) delete a.label;
    emit();
  });
  const timeField = field("Ile minut", h("div", { class: "form-stack" }, chips, stepper.el));
  const timeLabel = timeField.querySelector(".field-label");
  const askHint = h("p", { class: "field-hint", text: "Po dotknięciu kafelka otworzy się tarcza z tym czasem. Z menu ikony i automatyzacji minutnik startuje od razu z tym czasem." });
  timeField.append(askHint);
  const paintAsk = (animated) => {
    askHint.hidden = !a.ask;
    timeLabel.textContent = a.ask ? "Tarcza zaczyna od" : "Ile minut";
    if (animated && a.ask) animate(askHint, [{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { duration: 200 });
  };
  paintAsk(false);
  const askMode = inMacro
    ? null
    : createSegmented({
        full: true,
        label: "Czas",
        value: a.ask ? "ask" : "fixed",
        options: [
          { value: "fixed", label: "Stały", icon: "timer" },
          { value: "ask", label: "Pytaj o czas", icon: "pointer" },
        ],
        onChange: (v) => {
          if (v === "ask") a.ask = true;
          else delete a.ask;
          paintAsk(true);
          emit();
        },
      });
  return h(
    "div",
    { class: "form-stack" },
    askMode ? field("Czas", askMode.el) : null,
    timeField,
    field("Po czasie", thenCards, inMacro ? "" : "Odliczanie trwa na komputerze. Widżet „Minutnik” pokazuje, ile zostało."),
    btnHost,
    field("Nazwa (opcjonalnie)", nameIn)
  );
}

function toolForm(a, emit) {
  return field("Narzędzie", radioCards({ options: TOOLS.map((t) => ({ ...t, color: "cyan" })), value: a.tool, label: "Narzędzie", onChange: (v) => { a.tool = v; emit(); } }), "Otwiera się na tym urządzeniu, na którym klikniesz kafelek.");
}

function widgetForm(a, emit) {
  return field("Widżet", radioCards({ options: WIDGETS, value: a.widget, label: "Widżet", onChange: (v) => { a.widget = v; emit({ widget: true }); } }), "Widżet zajmuje większy kafelek i pokazuje dane na żywo.");
}

function pageForm(a, emit, { pages = [] }) {
  const sel = createSelect({
    label: "Strona",
    placeholder: "Wybierz stronę",
    value: a.page,
    options: pages.map((p) => ({ value: p.id, label: p.name, icon: pageIconName(p), desc: `${p.buttons.length} ${plural(p.buttons.length, "przycisk", "przyciski", "przycisków")}` })),
    onChange: (v) => { a.page = v; emit(); },
  });
  return field("Przejdź do strony", sel.el, "Przycisk przełączy panel na wybraną stronę (tylko na tym urządzeniu).");
}

function psForm(a, emit) {
  const id = uid("f");
  const ta = h("textarea", { class: "textarea input-mono", id, rows: "6", maxlength: "8000", spellcheck: "false", autocapitalize: "none", placeholder: "Get-Date -Format 'HH:mm'" });
  ta.value = a.command || "";
  ta.addEventListener("input", () => {
    a.command = ta.value;
    emit();
  });
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Tab" && !e.shiftKey && !e.ctrlKey) {
      e.preventDefault();
      ta.setRangeText("  ", ta.selectionStart, ta.selectionEnd, "end");
      a.command = ta.value;
      emit();
    }
  });
  return h(
    "div",
    { class: "form-stack" },
    h("div", { class: "note danger" }, icon("shield-alert"), h("div", {}, h("b", { text: "Wykonuje dowolny kod na komputerze. " }), "Wklejaj tylko polecenia, które rozumiesz. Ustaw PIN w ustawieniach, jeśli panel jest dostępny dla innych w sieci.")),
    field("Polecenie PowerShell", ta, "Wynik (pierwsze linie) pokaże się w powiadomieniu. Limit czasu: 20 s.", { id })
  );
}

const RECENT_DIRS_KEY = "deckly-term-dirs";
const recentDirs = () => {
  try {
    return JSON.parse(localStorage.getItem(RECENT_DIRS_KEY) || "[]").filter((d) => typeof d === "string").slice(0, 6);
  } catch {
    return [];
  }
};
export function rememberTermDir(dir) {
  const d = String(dir || "").trim();
  if (!d) return;
  try {
    localStorage.setItem(RECENT_DIRS_KEY, JSON.stringify([d, ...recentDirs().filter((x) => x.toLowerCase() !== d.toLowerCase())].slice(0, 6)));
  } catch {
  }
}

function terminalForm(a, emit) {
  const cmdId = uid("f");
  const dirId = uid("f");
  const ta = h("textarea", { class: "textarea input-mono", id: cmdId, rows: "3", maxlength: "4000", spellcheck: "false", autocapitalize: "none", placeholder: "Np. git status, npm run dev, docker compose up" });
  ta.value = a.command || "";
  const dir = h("input", { class: "input input-mono", id: dirId, type: "text", maxlength: "260", autocomplete: "off", spellcheck: "false", autocapitalize: "none", placeholder: "Np. D:\\Projekty\\app albo ~\\dev (puste = folder domowy)", value: a.dir || "" });
  const recent = h("div", { class: "chips sm term-dirs" });

  const mode = createSegmented({
    label: "Co zrobić z poleceniem",
    full: true,
    value: a.run ? "run" : "type",
    options: [
      { value: "type", label: "Wpisz, Enter na komputerze", icon: "keyboard" },
      { value: "run", label: "Uruchom od razu", icon: "play" },
    ],
    onChange: (v) => { a.run = v === "run"; paint(); emit(); },
  });
  const modeField = field("Polecenie", mode.el, "");
  const shell = createSelect({ label: "Powłoka", value: a.shell || "auto", options: TERM_SHELLS.map((o) => ({ ...o })), onChange: (v) => { a.shell = v; paint(); emit(); } });
  const win = radioCards({ options: TERM_WINDOWS.map((o) => ({ ...o, color: "green" })), value: a.window || "tab", label: "Okno", compact: false, onChange: (v) => { a.window = v; emit(); } });
  const admin = toggleRow({ title: "Jako administrator", desc: "Komputer poprosi o zgodę, kliknij Tak na jego ekranie", iconName: "shield", checked: Boolean(a.admin), onChange: (v) => { if (v) a.admin = true; else delete a.admin; emit(); } });

  function paint() {
    const hasCmd = Boolean(String(a.command || "").trim());
    const cmd = a.shell === "cmd";
    modeField.hidden = !hasCmd || cmd;
    if (cmd && hasCmd) a.run = true;
    const hint = modeField.querySelector(".field-hint") || modeField.appendChild(h("p", { class: "field-hint" }));
    hint.textContent = a.run
      ? "Polecenie uruchomi się w nowym oknie, które zostanie otwarte (Ctrl+C przerywa)."
      : "Polecenie czeka wpisane w oknie. Sprawdzasz je i naciskasz Enter. Strzałka w górę też je pamięta.";
    const list = recentDirs().filter((d) => d !== a.dir);
    recent.replaceChildren(...list.map((d) => h("button", { class: "chip", type: "button", "data-tip": d, onClick: () => { dir.value = d; a.dir = d; paint(); emit(); } }, icon("folder"), h("span", { text: folderName(d) }))));
    recent.hidden = !list.length;
  }
  ta.addEventListener("input", () => { a.command = ta.value; paint(); emit(); });
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Tab" && !e.shiftKey && !e.ctrlKey) {
      e.preventDefault();
      ta.setRangeText("  ", ta.selectionStart, ta.selectionEnd, "end");
      a.command = ta.value;
      emit();
    }
  });
  dir.addEventListener("input", () => { a.dir = dir.value; emit(); });
  dir.addEventListener("change", () => { a.dir = dir.value.trim(); dir.value = a.dir; if (a.dir) rememberTermDir(a.dir); paint(); emit(); });
  paint();

  return h(
    "div",
    { class: "form-stack" },
    field("Polecenie (opcjonalnie)", ta, "Puste = sam terminal w wybranym folderze.", { id: cmdId }),
    modeField,
    field("Folder", h("div", { class: "form-stack" }, dir, recent), "Działa ~ (folder domowy) i zmienne, np. %USERPROFILE%\\Desktop.", { id: dirId }),
    field("Powłoka", shell.el),
    field("Okno", win),
    admin.el
  );
}

const DELAYS = [0, 300, 1000, 2000, 5000];
const fmtDelay = (ms) => (ms === 0 ? "Bez przerwy" : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toLocaleString("pl-PL")} s`);

const QUICK_STEPS = [
  { id: "app", label: "Aplikacja", icon: "app-window" },
  { id: "close", label: "Zamknij program", icon: "circle-x" },
  { id: "terminal", label: "Terminal", icon: "terminal" },
  { id: "web", label: "Strona WWW", icon: "globe" },
  { id: "volume", label: "Głośność", icon: "volume-2" },
  { id: "audio", label: "Dźwięk i mikrofon", icon: "headphones" },
  { id: "smart", label: "Światło", icon: "lightbulb" },
  { id: "media", label: "Muzyka", icon: "music" },
  { id: "timer", label: "Minutnik", icon: "timer" },
  { id: "more", label: "Inny krok", icon: "plus" },
];
const waitAfter = (act) => (act?.type === "open" && !act.close ? 2000 : act?.type === "terminal" ? 1000 : 300);

function macroForm(a, emit) {
  a.steps = (a.steps || []).map((s) => ({ ...s, _k: s._k || uid("k") }));
  if (a.steps.length > 3) for (const s of a.steps) s._open ??= false;
  const list = h("div", { class: "steps" });
  const total = h("p", { class: "field-hint macro-total" });
  const quick = h(
    "div",
    { class: "chips sm step-quick", role: "group", "aria-label": "Dodaj krok" },
    QUICK_STEPS.map((q) => h("button", { class: "chip step-chip", type: "button", dataset: { q: q.id }, onClick: () => quickAdd(q.id) }, icon(q.icon), q.label))
  );

  const clean = () => a.steps.map(({ _k, _open, ...s }) => s);
  const out = () => emit({ steps: clean() });

  function paintTotal() {
    const ms = a.steps.slice(0, -1).reduce((t, s) => t + (Number(s.delay) || 0), 0);
    total.textContent = `${a.steps.length} / ${LIMITS.macroSteps} kroków, łączne przerwy: ${fmtDelay(ms)}${ms > LIMITS.macroTotalDelayMs ? " (za dużo, maks. 2 min)" : ""}`;
    total.classList.toggle("is-err", ms > LIMITS.macroTotalDelayMs);
    const full = a.steps.length >= LIMITS.macroSteps;
    for (const b of quick.children) b.disabled = full;
  }

  function stepCard(step, i) {
    const n = a.steps.length;
    const body = h("div", { class: "step-body" });
    const paintBody = () => {
      body.replaceChildren(renderActionForm(step.action, { inMacro: true, onChange: (act) => { step.action = act; summary.textContent = describeAction(act); out(); } }));
    };
    const typeSel = createSelect({
      label: `Krok ${i + 1}: typ`,
      value: step.action.type,
      options: MACRO_STEP_TYPES.map((t) => ({ value: t, label: ACTION_TYPES[t].label, icon: ACTION_TYPES[t].icon })),
      onChange: (t) => {
        step.action = defaultAction(t);
        summary.textContent = describeAction(step.action);
        paintBody();
        out();
      },
    });
    const summary = h("span", { class: "step-sum", text: describeAction(step.action) });
    const open = h("details", { class: "step-details", open: step._open !== false });
    open.addEventListener("toggle", () => (step._open = open.open));
    open.append(h("summary", { class: "step-summary" }, h("span", { class: "sr-only", text: `Krok ${i + 1}: ` }), h("span", { class: "step-ico", "aria-hidden": "true" }, icon(actionIcon(step.action))), summary, icon("chevron-down", "step-chev")), h("div", { class: "field" }, typeSel.el), body);
    paintBody();

    const tool = (iconName, label, fn, disabled = false, cls = "") => h("button", { class: `icon-btn plain sm ${cls}`, type: "button", "aria-label": label, "data-tip": label, disabled, onClick: fn }, icon(iconName));
    const card = h(
      "div",
      { class: "step-card", dataset: { k: step._k } },
      h("span", { class: "step-num", "aria-hidden": "true", text: String(i + 1) }),
      open,
      h(
        "span",
        { class: "step-tools" },
        tool("chevron-up", "Przesuń wyżej", () => move(i, -1), i === 0),
        tool("chevron-down", "Przesuń niżej", () => move(i, 1), i === n - 1),
        tool("copy", "Duplikuj", () => duplicate(i), n >= LIMITS.macroSteps),
        tool("trash-2", "Usuń krok", () => remove(i), n <= 1, "danger")
      )
    );
    const wrap = h("div", { class: "step-wrap", dataset: { k: step._k } }, card);
    if (i < n - 1) {
      const seg = createSegmented({
        label: "Przerwa po kroku",
        value: DELAYS.includes(step.delay || 0) ? step.delay || 0 : 1000,
        options: DELAYS.map((d) => ({ value: d, label: d === 0 ? "0" : fmtDelay(d) })),
        onChange: (v) => {
          step.delay = v;
          paintTotal();
          out();
        },
      });
      wrap.append(h("div", { class: "step-wait" }, h("span", { class: "step-wait-line", "aria-hidden": "true" }), h("span", { class: "step-wait-label" }, icon("hourglass"), "Potem czekaj"), seg.el));
    } else if (step.delay) {
      step.delay = 0;
    }
    return wrap;
  }

  function paint(animated = false, focusKey = null) {
    const before = animated ? [...list.children] : [];
    const mutate = () => list.replaceChildren(...a.steps.map(stepCard));
    if (animated) {
      const rects = new Map(before.map((el) => [el.dataset.k, el.getBoundingClientRect()]));
      mutate();
      for (const el of list.children) {
        const r = rects.get(el.dataset.k);
        if (!r) {
          animate(el, [{ opacity: 0, transform: "translateY(8px) scale(0.98)" }, { opacity: 1, transform: "none" }], { duration: 240, easing: EASE.out });
          continue;
        }
        const nr = el.getBoundingClientRect();
        const dy = r.top - nr.top;
        if (Math.abs(dy) > 1) animate(el, [{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 300, easing: EASE.out });
      }
    } else mutate();
    paintTotal();
    if (focusKey) list.querySelector(`.step-card[data-k="${focusKey}"] summary`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function add(action) {
    if (a.steps.length >= LIMITS.macroSteps) return;
    const last = a.steps[a.steps.length - 1];
    if (last && !last.delay) last.delay = waitAfter(last.action);
    const step = { action, delay: 0, _k: uid("k") };
    a.steps.push(step);
    haptic(8);
    paint(true, step._k);
    out();
  }
  function quickAdd(kind) {
    if (a.steps.length >= LIMITS.macroSteps) return;
    const pickApp = (close) =>
      openAppPicker({ mode: "single", onPick: (app) => add(close ? { type: "open", target: appTarget(app.id), close: true } : { type: "open", target: appTarget(app.id) }) });
    switch (kind) {
      case "app": return pickApp(false);
      case "close": return pickApp(true);
      case "web": return add({ type: "open", target: "https://" });
      case "volume": return add({ type: "volume", key: "set", level: 40 });
      case "media": return add({ type: "media", key: "playpause" });
      case "more": {
        const last = a.steps[a.steps.length - 1];
        return add(defaultAction(MACRO_STEP_TYPES.includes(last?.action?.type) ? last.action.type : "hotkey"));
      }
      default: return add(defaultAction(kind));
    }
  }
  function move(i, d) {
    const j = i + d;
    [a.steps[i], a.steps[j]] = [a.steps[j], a.steps[i]];
    haptic(6);
    paint(true);
    out();
  }
  function duplicate(i) {
    const copy = { ...structuredClone({ action: a.steps[i].action, delay: a.steps[i].delay }), _k: uid("k") };
    a.steps.splice(i + 1, 0, copy);
    paint(true, copy._k);
    out();
  }
  function remove(i) {
    const el = list.children[i];
    const finish = () => {
      a.steps.splice(i, 1);
      paint(true);
      out();
    };
    if (!el) return finish();
    Promise.resolve(animate(el, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(0.97)" }], { duration: 160, easing: "ease-in" }).finished).catch(() => {}).then(finish);
  }

  const restoreRow = toggleRow({
    title: "Drugie dotknięcie wraca do stanu sprzed presetu",
    desc: "Głośność, mikrofon, muzyka i otwarte przez preset programy wrócą do tego, co było przed nim",
    iconName: "undo-2",
    checked: a.restore !== false,
    onChange: (v) => {
      if (v) delete a.restore;
      else a.restore = false;
      out();
    },
  });

  paint();
  return h(
    "div",
    { class: "form-stack" },
    h("p", { class: "wiz-lead macro-lead", text: "Preset wykonuje kroki po kolei: otwiera i zamyka programy, uruchamia terminale, ustawia dźwięk i światło. Przerwa po kroku daje programowi czas na start." }),
    list,
    h("div", { class: "field step-add" }, h("span", { class: "field-label", text: "Dodaj krok" }), quick),
    total,
    restoreRow.el
  );
}

const FORMS = { open: openForm, media: mediaForm, volume: volumeForm, hotkey: null, text: textForm, system: systemForm, fans: fansForm, smart: smartForm, audio: audioForm, timer: timerForm, service: serviceForm, tool: toolForm, macro: macroForm, widget: widgetForm, page: pageForm, ps: psForm, terminal: terminalForm };

export function renderActionForm(action, { onChange, pages = [], inMacro = false } = {}) {
  const a = structuredClone(action);
  const emit = (meta = {}) => {
    const copy = structuredClone(a);
    if (copy.type === "macro" && meta.steps) copy.steps = meta.steps;
    else if (copy.type === "macro") copy.steps = (copy.steps || []).map(({ _k, _open, ...s }) => s);
    onChange?.(copy, meta);
  };
  if (a.type === "hotkey") return createHotkeyEditor({ action: a, onChange: (next) => onChange?.(next) }).el;
  const form = FORMS[a.type];
  if (!form) return h("p", { class: "field-hint", text: "Ten typ nie ma dodatkowych ustawień." });
  return form(a, emit, { pages, inMacro });
}
