import { h, icon, haptic, setText } from "./utils.js";
import { api } from "./api.js";
import { toast } from "./ui/toast.js";
import { runButton } from "./run.js";
import { tr } from "./i18n.js";

export const LOCAL = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);

export async function ask(method, url, body, failed = tr("Nie udało się zapisać")) {
  try {
    return await api(url, { method, body });
  } catch (err) {
    if (!err.pin) toast(failed, { type: "err", detail: err.message });
    return null;
  }
}

export const openOnPc = (label, iconName, target) => runButton({ id: "", label, icon: iconName, color: "blue", action: { type: "open", target } }, { source: "widget" });

export const hereLink = (cls = "pj-btn fx") => (LOCAL ? null : h("a", { class: cls, target: "_blank", rel: "noopener noreferrer", "data-tip": tr("Otwórz tutaj"), onClick: (e) => e.stopPropagation() }, icon("smartphone")));

export function actButton(iconName, label, run, cls = "btn-soft") {
  const text = h("span", { class: "btn-text", text: label });
  const el = h("button", { class: `btn ${cls} fx`, type: "button" }, icon(iconName), text);
  el.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (el.disabled) return;
    haptic(8);
    el.disabled = true;
    try {
      await run();
    } finally {
      el.disabled = false;
    }
  });
  return { el, setText: (v) => setText(text, v) };
}

export function offBox({ title, text, turnOn }) {
  return h("div", { class: "gh-help" }, h("b", { text: title }), h("p", { text }), h("div", { class: "gh-help-btns" }, actButton("power", tr("Włącz"), turnOn, "btn-primary").el));
}

export function input(props) {
  const el = h("input", { class: "input", type: "text", autocomplete: "off", ...props });
  el.addEventListener("input", () => el.removeAttribute("aria-invalid"));
  return el;
}

export function markWrong(el) {
  el.setAttribute("aria-invalid", "true");
  el.focus();
}

export const labelled = (label, el, hint = "") => h("label", { class: "field" }, h("span", { class: "field-label", text: label }), el, hint && h("span", { class: "field-hint", text: hint }));

export const part = (title, ...kids) => h("section", { class: "gh-part" }, h("h3", { class: "section-title", text: title }), ...kids);
