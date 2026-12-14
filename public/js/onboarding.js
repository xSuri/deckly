import { h, icon, uid } from "./utils.js";
import { state, setPin, pages, emit } from "./state.js";
import { api, saveConfig } from "./api.js";
import { openWizard } from "./ui/wizard.js";
import { createMultiSelect } from "./ui/multiselect.js";
import { confetti } from "./ui/effects.js";
import { toast } from "./ui/toast.js";
import { WIDGETS } from "./action-types.js";
import { maybeTour } from "./tour.js";
import { loadQr } from "./connect.js";

function logo() {
  return h("div", { class: "logo", "aria-hidden": "true" }, h("i"), h("i"), h("i"), h("i"));
}

export function maybeOnboard() {
  if (!state.config || state.config.settings.onboarded) return false;
  openOnboarding();
  return true;
}

export function openOnboarding() {
  const first = pages()[0];
  const present = new Set(pages().flatMap((p) => p.buttons.filter((b) => b.action?.type === "widget").map((b) => b.action.widget)));
  const draft = {
    name: state.config.settings.name || state.info?.hostname || "Deckly",
    pin: "",
    pin2: "",
    widgets: WIDGETS.filter((w) => !present.has(w.value) && (w.value === "nowplaying" || w.value === "clock")).map((w) => w.value),
  };

  const stepWelcome = () =>
    h(
      "div",
      { class: "form-stack" },
      h("div", { class: "onb-hero" }, h("div", { class: "onb-art", "aria-hidden": "true" }, h("img", { src: "/img/onboarding.jpg", alt: "", decoding: "async" })), logo(), h("h2", {}, "Twój ", h("span", { class: "grad-text", text: "Deckly" })), h("p", { text: "Steruj komputerem z telefonu lub tabletu: muzyka, głośność, aplikacje, skróty, presety i automatyzacje. Wszystko w Twojej sieci, bez chmury." })),
      h(
        "div",
        { class: "feature-list" },
        [["zap", "Akcje w ułamku sekundy"], ["disc-3", "Teraz odtwarzane z okładką"], ["workflow", "Presety i automatyzacje"], ["shield-check", "PIN i ochrona sieci"]].map(([i, t]) => h("div", { class: "feature" }, icon(i), h("span", { text: t })))
      )
    );

  const stepName = () => {
    const input = h("input", { class: "input", type: "text", maxlength: "40", autocomplete: "off", value: draft.name, placeholder: "Np. Komputer w salonie" });
    input.addEventListener("input", () => (draft.name = input.value));
    return h(
      "div",
      { class: "form-stack" },
      h("div", { class: "field" }, h("label", { class: "field-label", text: "Nazwa panelu" }), input, h("p", { class: "field-hint", text: "Przyda się, jeśli sterujesz kilkoma komputerami." }))
    );
  };

  const stepPin = () => {
    const mk = (key, label) => {
      const el = h("input", { class: "input pin-input", type: "password", inputmode: "numeric", pattern: "[0-9]*", maxlength: "12", autocomplete: "new-password", placeholder: "••••", "aria-label": label });
      el.addEventListener("input", () => {
        el.value = el.value.replace(/\D/g, "");
        draft[key] = el.value;
      });
      return el;
    };
    return h(
      "div",
      { class: "form-stack" },
      h("div", { class: "note warn" }, icon("shield-alert"), h("span", { text: "Bez PIN-u każdy w Twojej sieci Wi-Fi może sterować komputerem. Zalecamy ustawić PIN (4-12 cyfr)." })),
      h("div", { class: "pin-setup" }, mk("pin", "PIN"), mk("pin2", "Powtórz PIN")),
      h("p", { class: "field-hint center", text: "Możesz zostawić puste i ustawić później w Ustawieniach." })
    );
  };

  const stepWidgets = () => {
    const ms = createMultiSelect({
      label: "Widżety",
      placeholder: "Bez widżetów",
      values: draft.widgets,
      unit: ["widżet", "widżety", "widżetów"],
      options: WIDGETS.map((w) => ({ value: w.value, label: w.label, desc: present.has(w.value) ? "Już jest na panelu" : w.desc, icon: w.icon, disabled: present.has(w.value) })),
      onChange: (v) => (draft.widgets = v),
    });
    return h(
      "div",
      { class: "form-stack" },
      h("div", { class: "field" }, h("span", { class: "field-label", text: `Dodaj na stronę „${first?.name || ""}”` }), ms.el, h("p", { class: "field-hint", text: "Widżety pokazują dane na żywo: muzykę z okładką, głośność, zegar i obciążenie komputera." }))
    );
  };

  const stepPhone = () => {
    const port = state.info?.port || location.port;
    const addr = (state.info?.addresses || [])[0];
    const url = addr ? `http://${addr}:${port}` : location.origin;
    const img = h("img", { alt: "Kod QR z adresem panelu", width: "180", height: "180" });
    loadQr(img, url).catch(() => img.replaceWith(h("div", { class: "field-hint", text: "Nie udało się wygenerować kodu" })));
    return h(
      "div",
      { class: "form-stack" },
      h("div", { class: "qr-card" }, h("div", { class: "qr-img" }, img), h("div", { class: "addr-list" }, h("div", { class: "addr" }, h("span", { text: url })), h("p", { class: "field-hint", text: "Zeskanuj aparatem telefonu (ta sama sieć Wi-Fi). Potem dodaj stronę do ekranu głównego." })))
    );
  };

  openWizard({
    title: "Witaj!",
    subtitle: "Kilka kroków i gotowe",
    icon: "hand",
    size: "lg",
    finishText: "Zaczynamy",
    finishIcon: "rocket",
    steps: [
      { id: "hi", title: "Start", render: stepWelcome },
      { id: "name", title: "Nazwa", render: stepName, validate: () => (draft.name.trim() ? true : "Podaj nazwę panelu") },
      {
        id: "pin",
        title: "PIN",
        render: stepPin,
        validate: () => {
          if (!draft.pin && !draft.pin2) return true;
          if (!/^\d{4,12}$/.test(draft.pin)) return "PIN musi mieć od 4 do 12 cyfr";
          return draft.pin === draft.pin2 ? true : "PIN-y się różnią";
        },
      },
      { id: "widgets", title: "Widżety", render: stepWidgets },
      { id: "phone", title: "Telefon", render: stepPhone },
    ],
    onFinish: async () => {
      if (draft.pin) {
        await api("/pin", { method: "POST", body: { pin: draft.pin } });
        setPin(draft.pin);
        state.config.settings.pinSet = true;
      }
      state.config.settings.name = draft.name.trim().slice(0, 40);
      state.config.settings.onboarded = true;
      if (first && draft.widgets.length) {
        const add = WIDGETS.filter((w) => draft.widgets.includes(w.value) && !present.has(w.value)).map((w) => ({ id: uid("b"), label: "", color: w.color, size: w.size, action: { type: "widget", widget: w.value } }));
        first.buttons.unshift(...add);
      }
      saveConfig({ now: true });
      emit("config", { source: "onboarding" });
      emit("panel-name");
      if (!state.prefs.tourDone) {
        setTimeout(() => maybeTour(), 520);
        return true;
      }
      setTimeout(() => confetti(), 200);
      toast("Gotowe! Miłego klikania", { type: "ok", icon: "party-popper", detail: "Przytrzymaj kafelek, aby go edytować." });
      return true;
    },
    onClose: (done) => {
      if (!done && !state.config.settings.onboarded) {
        state.config.settings.onboarded = true;
        saveConfig();
      }
    },
  });
}
