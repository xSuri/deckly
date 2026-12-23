import { h, icon, uid } from "./utils.js";
import { openDialog } from "./ui/dialog.js";
import { ASK_FIELD, askNames, fillHoles } from "./action-types.js";
import { tr } from "./i18n.js";

const UNSAFE = /[\u0000-\u001f`$;|&<>"'‘’‚‛“”„(){}%^]/;
const last = new Map();

export function askValues({ id = "", label = "", iconName = "circle-help", action }) {
  const names = askNames(action[ASK_FIELD[action.type]]);
  const key = (name) => `${id}:${name}`;
  let answer = null;
  const values = Object.fromEntries(names.map((name) => [name, last.get(key(name)) || ""]));
  const preview = h("pre", { class: "clip-pc ask-preview", "aria-label": tr("Tak będzie wyglądać") });
  const error = h("p", { class: "field-error", role: "alert", hidden: true });
  const paint = () => {
    preview.textContent = fillHoles(action[ASK_FIELD[action.type]], values);
    error.hidden = true;
  };
  const inputs = names.map((name) => {
    const input = h("input", { class: "input input-mono", id: uid("ask"), type: "text", maxlength: "500", autocomplete: "off", autocapitalize: "none", spellcheck: "false", enterkeyhint: "go", value: values[name] });
    input.addEventListener("input", () => {
      values[name] = input.value.trim();
      input.removeAttribute("aria-invalid");
      paint();
    });
    input.addEventListener("focus", () => input.select());
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      const next = inputs[inputs.indexOf(input) + 1];
      if (next && !next.value.trim()) next.focus();
      else submit();
    });
    return input;
  });

  function submit() {
    const bad = names.findIndex((name) => !values[name] || (action.type !== "text" && UNSAFE.test(values[name])));
    if (bad > -1) {
      inputs[bad].setAttribute("aria-invalid", "true");
      error.textContent = values[names[bad]] ? tr("Ten znak zmieniłby polecenie. Pomiń cudzysłowy, nawiasy i znaki ; & $ %") : tr`Wpisz wartość: ${names[bad]}`;
      error.hidden = false;
      inputs[bad].focus();
      return;
    }
    for (const name of names) last.set(key(name), values[name]);
    answer = values;
    ctrl.close();
  }

  paint();
  const ctrl = openDialog({
    title: label || tr("Podaj wartość"),
    subtitle: tr("Uzupełnij i uruchom"),
    icon: iconName,
    size: "sm",
    className: "dlg-ask",
    body: [...names.map((name, i) => h("div", { class: "field" }, h("label", { class: "field-label", for: inputs[i].id, text: name }), inputs[i])), error, h("div", { class: "field" }, h("span", { class: "field-label", text: tr("Tak będzie wyglądać") }), preview)],
    footer: [h("button", { class: "btn btn-ghost", type: "button", onClick: () => ctrl.close() }, tr("Anuluj")), h("span", { class: "spacer" }), h("button", { class: "btn btn-primary", type: "button", onClick: submit }, icon("play"), action.type === "text" ? tr("Wpisz") : tr("Uruchom"))],
  });
  requestAnimationFrame(() => inputs[0]?.focus({ preventScroll: true }));
  return ctrl.closed.then(() => answer);
}
