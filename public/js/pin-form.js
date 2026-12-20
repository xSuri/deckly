import { h, icon, animate } from "./utils.js";
import { api } from "./api.js";
import { state, setPin } from "./state.js";
import { toast } from "./ui/toast.js";
import { tr } from "./i18n.js";

export const hasPin = () => Boolean(state.config?.settings?.pinSet);

export async function savePin(pin) {
  await api("/pin", { method: "POST", body: { pin } });
  setPin(pin);
  state.config.settings.pinSet = Boolean(pin);
}

export function pinInput(label, onInput) {
  const el = h("input", { class: "input pin-input", type: "password", inputmode: "numeric", pattern: "[0-9]*", maxlength: "12", autocomplete: "new-password", placeholder: "••••", "aria-label": label });
  el.addEventListener("input", () => {
    el.value = el.value.replace(/\D/g, "");
    onInput?.(el.value);
  });
  return el;
}

export function pinForm({ extra = null, onSaved } = {}) {
  const first = pinInput(tr("Nowy PIN"));
  const again = pinInput(tr("Powtórz PIN"));
  const save = h("button", { class: "btn btn-primary", type: "button" }, icon("shield-check"), hasPin() ? tr("Zmień PIN") : tr("Ustaw PIN"));
  const submit = async () => {
    if (!/^\d{4,12}$/.test(first.value)) return toast(tr("PIN musi mieć od 4 do 12 cyfr"), { type: "err" });
    if (first.value !== again.value) {
      animate(again, [{ transform: "translateX(-6px)" }, { transform: "translateX(5px)" }, { transform: "none" }], { duration: 280 });
      return toast(tr("PIN-y się różnią"), { type: "err" });
    }
    save.classList.add("is-loading");
    try {
      await savePin(first.value);
      toast(tr("PIN ustawiony"), { type: "ok", icon: "shield-check", detail: tr("Inne urządzenia poproszą o PIN przy następnym połączeniu.") });
      first.value = again.value = "";
      onSaved?.();
    } catch (err) {
      toast(tr("Nie udało się ustawić PIN-u"), { type: "err", detail: err.message });
    } finally {
      save.classList.remove("is-loading");
    }
  };
  save.addEventListener("click", submit);
  again.addEventListener("keydown", (e) => e.key === "Enter" && submit());
  return h("div", { class: "pin-setup" }, first, again, h("div", { class: "btn-row" }, extra, save));
}
