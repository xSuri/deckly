import { h, icon, haptic, plural } from "./utils.js";
import { state, pages, currentPage, allButtons } from "./state.js";
import { openDialog } from "./ui/dialog.js";
import { toast } from "./ui/toast.js";
import { toggleRow } from "./ui/controls.js";
import { createSelect } from "./ui/select.js";
import { loadAudio, appName } from "./audio.js";
import { loadSmartDevices } from "./smarthome.js";
import { addButton } from "./mutations.js";
import { LIMITS, targetName, validateAction } from "./action-types.js";
import { pageIconName } from "./glyphs.js";
import { tr } from "./i18n.js";

const SCENE_ICONS = ["clapperboard", "film", "gamepad-2", "briefcase", "moon-star", "coffee", "headphones", "star"];

async function capture() {
  const items = [];
  const add = (id, title, desc, iconName, action, delay = 150, on = true) => items.push({ id, title, desc, icon: iconName, step: { action, delay }, on });

  const v = state.live.volume;
  if (v && Number.isFinite(v.level)) add("vol", tr("Głośność"), `${v.level}%`, "volume-2", { type: "volume", key: "set", level: v.level });

  let audio = null;
  try {
    audio = await loadAudio({ force: true });
  } catch {
  }
  const out = audio?.devices?.find((d) => d.default);
  if (out && (audio.devices.length > 1)) add("out", tr("Wyjście dźwięku"), out.name, "headphones", { type: "audio", op: "output", device: out.id, name: out.name.slice(0, 120) });
  const mic = state.live.mic ?? audio?.mic;
  if (mic === 0 || mic === 1) add("mic", tr("Mikrofon"), mic === 1 ? tr("wyciszony") : tr("włączony"), mic === 1 ? "mic-off" : "mic", { type: "audio", op: "mic", mode: mic === 1 ? "mute" : "unmute" });
  for (const a of (audio?.apps || []).filter((x) => x.active && x.key !== "_system").slice(0, 6)) {
    add(`app:${a.key}`, appName(a), a.muted ? tr`głośność ${a.level}%, wyciszona` : tr`głośność ${a.level}%`, "sliders-horizontal", { type: "audio", op: "appvol", app: a.key, level: a.muted ? 0 : a.level, name: appName(a).slice(0, 80) }, 100, false);
  }

  const lampIds = new Set(allButtons().map(({ button: b }) => b.action).filter((a) => a?.type === "smart" && a.device).map((a) => a.device));
  if (lampIds.size) {
    try {
      const devs = await loadSmartDevices({ refresh: true });
      for (const d of devs.filter((x) => lampIds.has(x.id) && x.state && !x.caps?.cover && !x.caps?.run)) {
        const s = d.state;
        const name = d.name.slice(0, 80);
        if (!s.on) {
          add(`lamp:${d.id}`, d.name, tr("wyłączona"), "moon", { type: "smart", device: d.id, op: "off", name }, 300);
          continue;
        }
        if (s.mode === "colour" && s.color && d.caps?.colour) add(`lamp:${d.id}`, d.name, tr`kolor ${s.color}`, "palette", { type: "smart", device: d.id, op: "color", color: s.color.toLowerCase(), name }, 300);
        else add(`lamp:${d.id}`, d.name, tr("włączona"), "lightbulb", { type: "smart", device: d.id, op: "on", name }, 300);
        if (s.level && (d.caps?.bright || d.caps?.colour)) add(`lampb:${d.id}`, tr`${d.name}: jasność`, `${s.level}%`, "sun", { type: "smart", device: d.id, op: "brightness", level: s.level, name }, 300);
      }
    } catch {
    }
  }

  const seen = new Set();
  for (const { button: b } of allButtons()) {
    if (b.action?.type !== "open" || !state.live.liveApps.has(b.id) || seen.has(b.action.target)) continue;
    seen.add(b.action.target);
    add(`open:${b.id}`, b.label || targetName(b.action.target), tr("uruchomiony"), "rocket", { type: "open", target: b.action.target, ...(b.action.args ? { args: b.action.args } : {}) }, 1200);
  }
  return items.filter((it) => validateAction(it.step.action, { inMacro: true }) === true);
}

export async function openSceneDialog() {
  let items = [];
  let name = "";
  let iconName = SCENE_ICONS[0];
  let pageId = currentPage()?.id;
  const list = h("div", { class: "scene-list" }, h("p", { class: "field-hint", text: tr("Zbieram stan komputera…") }));
  const nameIn = h("input", { class: "input", type: "text", maxlength: String(LIMITS.label), placeholder: tr("Np. Kino, Praca, Wieczór"), autocomplete: "off", enterkeyhint: "done" });
  nameIn.addEventListener("input", () => (name = nameIn.value.trim()));
  const icons = h(
    "div",
    { class: "chips sm scene-icons", role: "radiogroup", "aria-label": tr("Ikona presetu") },
    SCENE_ICONS.map((ic) =>
      h("button", { class: "chip", type: "button", role: "radio", "aria-checked": String(ic === iconName), "aria-label": ic, onClick: (e) => {
        iconName = ic;
        icons.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-checked", String(c === e.currentTarget)));
        haptic(6);
      } }, icon(ic))
    )
  );
  const pageSel = createSelect({
    label: tr("Strona"),
    value: pageId,
    options: pages().map((p) => ({ value: p.id, label: p.name, icon: pageIconName(p) })),
    onChange: (v) => (pageId = v),
  });

  const save = () => {
    const chosen = items.filter((it) => it.on);
    if (!chosen.length) {
      toast(tr("Zaznacz co najmniej jeden element presetu"), { type: "err" });
      return;
    }
    const steps = chosen.slice(0, LIMITS.macroSteps).map((it, i, arr) => ({ action: it.step.action, delay: i === arr.length - 1 ? 0 : it.step.delay }));
    const label = name || "Preset";
    const b = addButton(pageId, { label, icon: iconName, color: "pink", size: "1x1", action: { type: "macro", steps } });
    if (!b) return;
    dlg.close();
    haptic([10, 40, 10]);
    toast(tr`Zapisano preset „${label}”`, { type: "ok", icon: iconName, detail: tr`${steps.length} ${plural(steps.length, "krok", "kroki", "kroków")} w jednym przycisku` });
  };

  const dlg = openDialog({
    title: tr("Preset z obecnego stanu"),
    subtitle: tr("Obecny stan komputera jako jeden przycisk"),
    icon: "clapperboard",
    size: "md",
    body: [
      h("div", { class: "field" }, h("label", { class: "field-label", text: tr("Nazwa") }), nameIn),
      h("div", { class: "field" }, h("span", { class: "field-label", text: tr("Ikona") }), icons),
      h("div", { class: "field" }, h("span", { class: "field-label", text: tr("Co zapisać") }), list),
      h("div", { class: "field" }, h("span", { class: "field-label", text: tr("Dodaj na stronę") }), pageSel.el),
    ],
    footer: (c) => [h("button", { class: "btn btn-ghost", type: "button", onClick: () => c.close() }, tr("Anuluj")), h("span", { class: "spacer" }), h("button", { class: "btn btn-primary", type: "button", onClick: save }, icon("check"), tr("Zapisz preset"))],
  });

  items = await capture();
  if (!dlg.el.isConnected) return;
  if (!items.length) {
    list.replaceChildren(h("div", { class: "note" }, icon("info"), h("span", { text: tr("Nie udało się odczytać stanu komputera. Sprawdź połączenie i spróbuj ponownie.") })));
    return;
  }
  list.replaceChildren(
    ...items.map((it) => toggleRow({ title: it.title, desc: it.desc, iconName: it.icon, checked: it.on, onChange: (v) => (it.on = v) }).el)
  );
}
