import { h, icon, haptic, copyText } from "./utils.js";
import { api } from "./api.js";
import { state, CLIENT_ID, DEVICE } from "./state.js";
import { toast } from "./ui/toast.js";
import { byOs, onMac } from "./platform.js";
import { tr } from "./i18n.js";

const PARTS = {
  access: { icon: "mouse-pointer-2", label: tr("Klawisze, mysz i okna"), off: tr("Zezwól Node na sterowanie: Ustawienia systemowe, Prywatność i ochrona, Dostępność. Gdy uruchamiasz Deckly z terminala, zezwól też terminalowi.") },
  media: { icon: "music", label: tr("Muzyka"), off: tr("Brakuje programu busctl z systemd, więc Deckly nie widzi odtwarzaczy.") },
  mixer: { icon: "audio-lines", label: tr("Dźwięk i mikser"), off: tr("Głośność programów, wyjście dźwięku i mikrofon wymagają programu pactl.") },
  outputs: { icon: "speaker", label: tr("Wybór wyjścia dźwięku"), off: tr("Przełączanie głośników i słuchawek wymaga programu SwitchAudioSource.") },
  keys: { icon: "keyboard", label: tr("Klawisze, tekst i mysz"), off: tr("Skróty, wpisywanie tekstu i touchpad wymagają małego programu.") },
  windows: { icon: "app-window", label: tr("Okna programów"), off: tr("Przełączanie okien i strona za programem tu nie działają.") },
  clipboard: { icon: "clipboard", label: tr("Schowek"), off: tr("Schowek wymaga małego programu.") },
  power: { icon: "gauge", label: tr("Plany zasilania"), off: tr("Zmiana planu zasilania wymaga usługi power-profiles-daemon.") },
};
const WHY = {
  old: tr("Masz za starą wersję programu ydotool. Skróty, wpisywanie tekstu i touchpad wymagają wersji 1.0 albo nowszej."),
  off: tr("Program ydotool jest zainstalowany, ale nie działa jego usługa ydotoold. Włącz ją i sprawdź ponownie."),
};

const ACCESS_PANE = "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility";

async function openAccess() {
  haptic(8);
  try {
    await api("/action", { method: "POST", body: { action: { type: "open", target: ACCESS_PANE }, quiet: true, client: CLIENT_ID, device: DEVICE } });
    toast(tr("Otwieram ustawienia na komputerze"), { type: "ok", icon: "settings" });
  } catch (err) {
    toast(tr("Nie udało się"), { type: "err", detail: err.message });
  }
}

function row(item) {
  const part = PARTS[item.id];
  if (!part) return null;
  return h(
    "li",
    { class: `sys-part${item.ok ? " is-ok" : ""}` },
    h("span", { class: "sys-part-ico", "aria-hidden": "true" }, icon(part.icon)),
    h("span", { class: "sys-part-text" }, h("b", { text: part.label }), item.ok ? null : h("small", { text: WHY[item.why] || part.off })),
    h("span", { class: "sys-part-mark", role: "img", "aria-label": item.ok ? tr("Działa") : tr("Brakuje") }, icon(item.ok ? "check" : "circle-alert"))
  );
}

export function systemSection() {
  const box = h("div", { class: "form-stack" }, h("p", { class: "field-hint", text: tr("Sprawdzam…") }));
  let before = null;
  const load = async (again) => {
    let st;
    try {
      st = await api("/system/needs");
    } catch (err) {
      if (!before) box.replaceChildren(h("p", { class: "field-hint", text: tr("Nie udało się sprawdzić tego komputera.") }));
      if (again && !err.pin) toast(tr("Nie udało się sprawdzić"), { type: "err", detail: err.message });
      return;
    }
    const ok = new Set(st.items.filter((i) => i.ok).map((i) => i.id));
    const grew = before && [...ok].some((id) => !before.has(id));
    before = ok;
    const missing = st.items.length - ok.size;
    const recheck = h("button", { class: "btn btn-soft btn-sm", type: "button", onClick: async () => {
      recheck.disabled = true;
      await load(true);
      recheck.disabled = false;
    } }, icon("refresh-cw"), tr("Sprawdź ponownie"));
    const reload = h("button", { class: "btn btn-primary btn-sm", type: "button", onClick: () => location.reload() }, icon("refresh-cw"), tr("Odśwież panel"));
    const copy = h("button", { class: "btn btn-soft btn-sm", type: "button", onClick: async () => {
      const done = await copyText(st.command);
      toast(done ? tr("Skopiowano polecenie") : tr("Nie udało się skopiować"), { type: done ? "ok" : "err", icon: "copy" });
    } }, icon("copy"), tr("Kopiuj"));
    const access = onMac && !ok.has("access") ? h("button", { class: "btn btn-soft btn-sm", type: "button", onClick: openAccess }, icon("settings"), tr("Otwórz ustawienia na komputerze")) : null;
    box.replaceChildren(
      ...[
        h("ul", { class: "sys-parts" }, st.items.map(row).filter(Boolean)),
        st.command && missing
          ? h("div", { class: "field" }, h("span", { class: "field-label", text: tr("Zainstaluj brakujące programy") }), h("div", { class: "sys-cmd" }, h("code", { text: st.command }), copy), h("p", { class: "field-hint", text: tr("Wklej to polecenie w terminalu na komputerze, a potem sprawdź ponownie.") }))
          : null,
        missing ? null : h("p", { class: "field-hint", text: tr("Wszystko, co Deckly tu potrafi, jest gotowe.") }),
        h("div", { class: "app-ctl-btns" }, ...[access, grew ? reload : null, recheck].filter(Boolean)),
        h("div", { class: "note" }, icon("info"), h("span", { text: byOs({ macos: tr("Na macOS nie ma miksera programów, sterowania wentylatorami ani ikony przy zegarze. Reszta działa jak na Windows."), other: tr("Na Linuksie nie ma sterowania wentylatorami ani ikony i parametrów przy zegarze. Reszta działa jak na Windows.") }) })),
      ].filter(Boolean)
    );
  };
  load(false);
  return box;
}

export const firewallText = () =>
  byOs({
    windows: tr("Telefon się nie łączy? Zezwól Node.js w Zaporze Windows dla sieci prywatnych. Panel działa tylko w Twojej sieci domowej."),
    macos: tr("Telefon się nie łączy? Zezwól Node na połączenia przychodzące w zaporze macOS. Panel działa tylko w Twojej sieci domowej."),
    other: tr`Telefon się nie łączy? Zezwól w zaporze tego komputera na port ${state.info?.port || 7788}. Panel działa tylko w Twojej sieci domowej.`,
  });
