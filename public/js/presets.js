import { h, icon, haptic, sound, pad2 } from "./utils.js";
import { state, on, emit, findButton, isGuest } from "./state.js";
import { api } from "./api.js";
import { openDialog } from "./ui/dialog.js";
import { toast } from "./ui/toast.js";
import { buttonIconName } from "./glyphs.js";
import { tr } from "./i18n.js";

const list = () => state.live.presets || [];
export const presetEntry = (id) => list().find((p) => p.buttonId === id) || null;
export const presetActive = (id) => Boolean(id && !isGuest() && presetEntry(id));
export const activePresets = () => (isGuest() ? [] : list().filter((p) => findButton(p.buttonId)));

function setList(next) {
  state.live.presets = Array.isArray(next) ? next : [];
  emit("live:presets");
}
const drop = (id) => presetEntry(id) && setList(list().filter((p) => p.buttonId !== id));

export function mountPresets() {
  on("ws:hello", (msg) => setList(msg.presets));
  on("ws:presets", (msg) => setList(msg.list));
}

const timeText = (at) => {
  const d = new Date(at);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

export async function restorePreset(buttonId, { tile = null } = {}) {
  const label = findButton(buttonId)?.button?.label || presetEntry(buttonId)?.label || "Preset";
  haptic(14);
  tile?.classList.add("is-running");
  try {
    const res = await api("/presets", { method: "POST", body: { buttonId, op: "restore" } });
    drop(buttonId);
    sound.ok();
    toast(tr`${label}: wrócono`, { type: res.failed?.length ? "info" : "ok", icon: "undo-2", detail: res.failed?.length ? tr`Nie wszystko się udało: ${res.failed[0]}` : tr("Stan sprzed presetu jest z powrotem.") });
    return true;
  } catch (err) {
    sound.err();
    if (err.status === 404) drop(buttonId);
    if (!err.pin) toast(tr("Nie udało się wrócić"), { type: "err", detail: err.message });
    return false;
  } finally {
    tile?.classList.remove("is-running");
  }
}

export async function forgetPreset(buttonId) {
  drop(buttonId);
  try {
    await api("/presets", { method: "POST", body: { buttonId, op: "forget" } });
  } catch {
  }
}

export function presetRestoreDialog(button, { tile = null } = {}) {
  const entry = presetEntry(button.id);
  if (!entry) return Promise.resolve(false);
  let choice = "";
  const pick = (c) => {
    choice = c;
    ctrl.close(c);
  };
  const back = h("button", { class: "btn btn-primary btn-block", type: "button", onClick: () => pick("restore") }, icon("undo-2"), tr("Wróć"));
  const items = (entry.summary || []).slice(0, 8).map((t) => h("li", {}, icon("check"), h("span", { text: t })));
  const ctrl = openDialog({
    size: "sm",
    ariaLabel: tr("Wrócić do stanu sprzed presetu?"),
    body: h(
      "div",
      { class: "confirm-box preset-back", role: "alertdialog" },
      h("div", { class: "confirm-icon", "aria-hidden": "true" }, icon(buttonIconName(button) || "workflow")),
      h("h3", { text: tr("Wrócić do stanu sprzed presetu?") }),
      h("p", { text: tr`${button.label || entry.label || "Preset"} działa od ${timeText(entry.at)}. Po powrocie:` }),
      items.length ? h("ul", { class: "preset-back-list" }, ...items) : null
    ),
    footer: [h("button", { class: "btn btn-ghost btn-block", type: "button", onClick: () => pick("keep") }, tr("Zostaw tak")), back],
  });
  ctrl.foot.style.flexWrap = "nowrap";
  requestAnimationFrame(() => back.focus({ preventScroll: true }));
  return ctrl.closed.then(() => {
    if (choice === "restore") return restorePreset(button.id, { tile });
    if (choice === "keep") forgetPreset(button.id);
    return false;
  });
}
