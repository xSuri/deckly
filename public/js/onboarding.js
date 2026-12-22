import { h, icon, uid, animate, EASE } from "./utils.js";
import { state, pages, emit } from "./state.js";
import { saveConfig } from "./api.js";
import { openWizard } from "./ui/wizard.js";
import { createMultiSelect } from "./ui/multiselect.js";
import { confetti } from "./ui/effects.js";
import { toast } from "./ui/toast.js";
import { LIMITS, WIDGETS } from "./action-types.js";
import { maybeTour } from "./tour.js";
import { loadQr, devicesSection, phoneArrived } from "./connect.js";
import { firewallText } from "./settings-system.js";
import { hasPin, pinInput, savePin } from "./pin-form.js";
import { langChoice } from "./lang-choice.js";
import { tr, forms, trx } from "./i18n.js";

function logo() {
  return h("div", { class: "logo", "aria-hidden": "true" }, h("i"), h("i"), h("i"), h("i"));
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
      langChoice(),
      h("div", { class: "onb-hero" }, h("div", { class: "onb-art", "aria-hidden": "true" }, h("img", { src: "/img/onboarding.jpg", alt: "", decoding: "async" })), logo(), h("h2", {}, ...trx("Twój {0}", h("span", { class: "grad-text", text: "Deckly" }))), h("p", { text: tr("Steruj komputerem z telefonu lub tabletu: muzyka, głośność, aplikacje, skróty, presety i automatyzacje. Wszystko w Twojej sieci, bez chmury.") })),
      h(
        "div",
        { class: "feature-list" },
        [["zap", tr("Akcje w ułamku sekundy")], ["disc-3", tr("Teraz odtwarzane z okładką")], ["workflow", tr("Presety i automatyzacje")], ["shield-check", tr("PIN i ochrona sieci")]].map(([i, t]) => h("div", { class: "feature" }, icon(i), h("span", { text: t })))
      )
    );

  const stepName = () => {
    const input = h("input", { class: "input", type: "text", maxlength: String(LIMITS.panelName), autocomplete: "off", value: draft.name, placeholder: tr("Np. Komputer w salonie") });
    input.addEventListener("input", () => (draft.name = input.value));
    return h(
      "div",
      { class: "form-stack" },
      h("div", { class: "field" }, h("label", { class: "field-label", text: tr("Nazwa panelu") }), input, h("p", { class: "field-hint", text: tr("Przyda się, jeśli sterujesz kilkoma komputerami.") }))
    );
  };

  const stepPin = () => {
    const mk = (key, label) => pinInput(label, (value) => (draft[key] = value));
    return h(
      "div",
      { class: "form-stack" },
      h("div", { class: "note warn" }, icon("shield-alert"), h("span", { text: tr("Bez PIN-u Deckly działa tylko na tym komputerze. Ustaw PIN (4-12 cyfr), żeby sterować nim z telefonu albo tabletu.") })),
      h("div", { class: "pin-setup" }, mk("pin", "PIN"), mk("pin2", tr("Powtórz PIN"))),
      h("p", { class: "field-hint center", text: tr("Możesz zostawić puste i ustawić później w Ustawieniach.") })
    );
  };

  const stepWidgets = () => {
    const ms = createMultiSelect({
      label: tr("Widżety"),
      placeholder: tr("Bez widżetów"),
      values: draft.widgets,
      unit: forms("widżet", "widżety", "widżetów"),
      options: WIDGETS.map((w) => ({ value: w.value, label: w.label, desc: present.has(w.value) ? tr("Już jest na panelu") : w.desc, icon: w.icon, disabled: present.has(w.value) })),
      onChange: (v) => (draft.widgets = v),
    });
    return h(
      "div",
      { class: "form-stack" },
      h("div", { class: "field" }, h("span", { class: "field-label", text: tr`Dodaj na stronę „${first?.name || ""}”` }), ms.el, h("p", { class: "field-hint", text: tr("Widżety pokazują dane na żywo: muzykę z okładką, głośność, zegar i obciążenie komputera.") }))
    );
  };

  let savedPin = "";
  const keepPin = async () => {
    if (draft.pin === savedPin) return;
    await savePin(draft.pin);
    savedPin = draft.pin;
  };

  const phoneHost = h("div", { class: "form-stack" });
  let leavePhone = () => {};
  const enterPhone = async () => {
    leavePhone();
    phoneHost.replaceChildren(h("div", { class: "note" }, icon("shield"), h("span", { text: tr("Zapisuję PIN…") })));
    const pin = draft.pin;
    let view;
    try {
      await keepPin();
      view = phoneView();
    } catch (err) {
      view = [
        h("div", { class: "note warn" }, icon("shield-alert"), h("span", { text: tr`Nie udało się ustawić PIN-u. ${err.message}` })),
        h("div", {}, h("button", { class: "btn btn-soft", type: "button", onClick: enterPhone }, icon("rotate-ccw"), tr("Spróbuj ponownie"))),
      ];
    }
    if (pin !== draft.pin) return;
    phoneHost.replaceChildren(...view);
    animate(phoneHost, [{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: EASE.out });
  };

  const phoneView = () => {
    leavePhone = () => {};
    if (!hasPin()) {
      return [h("div", { class: "note" }, icon("smartphone"), h("span", { text: tr("Telefon połączysz później: kliknij logo w rogu panelu, ustaw PIN i zeskanuj kod.") }))];
    }
    const port = state.info?.port || location.port;
    const addr = (state.info?.addresses || [])[0];
    const url = addr ? `http://${addr}:${port}` : location.origin;
    const img = h("img", { alt: tr("Kod QR z adresem panelu"), width: "180", height: "180" });
    loadQr(img, url).catch(() => img.replaceWith(h("div", { class: "field-hint", text: tr("Nie udało się wygenerować kodu") })));
    const qr = h("div", { class: "qr-img" }, img);
    const devices = devicesSection((d) => phoneArrived(qr, d));
    leavePhone = devices.off;
    return [h("div", { class: "qr-card" }, qr, h("div", { class: "addr-list" }, h("div", { class: "addr" }, h("span", { text: url })), h("p", { class: "field-hint", text: tr("Zeskanuj aparatem telefonu (ta sama sieć Wi-Fi). Potem dodaj stronę do ekranu głównego.") }))), devices.el, h("p", { class: "field-hint cn-hint", text: firewallText() })];
  };

  openWizard({
    title: tr("Witaj!"),
    subtitle: tr("Kilka kroków i gotowe"),
    icon: "hand",
    size: "lg",
    finishText: tr("Zaczynamy"),
    finishIcon: "rocket",
    steps: [
      { id: "hi", title: "Start", render: stepWelcome },
      { id: "name", title: tr("Nazwa"), render: stepName, validate: () => (draft.name.trim() ? true : tr("Podaj nazwę panelu")) },
      !hasPin() && {
        id: "pin",
        title: "PIN",
        render: stepPin,
        validate: () => {
          if (!draft.pin && !draft.pin2) return true;
          if (!/^\d{4,12}$/.test(draft.pin)) return tr("PIN musi mieć od 4 do 12 cyfr");
          return draft.pin === draft.pin2 ? true : tr("PIN-y się różnią");
        },
      },
      { id: "widgets", title: tr("Widżety"), render: stepWidgets },
      { id: "phone", title: tr("Telefon"), render: () => phoneHost, onEnter: enterPhone },
    ].filter(Boolean),
    onFinish: async () => {
      await keepPin();
      state.config.settings.name = draft.name.trim().slice(0, LIMITS.panelName);
      state.config.settings.onboarded = true;
      const target = pages()[0];
      if (target && draft.widgets.length) {
        const add = WIDGETS.filter((w) => draft.widgets.includes(w.value) && !present.has(w.value)).map((w) => ({ id: uid("b"), label: "", color: w.color, size: w.size, action: { type: "widget", widget: w.value } }));
        target.buttons.unshift(...add);
      }
      saveConfig({ now: true });
      emit("config", { source: "onboarding" });
      emit("panel-name");
      if (!state.prefs.tourDone) {
        setTimeout(() => maybeTour(), 520);
        return true;
      }
      setTimeout(() => confetti(), 200);
      toast(tr("Gotowe! Miłego klikania"), { type: "ok", icon: "party-popper", detail: tr("Przytrzymaj kafelek, aby go edytować.") });
      return true;
    },
    onClose: (done) => {
      leavePhone();
      if (!done && !state.config.settings.onboarded) {
        state.config.settings.onboarded = true;
        saveConfig();
      }
    },
  });
}
