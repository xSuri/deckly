import { h, icon, animate, EASE, debounce, haptic, isNarrow, stretchMove, plural, reduceMotion } from "./utils.js";
import { sortable, settle } from "./ui/reorder.js";
import { state, setPref, setPin, pages, emit, on, isGuest, DEVICE } from "./state.js";
import { api, flushPendingSave } from "./api.js";
import { openDialog, confirmDialog } from "./ui/dialog.js";
import { toast } from "./ui/toast.js";
import { createSegmented, createSwatches, createChips, toggleRow } from "./ui/controls.js";
import { setSetting, movePage, setAppIcons } from "./mutations.js";
import { openPageDialog, openNewPageDialog } from "./editor.js";
import { suggestAppIcons } from "./apps.js";
import { appIconEl } from "./app-icons.js";
import { openTour } from "./tour.js";
import { tabSmarthome } from "./smarthome.js";
import { pageIconName } from "./glyphs.js";
import { qrBlock, openConnect } from "./connect.js";
import { pushTab } from "./push.js";
import { widgetTab } from "./lockwidget.js";
import { computerTab, prefetchComputer } from "./settings-computer.js";
import { supportTab, projectLinks } from "./support.js";
import { devicesBlock } from "./device-editor.js";
import { LIMITS } from "./action-types.js";
import { langChoice } from "./lang-choice.js";
import { tr } from "./i18n.js";
import { can, offers, onWindows } from "./platform.js";
import { firewallText } from "./settings-system.js";

let settingsDlg = null;

const ACCENTS = [
  { value: "aurora", label: tr("Zorza"), c1: "var(--cyan)", c2: "var(--violet)" },
  { value: "sunset", label: tr("Zachód"), c1: "var(--gold)", c2: "var(--rose)" },
  { value: "mint", label: tr("Mięta"), c1: "var(--green)", c2: "var(--cyan)" },
  { value: "orchid", label: tr("Orchidea"), c1: "var(--pink)", c2: "var(--violet)" },
  { value: "ocean", label: tr("Ocean"), c1: "var(--blue)", c2: "var(--cyan)" },
  { value: "mono", label: tr("Grafit"), c1: "#e2e8f0", c2: "#64748b" },
];

const section = (title, desc, ...children) =>
  h("section", { class: "set-section" }, h("div", { class: "set-head" }, h("h3", { class: "section-title", text: title }), desc ? h("p", { class: "field-hint", text: desc }) : null), ...children);

function afterSettings(fn) {
  const d = settingsDlg;
  if (!d) return fn();
  d.close();
  d.closed.then(() => fn());
}

export function lookSections({ get = (k) => state.prefs[k], set = setPref, here = true, kind = DEVICE, editor = false } = {}) {
  const theme = createSegmented({
    full: true,
    label: tr("Motyw"),
    value: get("theme"),
    options: [
      { value: "dark", label: tr("Ciemny"), icon: "moon" },
      { value: "light", label: tr("Jasny"), icon: "sun" },
      { value: "auto", label: tr("Systemowy"), icon: "monitor" },
    ],
    onChange: (v) => set("theme", v),
  });
  const accent = createSwatches({ colors: ACCENTS, gradient: true, value: get("accent"), label: tr("Akcent"), onChange: (v) => set("accent", v) });
  const density = createSegmented({
    full: true,
    label: tr("Rozmiar kafelków"),
    value: get("density"),
    options: [
      { value: "compact", label: tr("Małe") },
      { value: "normal", label: tr("Średnie") },
      { value: "large", label: tr("Duże") },
    ],
    onChange: (v) => set("density", v),
  });
  const t = (key, title, desc, iconName, extra) =>
    toggleRow({
      title,
      desc,
      iconName,
      checked: key === "motion" ? get("motion") === "reduced" : Boolean(state.prefs[key]),
      onChange: (v) => {
        set(key, key === "motion" ? (v ? "reduced" : "full") : v);
        if (here) extra?.(v);
      },
    }).el;
  const cols = createSegmented({
    full: true,
    label: tr("Kolumny"),
    value: String(get("cols") || 0),
    options: [
      { value: "0", label: tr("Auto") },
      { value: "4", label: "4" },
      { value: "6", label: "6" },
      { value: "8", label: "8" },
      { value: "10", label: "10" },
      { value: "12", label: "12" },
    ],
    onChange: (v) => set("cols", Number(v)),
  });
  const iconStyle = createSegmented({
    full: true,
    label: tr("Wygląd ikon"),
    value: get("iconStyle") || "neon",
    options: [
      { value: "neon", label: "Neon", icon: "lightbulb" },
      { value: "plate", label: tr("Płytki"), icon: "square" },
      { value: "glyph", label: tr("Symbole"), icon: "circle-dot" },
    ],
    onChange: (v) => set("iconStyle", v),
  });
  const idle = createSegmented({
    full: true,
    label: tr("Odtwarzacz przy bezczynności"),
    value: String(get("playerIdle") || 0),
    options: [
      { value: "0", label: tr("Nigdy") },
      { value: "60", label: tr("1 min") },
      { value: "120", label: tr("2 min") },
      { value: "300", label: tr("5 min") },
    ],
    onChange: (v) => set("playerIdle", Number(v)),
  });
  const rest = createSegmented({
    full: true,
    label: tr("Ekran spoczynku"),
    value: String(get("restIdle") || 0),
    options: [
      { value: "0", label: tr("Nigdy") },
      { value: "60", label: tr("1 min") },
      { value: "120", label: tr("2 min") },
      { value: "300", label: tr("5 min") },
      { value: "600", label: tr("10 min") },
    ],
    onChange: (v) => set("restIdle", Number(v)),
  });
  const restNow = here ? h("button", { class: "btn btn-soft", type: "button", onClick: () => {
    afterSettings(() => import("./rest.js").then((m) => m.openRest()));
  } }, icon("moon"), tr("Pokaż teraz")) : null;
  const unify = here && !isGuest() ? h("button", { class: "btn btn-soft", type: "button", onClick: () => unifyIcons() }, icon("app-window"), tr("Użyj prawdziwych ikon aplikacji")) : null;
  const touch = kind !== "desktop";
  return [
    section(tr("Motyw"), here && !editor ? tr("Dotyczy tylko tego urządzenia. Telefon i tablet ustawisz też z komputera, w sekcji Urządzenia.") : "", theme.el),
    section(tr("Akcent"), "", accent.el),
    section(tr("Kafelki"), "", density.el, t("labels", tr("Podpisy na kafelkach"), tr("Wyłącz, jeśli wolisz same ikony"), "type")),
    section(
      tr("Siatka"),
      tr("Auto dobiera liczbę kolumn do szerokości ekranu. Stała liczba przydaje się, gdy chcesz ułożyć panel jak planszę."),
      cols.el,
      t("fit", tr("Większe kafelki, gdy jest ich mało"), tr("Strona z kilkoma przyciskami wypełnia ekran większymi kafelkami. Działa przy kolumnach Auto."), "maximize-2")
    ),
    isGuest() || !here || editor
      ? null
      : section(
          tr("Strony"),
          "",
          t("autoPage", tr("Strona podąża za programem"), tr("Gdy na komputerze przejdziesz do programu przypisanego stronie (w oknie edycji strony), panel sam ją pokaże, a potem wróci"), "focus")
        ),
    section(tr("Ikony"), tr("Spójne ikony: neonowa płytka, kolorowa płytka albo sam symbol. Przyciski uruchamiające aplikacje mogą mieć jej prawdziwą ikonę z komputera."), iconStyle.el, unify),
    section(tr("Odtwarzacz"), tr("Gdy gra muzyka, a nikt nie dotyka panelu, pokaż odtwarzacz na pełnym ekranie (zamknie się sam po zatrzymaniu muzyki)."), idle.el),
    section(tr("Ekran spoczynku"), tr("Tablet na biurku: po chwili bez dotyku duży zegar, najbliższa automatyzacja, minutniki i co gra. Treść powoli się przesuwa, żeby ekran się nie wypalał. Gdy gra muzyka, pierwszeństwo ma odtwarzacz."), rest.el, restNow ? h("div", {}, restNow) : null),
    isGuest() && here
      ? null
      : section(
          tr("Dodatki"),
          "",
          kind === "desktop" ? null : t("strip", tr("Pasek pracy"), tr("Na telefonie nad tytułem strony: limity, sesje i obciążenie komputera"), "bot"),
          t("miniFloat", tr("Pływający miniodtwarzacz"), tr("Gdy gra muzyka, mały odtwarzacz nad dokiem (telefon, tablet i wąskie okno)"), "music")
        ),
    section(
      tr("Odczucia"),
      "",
      t("bgImage", tr("Obraz w tle"), tr("Ciemne szkło z turkusową i fioletową poświatą pod kafelkami (ciemny motyw, kolory Zorza, Ocean i Orchidea)"), "image"),
      t("artColor", tr("Kolory z okładki"), tr("Tło panelu przyjmuje kolory okładki grającego utworu"), "palette"),
      touch ? t("holdConfirm", tr("Przytrzymaj, aby potwierdzić"), tr("Na ekranie dotykowym przyciski z potwierdzeniem wykonują się po przytrzymaniu, bez okna „Na pewno?”"), "hand") : null,
      touch ? t("haptics", tr("Wibracje"), tr("Krótka wibracja po naciśnięciu (telefony z Androidem)"), "vibrate", (v) => v && haptic(20)) : null,
      t("sounds", tr("Dźwięki"), tr("Ciche kliknięcie i potwierdzenie"), "volume-2"),
      t("motion", tr("Ograniczony ruch"), tr("Mniej animacji (system też może to wymusić)"), "eye-off"),
      touch ? t("wakeLock", tr("Nie wygaszaj ekranu"), tr("Ekran tabletu zostaje włączony, gdy panel jest otwarty (wymaga HTTPS albo localhost)"), "sun", () => emit("wake-lock")) : null
    ),
  ];
}

async function unifyIcons() {
  let list;
  try {
    list = await suggestAppIcons();
  } catch (err) {
    toast(tr("Nie udało się wczytać listy aplikacji"), { type: "err", detail: err.message });
    return;
  }
  if (!list.length) {
    toast(tr("Wszystkie przyciski aplikacji mają już prawdziwe ikony"), { type: "info", icon: "check" });
    return;
  }
  const chosen = new Set(list.map((x) => x.button.id));
  const rows = list.map(({ button, app, page }) => {
    const row = h(
      "button",
      { class: "list-item unify-item is-on", type: "button", role: "checkbox", "aria-checked": "true" },
      appIconEl({ app: app.id }, { size: 48, className: "li-app" }),
      h("span", { class: "li-text" }, h("span", { class: "li-title", text: button.label || app.name }), h("span", { class: "li-sub", text: `${page.name} · ${app.name}` })),
      h("span", { class: "unify-check", "aria-hidden": "true" }, icon("check"))
    );
    row.addEventListener("click", () => {
      const on = !chosen.has(button.id);
      if (on) chosen.add(button.id);
      else chosen.delete(button.id);
      row.classList.toggle("is-on", on);
      row.setAttribute("aria-checked", String(on));
    });
    return row;
  });
  const dlg = openDialog({
    title: tr("Prawdziwe ikony aplikacji"),
    subtitle: tr("Znalezione przyciski, które uruchamiają aplikacje z komputera"),
    icon: "app-window",
    size: "md",
    body: h("div", { class: "list" }, rows),
    footer: (ctrl) => [
      h("button", { class: "btn btn-ghost", type: "button", onClick: () => ctrl.close() }, tr("Anuluj")),
      h("span", { class: "spacer" }),
      h("button", { class: "btn btn-primary", type: "button", onClick: () => {
        const picked = list.filter((x) => chosen.has(x.button.id)).map((x) => ({ id: x.button.id, appIcon: x.app.id }));
        ctrl.close();
        if (!picked.length) return;
        const undo = setAppIcons(picked);
        toast(tr`Zmieniono ikony: ${picked.length}`, { type: "ok", icon: "app-window", action: { label: tr("Cofnij"), onClick: undo } });
      } }, icon("check"), tr("Zastosuj")),
    ],
  });
  return dlg;
}

let panelOff = null;

function tabPanel() {
  const name = h("input", { class: "input", type: "text", maxlength: String(LIMITS.panelName), autocomplete: "off", value: state.config.settings.name || "", placeholder: "Deckly" });
  const saveName = debounce(() => {
    setSetting("name", name.value.trim() || "Deckly");
    emit("panel-name");
  }, 500);
  name.addEventListener("input", saveName);

  const list = h("div", { class: "list pages-list" });
  const paint = () => {
    const ps = pages();
    list.replaceChildren(
      ...ps.map((p, i) =>
        h(
          "div",
          { class: "list-item", dataset: { page: p.id } },
          h("span", { class: "drag-handle li-grip", "aria-hidden": "true", "data-tip": tr("Przeciągnij, aby zmienić kolejność") }, icon("grip-vertical")),
          h("span", { class: "li-icon" }, icon(pageIconName(p))),
          h("span", { class: "li-text" }, h("span", { class: "li-title", text: p.name }), h("span", { class: "li-sub", text: `${p.buttons.length} ${plural(p.buttons.length, "przycisk", "przyciski", "przycisków")}` })),
          h(
            "span",
            { class: "step-tools" },
            h("button", { class: "icon-btn plain sm", type: "button", "aria-label": tr("Wyżej"), disabled: i === 0, onClick: () => { movePage(i, i - 1); paint(); } }, icon("chevron-up")),
            h("button", { class: "icon-btn plain sm", type: "button", "aria-label": tr("Niżej"), disabled: i === ps.length - 1, onClick: () => { movePage(i, i + 1); paint(); } }, icon("chevron-down")),
            h("button", { class: "icon-btn plain sm", type: "button", "aria-label": tr`Edytuj stronę ${p.name}`, onClick: () => openPageDialog(p.id) }, icon("pencil"))
          )
        )
      )
    );
  };
  paint();
  sortable(list, {
    item: ".list-item",
    axis: "y",
    handle: ".li-grip",
    onMove: (from, to, dropRect) => {
      const id = pages()[from]?.id;
      movePage(from, to);
      haptic(10);
      settle(list.querySelector(`.list-item[data-page="${CSS.escape(id)}"]`), dropRect);
    },
  });
  panelOff?.();
  panelOff = on("config", () => list.isConnected && paint());
  return [
    section(tr("Język"), tr("Jeden język dla całego Deckly: panelu na wszystkich urządzeniach, powiadomień i menu ikony. Auto bierze język systemu."), langChoice()),
    section(tr("Nazwa panelu"), tr("Widoczna w nagłówku na wszystkich urządzeniach."), name),
    section(tr("Strony"), tr("Kolejność stron w zakładkach. Przeciągnij stronę za uchwyt albo użyj strzałek."), list, h("button", { class: "btn btn-soft", type: "button", onClick: () => openNewPageDialog() }, icon("plus"), tr("Nowa strona"))),
  ];
}

function tabSecurity() {
  const pinSet = Boolean(state.config.settings.pinSet);
  const p1 = h("input", { class: "input pin-input", type: "password", inputmode: "numeric", pattern: "[0-9]*", maxlength: "12", autocomplete: "new-password", placeholder: "••••", "aria-label": tr("Nowy PIN") });
  const p2 = h("input", { class: "input pin-input", type: "password", inputmode: "numeric", pattern: "[0-9]*", maxlength: "12", autocomplete: "new-password", placeholder: "••••", "aria-label": tr("Powtórz PIN") });
  for (const el of [p1, p2]) el.addEventListener("input", () => (el.value = el.value.replace(/\D/g, "")));
  const save = h("button", { class: "btn btn-primary", type: "button" }, icon("shield-check"), pinSet ? tr("Zmień PIN") : tr("Ustaw PIN"));
  save.addEventListener("click", async () => {
    if (!/^\d{4,12}$/.test(p1.value)) return toast(tr("PIN musi mieć od 4 do 12 cyfr"), { type: "err" });
    if (p1.value !== p2.value) {
      animate(p2, [{ transform: "translateX(-6px)" }, { transform: "translateX(5px)" }, { transform: "none" }], { duration: 280 });
      return toast(tr("PIN-y się różnią"), { type: "err" });
    }
    save.classList.add("is-loading");
    try {
      await api("/pin", { method: "POST", body: { pin: p1.value } });
      setPin(p1.value);
      state.config.settings.pinSet = true;
      toast(tr("PIN ustawiony"), { type: "ok", icon: "shield-check", detail: tr("Inne urządzenia poproszą o PIN przy następnym połączeniu.") });
      p1.value = p2.value = "";
      emit("settings-tab", "security");
    } catch (err) {
      toast(tr("Nie udało się ustawić PIN-u"), { type: "err", detail: err.message });
    } finally {
      save.classList.remove("is-loading");
    }
  });
  const remove = pinSet
    ? h("button", {
        class: "btn btn-ghost danger",
        type: "button",
        onClick: async () => {
          const ok = await confirmDialog({ title: tr("Usunąć PIN?"), message: tr("Każdy w Twojej sieci Wi-Fi będzie mógł sterować komputerem."), confirmText: tr("Usuń PIN"), danger: true });
          if (!ok) return;
          try {
            await api("/pin", { method: "POST", body: { pin: "" } });
            setPin("");
            state.config.settings.pinSet = false;
            toast(tr("PIN usunięty"), { type: "info", icon: "lock-open" });
            emit("settings-tab", "security");
          } catch (err) {
            toast(tr("Nie udało się"), { type: "err", detail: err.message });
          }
        },
      }, icon("lock-open"), tr("Usuń PIN"))
    : null;

  return [
    h(
      "div",
      { class: `note ${pinSet ? "" : "warn"}` },
      icon(pinSet ? "shield-check" : "shield-alert"),
      h("div", {}, h("b", { text: pinSet ? tr("PIN jest ustawiony.") : tr("Panel nie ma PIN-u.") }), " ", pinSet ? tr("Nowe urządzenia muszą go podać, a po 5 błędnych próbach urządzenie musi chwilę odczekać.") : tr("Każdy w tej samej sieci może uruchamiać akcje na komputerze. Ustaw PIN, zwłaszcza jeśli masz polecenia albo wyłączanie komputera."))
    ),
    section("PIN", tr("Od 4 do 12 cyfr. To urządzenie zapamięta go samo."), h("div", { class: "pin-setup" }, p1, p2, h("div", { class: "btn-row" }, remove, save))),
    guestSection(pinSet),
    section(
      tr("Ochrona sieci"),
      "",
      h("ul", { class: "check-list" },
        h("li", {}, icon("check"), tr("Panel działa tylko w Twojej sieci domowej, nie udostępniaj go w internecie.")),
        h("li", {}, icon("check"), tr("Obce strony internetowe nie mogą wysyłać poleceń do panelu.")),
        h("li", {}, icon("check"), tr("Polecenia są przekazywane bezpiecznie, nikt nie dopisze do nich niczego po drodze.")))
    ),
  ];
}

function guestSection(pinSet) {
  if (!pinSet) {
    return section(tr("Tryb gościa"), "", h("div", { class: "note" }, icon("user"), h("span", { text: tr("Najpierw ustaw PIN administratora. Potem możesz dać domownikom lub gościom osobny PIN: zobaczą tylko wybrane strony i nie zmienią układu.") })));
  }
  const g = state.config.settings.guest || null;
  let chosen = g?.pages?.length ? [...g.pages] : pages()[0] ? [pages()[0].id] : [];
  const pin = h("input", { class: "input pin-input", type: "password", inputmode: "numeric", pattern: "[0-9]*", maxlength: "12", autocomplete: "new-password", placeholder: g ? tr("Bez zmian") : "••••", "aria-label": tr("PIN gościa") });
  pin.addEventListener("input", () => (pin.value = pin.value.replace(/\D/g, "")));
  const chips = createChips({
    label: tr("Strony widoczne dla gościa"),
    values: chosen,
    options: pages().map((p) => ({ value: p.id, label: p.name, icon: pageIconName(p) })),
    onChange: (v) => (chosen = v),
  });
  const save = h("button", { class: "btn btn-primary", type: "button" }, icon("users"), g ? tr("Zapisz") : tr("Włącz tryb gościa"));
  save.addEventListener("click", async () => {
    if (pin.value && !/^\d{4,12}$/.test(pin.value)) return toast(tr("PIN gościa musi mieć od 4 do 12 cyfr"), { type: "err" });
    if (!g && !pin.value) {
      pin.focus();
      return toast(tr("Podaj PIN gościa"), { type: "err" });
    }
    if (!chosen.length) return toast(tr("Wybierz co najmniej jedną stronę"), { type: "err" });
    save.classList.add("is-loading");
    try {
      const res = await api("/guest", { method: "POST", body: { pin: pin.value || undefined, pages: chosen } });
      state.config.settings.guest = res.guest;
      toast(g ? tr("Zapisano tryb gościa") : tr("Tryb gościa włączony"), { type: "ok", icon: "users", detail: tr`Gość widzi: ${chosen.length} ${plural(chosen.length, "stronę", "strony", "stron")}. Wpisuje swój PIN zamiast Twojego.` });
      emit("settings-tab", "security");
    } catch (err) {
      toast(tr("Nie udało się zapisać"), { type: "err", detail: err.message });
    } finally {
      save.classList.remove("is-loading");
    }
  });
  const off = g
    ? h("button", { class: "btn btn-ghost danger", type: "button", onClick: async () => {
        const ok = await confirmDialog({ title: tr("Wyłączyć tryb gościa?"), message: tr("PIN gościa przestanie działać, a otwarte panele gości się rozłączą."), confirmText: tr("Wyłącz"), danger: true, iconName: "log-out" });
        if (!ok) return;
        try {
          await api("/guest", { method: "POST", body: { remove: true } });
          delete state.config.settings.guest;
          toast(tr("Tryb gościa wyłączony"), { type: "info", icon: "log-out" });
          emit("settings-tab", "security");
        } catch (err) {
          toast(tr("Nie udało się"), { type: "err", detail: err.message });
        }
      } }, icon("log-out"), tr("Wyłącz"))
    : null;
  return section(
    tr("Tryb gościa"),
    g ? tr("Włączony. Gość uruchamia przyciski tylko ze swoich stron, steruje muzyką i głośnością. Nie widzi historii, monitora ani ustawień i nie edytuje panelu.") : tr("Osobny PIN dla domowników lub gości: tylko wybrane strony, bez edycji, historii, monitora i narzędzi."),
    h("div", { class: "field" }, h("span", { class: "field-label", text: tr("Strony gościa") }), chips.el),
    h("div", { class: "field" }, h("span", { class: "field-label", text: g ? tr("Nowy PIN gościa (opcjonalnie)") : tr("PIN gościa") }), h("div", { class: "pin-setup" }, pin, h("div", { class: "btn-row" }, off, save)))
  );
}

function detectPlatform() {
  const ua = navigator.userAgent;
  const iPadOS = navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  if (/iPhone|iPad|iPod/.test(ua) || iPadOS) return "ios";
  if (/Android/.test(ua)) return "android";
  return "pc";
}

const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

function installGuide() {
  const host = h("div", { class: "install-steps" });
  const STEPS = {
    ios: [
      [tr("Otwórz adres panelu w Safari (na iPhonie i iPadzie musi to być Safari)."), "globe"],
      [tr("Stuknij Udostępnij, czyli kwadrat ze strzałką w górę (na iPadzie u góry, na iPhonie na dole)."), "share-2"],
      [tr("Wybierz Do ekranu głównego i potwierdź Dodaj."), "plus"],
      [tr("Otwieraj panel ikoną z ekranu głównego. Działa wtedy na pełnym ekranie, bez paska Safari."), "smartphone"],
    ],
    android: [
      [tr("Otwórz adres panelu w Chrome."), "globe"],
      [tr("Stuknij menu ⋮ w prawym górnym rogu i wybierz Dodaj do ekranu głównego."), "ellipsis-vertical"],
      [tr("Potwierdź Dodaj. Ikona panelu pojawi się na ekranie głównym."), "plus"],
      [tr("W panelu stuknij Pełny ekran (ikona w górnym pasku), żeby ukryć pasek przeglądarki."), "maximize"],
    ],
    pc: [
      [tr("W Chrome lub Edge kliknij ikonę Zainstaluj na końcu paska adresu (albo przycisk poniżej)."), "download"],
      [tr("Panel otworzy się w osobnym oknie, bez kart i paska adresu, jak zwykła aplikacja."), "app-window"],
      [onWindows ? tr("Na komputerze z panelem możesz też dodać skrót na pulpicie i autostart (niżej).") : tr("Na komputerze z panelem możesz też włączyć autostart (niżej)."), "monitor"],
    ],
  };
  const tips = {
    ios: tr("Tablet jako stały panel: Ustawienia > Ekran i jasność > Autoblokada: Nigdy (albo Dostęp nadzorowany, żeby zablokować tablet na panelu)."),
    android: tr("Chrome doda zwykły skrót do strony. Panel działa tak samo, tylko pełny ekran włączasz przyciskiem w panelu."),
    pc: "",
  };
  const installBtn = h("button", { class: "btn btn-primary", type: "button", hidden: true }, icon("download"), tr("Zainstaluj panel jako aplikację"));
  installBtn.addEventListener("click", async () => {
    const ev = state.installPrompt;
    if (!ev) return;
    ev.prompt();
    const { outcome } = await ev.userChoice.catch(() => ({}));
    if (outcome === "accepted") state.installPrompt = null;
    installBtn.hidden = !state.installPrompt;
  });
  const paint = (pf) => {
    host.replaceChildren(
      ...[
        h("ol", { class: "install-list" }, STEPS[pf].map(([text, ic], i) => h("li", {}, h("span", { class: "install-num", text: String(i + 1) }), h("span", { class: "install-ico", "aria-hidden": "true" }, icon(ic)), h("span", { text })))),
        pf === "pc" ? installBtn : null,
        tips[pf] ? h("div", { class: "note" }, icon("lightbulb"), h("span", { text: tips[pf] })) : null,
      ].filter(Boolean)
    );
    installBtn.hidden = !state.installPrompt;
  };
  const pf = detectPlatform();
  const seg = createSegmented({
    full: true,
    label: tr("Urządzenie"),
    value: pf,
    options: [
      { value: "ios", label: "iPhone / iPad", icon: "tablet" },
      { value: "android", label: "Android", icon: "smartphone" },
      { value: "pc", label: tr("Komputer"), icon: "laptop" },
    ],
    onChange: paint,
  });
  paint(pf);
  const off = on("install-available", () => {
    if (!host.isConnected) return off();
    installBtn.hidden = !state.installPrompt;
  });
  return [seg.el, host];
}

function startupSection() {
  const body = h("div", { class: "form-stack" }, h("p", { class: "field-hint", text: tr("Sprawdzam…") }));
  (async () => {
    let st;
    try {
      st = await api("/system/startup");
    } catch {
      body.replaceChildren(h("p", { class: "field-hint", text: tr("Nie udało się sprawdzić ustawień uruchamiania.") }));
      return;
    }
    if (!st.local) {
      body.replaceChildren(h("div", { class: "note" }, icon("monitor"), h("span", { text: can("tray") ? tr`Autostart, skróty i zamykanie ustawisz na komputerze z panelem: kliknij ikonę Deckly w zasobniku albo otwórz tam http://localhost:${state.info?.port || 7788}.` : tr`Autostart i zamykanie ustawisz na komputerze z panelem: otwórz tam http://localhost:${state.info?.port || 7788}.` })));
      return;
    }
    const MSG = {
      autostart: (on) => (on ? onWindows ? tr("Deckly uruchomi się razem z Windows") : tr("Deckly uruchomi się razem z komputerem") : tr("Autostart wyłączony")),
      desktop: (on) => (on ? tr("Dodano skrót na pulpicie") : tr("Usunięto skrót z pulpitu")),
      startmenu: (on) => (onWindows ? (on ? tr("Deckly jest w menu Start") : tr("Usunięto z menu Start")) : on ? tr("Deckly jest w menu programów") : tr("Usunięto z menu programów")),
    };
    const set = async (patch, row) => {
      const [key] = Object.keys(patch);
      try {
        const res = await api("/system/startup", { method: "POST", body: patch });
        toast(MSG[key](res[key]), { type: "ok", icon: "check" });
      } catch (err) {
        toast(tr("Nie udało się zapisać"), { type: "err", detail: err.message });
        row?.set?.(!patch[key]);
      }
    };
    const auto = toggleRow({ title: onWindows ? tr("Uruchamiaj z Windows") : tr("Uruchamiaj razem z komputerem"), desc: can("tray") ? tr("Po zalogowaniu startuje w tle, z ikoną w zasobniku obok zegara") : tr("Po zalogowaniu startuje w tle"), iconName: "power", checked: st.autostart, onChange: (v) => set({ autostart: v }, auto) });
    const desk = toggleRow({ title: tr("Skrót na pulpicie"), desc: tr("Dwuklik uruchamia Deckly i otwiera okno panelu"), iconName: "monitor", checked: st.desktop, onChange: (v) => set({ desktop: v }, desk) });
    const menu = toggleRow({ title: onWindows ? tr("Skrót w menu Start") : tr("W menu programów"), desc: onWindows ? tr("Deckly w menu Start i wyszukiwarce Windows, jak zwykła aplikacja") : tr("Deckly na liście programów, jak zwykła aplikacja"), iconName: "app-window", checked: Boolean(st.startmenu), onChange: (v) => set({ startmenu: v }, menu) });
    body.replaceChildren(...[auto.el, offers("shortcuts", "desktop") && desk.el, offers("shortcuts", "startmenu") && menu.el, appControls(st)].filter(Boolean));
  })();
  return body;
}

const runText = ({ tray, managed }) => {
  if (can("tray")) return tray ? tr("Działa w tle z ikoną w zasobniku: kliknięcie ikony otwiera panel, prawy przycisk to menu.") : tr("Teraz działa w oknie konsoli. Ze skrótu albo z autostartu uruchomi się w tle, z ikoną w zasobniku.");
  return managed ? tr("Działa w tle. Panel otworzysz z menu programów albo poleceniem deckly w terminalu.") : tr("Teraz działa w oknie terminala. Z autostartu uruchomi się w tle.");
};

function appControls(st) {
  const quit = async (restart) => {
    if (!restart) {
      const ok = await confirmDialog({
        title: tr("Zamknąć Deckly?"),
        message: onWindows ? tr("Panel przestanie działać na wszystkich urządzeniach, dopóki nie uruchomisz go ponownie (skrótem albo razem z Windows).") : tr("Panel przestanie działać na wszystkich urządzeniach, dopóki nie uruchomisz go ponownie."),
        confirmText: tr("Zamknij"),
        danger: true,
        iconName: "power",
      });
      if (!ok) return;
    }
    try {
      await api("/app/quit", { method: "POST", body: { restart } });
      toast(restart ? tr("Uruchamiam ponownie. Panel połączy się sam za kilka sekund") : tr("Deckly się zamyka"), { type: "ok", icon: restart ? "refresh-cw" : "power" });
    } catch (err) {
      toast(tr("Nie udało się"), { type: "err", detail: err.message });
    }
  };
  return h(
    "div",
    { class: "app-ctl" },
    h(
      "p",
      { class: "field-hint" },
      runText(st)
    ),
    h(
      "div",
      { class: "app-ctl-btns" },
      h("button", { class: "btn btn-soft btn-sm", type: "button", onClick: () => quit(true) }, icon("refresh-cw"), tr("Uruchom ponownie")),
      h("button", { class: "btn btn-ghost btn-sm app-quit", type: "button", onClick: () => quit(false) }, icon("power"), tr("Zamknij Deckly"))
    )
  );
}

function tabDevices() {
  const block = qrBlock();
  const bigBtn = h("button", { class: "btn btn-soft btn-sm", type: "button", onClick: () => {
    afterSettings(openConnect);
  } }, icon("maximize"), tr("Duży kod i połączone urządzenia"));
  return [
    isGuest() ? null : devicesBlock(section, lookSections),
    section(tr("Otwórz na telefonie lub tablecie"), tr("Zeskanuj kod aparatem. Urządzenie musi być w tej samej sieci Wi-Fi co komputer."), h("div", { class: "qr-card" }, block.qr, block.addrs), h("div", {}, bigBtn)),
    section(standalone() ? tr("Panel działa jako aplikacja") : tr("Zainstaluj jak aplikację"), standalone() ? tr("To urządzenie ma już panel na ekranie głównym.") : tr("Ikona na ekranie głównym, pełny ekran, bez paska przeglądarki."), ...(standalone() ? [] : installGuide())),
    section(tr("Uruchamianie na komputerze"), "", startupSection()),
    h("div", { class: "note" }, icon("info"), h("span", { text: firewallText() })),
  ];
}

function tabBackup() {
  const exportBtn = h("button", { class: "btn btn-soft", type: "button" }, icon("download"), tr("Pobierz kopię"));
  exportBtn.addEventListener("click", async () => {
    try {
      const res = await fetch("/api/export", { headers: state.pin ? { "X-Pin": state.pin } : {} });
      if (!res.ok) throw new Error(tr`Błąd ${res.status}`);
      const blob = await res.blob();
      const a = h("a", { href: URL.createObjectURL(blob), download: tr`deckly-kopia-${new Date().toISOString().slice(0, 10)}.json` });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      toast(tr("Pobrano kopię"), { type: "ok", icon: "download" });
    } catch (err) {
      toast(tr("Nie udało się pobrać kopii"), { type: "err", detail: err.message });
    }
  });
  const file = h("input", { type: "file", accept: "application/json,.json", hidden: true });
  const importBtn = h("button", { class: "btn btn-soft", type: "button", onClick: () => file.click() }, icon("upload"), tr("Wczytaj z pliku"));
  file.addEventListener("change", async () => {
    const f = file.files?.[0];
    file.value = "";
    if (!f) return;
    if (f.size > 1024 * 1024) return toast(tr("Plik jest za duży (maks. 1 MB)"), { type: "err" });
    let data;
    try {
      data = JSON.parse(await f.text());
    } catch {
      return toast(tr("Ten plik nie wygląda na kopię ustawień panelu"), { type: "err" });
    }
    if (!Array.isArray(data.pages) || !data.pages.length) return toast(tr("W pliku nie ma stron z przyciskami"), { type: "err" });
    const nb = data.pages.reduce((n, p) => n + (p.buttons?.length || 0), 0);
    const ok = await confirmDialog({
      title: tr("Zastąpić konfigurację?"),
      message: tr`Plik zawiera ${data.pages.length} stron i ${nb} przycisków. Obecne strony i automatyzacje zostaną zastąpione (PIN zostaje bez zmian).`,
      confirmText: tr("Wczytaj"),
      danger: true,
      iconName: "upload",
    });
    if (!ok) return;
    try {
      const body = { ...state.config, pages: data.pages, schedules: Array.isArray(data.schedules) ? data.schedules : [] };
      const res = await api("/config", { method: "PUT", body });
      state.config = res.config;
      state.pageIndex = 0;
      emit("config", { source: "import" });
      toast(tr("Wczytano konfigurację"), { type: "ok", icon: "upload" });
    } catch (err) {
      toast(tr("Plik ma błędy"), { type: "err", detail: err.message });
    }
  });
  return [
    section(tr("Kopia zapasowa"), tr("Plik ze stronami, przyciskami i automatyzacjami (bez PIN-u)."), h("div", { class: "btn-row" }, exportBtn, importBtn, file)),
    h("div", { class: "note" }, icon("info"), h("span", { text: tr("Przy każdym zapisie poprzednia wersja trafia do kopii zapasowej (plik config.bak.json obok programu).") })),
  ];
}

function tabInfo() {
  const i = state.info || {};
  const kv = (k, v) => [h("dt", { text: k }), h("dd", { text: v })];
  const shortcuts = [
    ["1-9", tr("Uruchom przycisk na stronie")],
    [tr("← →  PgUp PgDn"), tr("Poprzednia / następna strona")],
    [tr("Ctrl + K  lub  /"), tr("Szukaj (paleta poleceń)")],
    ["E", tr("Tryb edycji")],
    ["N", tr("Nowy przycisk (w trybie edycji)")],
    [tr("Alt + strzałki"), tr("Przesuń kafelek (w trybie edycji)")],
    [tr("Shift + strzałki"), tr("Zmień rozmiar kafelka (w trybie edycji)")],
    ["P", tr("Odtwarzacz na pełnym ekranie")],
    ["M", tr("Mikser głośności")],
    [tr("Spacja  ← →  ↑ ↓"), tr("W odtwarzaczu: pauza, przewijanie, głośność")],
    ["F", tr("Pełny ekran")],
    ["?", tr("Ta lista")],
  ];
  const tourBtn = h(
    "button",
    {
      class: "btn btn-ghost",
      type: "button",
      onClick: () => {
        afterSettings(openTour);
      },
    },
    icon("compass"),
    tr("Pokaż samouczek")
  );
  return [
    section(tr("Samouczek"), tr("Krótki przewodnik po panelu: kafelki, widżety, strony, monitor, edycja i skróty."), h("div", {}, tourBtn)),
    section(tr("Komputer"), "", h("dl", { class: "kv" }, kv(tr("Nazwa"), i.hostname || "-"), kv(tr("Wersja"), i.version || "-"), kv(tr("Adresy"), (i.addresses || []).join(", ") || "-"), kv("Port", String(i.port || "-")), kv(tr("Szybkie akcje"), i.features?.worker ? tr("Tak") : tr("Nie, działają wolniej")), kv(tr("Teraz odtwarzane"), i.features?.media ? tr("Dostępne") : tr("Niedostępne")))),
    section(tr("Skróty klawiszowe"), "", h("div", { class: "shortcut-list" }, shortcuts.flatMap(([k, d]) => [h("kbd", { class: "k", text: k }), h("span", { text: d })]))),
    section(tr("Licencje"), "", h("p", { class: "field-hint", text: tr("Deckly: licencja MIT. Ikony: Lucide (ISC). Fonty: Sora, Inter, JetBrains Mono (SIL OFL). Wszystko działa lokalnie, bez internetu.") })),
  ];
}

function tabPush() {
  return [...pushTab(section), ...widgetTab(section)];
}

const TABS = [
  { value: "look", label: tr("Wygląd"), icon: "palette", color: "violet", desc: tr("Motyw, akcent, kafelki, wibracje"), render: () => lookSections() },
  { value: "panel", label: "Panel", icon: "layout-grid", color: "cyan", desc: tr("Język, nazwa i kolejność stron"), render: tabPanel },
  { value: "security", label: tr("Bezpieczeństwo"), icon: "shield", color: "green", desc: tr("PIN do panelu"), render: tabSecurity },
  { value: "devices", label: tr("Urządzenia"), icon: "smartphone", color: "blue", desc: tr("Wygląd i strony na każdym urządzeniu, kod QR"), render: tabDevices },
  { value: "push", label: tr("Powiadomienia"), icon: "bell-ring", color: "rose", desc: tr("Claude i limity na telefonie: powiadomienia i widżet"), render: tabPush },
  { value: "pc", label: tr("Komputer"), icon: "monitor-cog", color: "cyan", desc: onWindows ? tr("Pasek zadań, tryb administratora") : tr("Co tu działa i czego brakuje"), render: () => computerTab({ section, afterSettings }) },
  { value: "smarthome", label: tr("Smarthome"), icon: "lightbulb", color: "orange", desc: tr("Smart Life: lampki LED, gniazdka"), render: tabSmarthome },
  { value: "backup", label: tr("Kopia"), icon: "archive", color: "gold", desc: tr("Eksport i import konfiguracji"), render: tabBackup },
  { value: "info", label: tr("Informacje"), icon: "info", color: "slate", desc: tr("Samouczek, komputer, skróty klawiszowe"), render: tabInfo },
  { value: "support", label: tr("Wesprzyj"), icon: "heart", color: "rose", desc: tr("Dobrowolne wsparcie na GitHubie"), render: () => supportTab(section) },
];
const tabs = () => (isGuest() ? TABS.filter((t) => t.value === "look" || t.value === "info") : TABS.filter((t) => t.value !== "support" || projectLinks().sponsor));

function settingsMenu(onPick) {
  return h(
    "nav",
    { class: "set-menu", "aria-label": tr("Sekcje ustawień") },
    tabs().map((t) =>
      h(
        "button",
        { class: "set-menu-item", type: "button", style: { "--accent": `var(--${t.color})` }, onClick: () => onPick(t.value) },
        h("span", { class: "set-menu-ico", "aria-hidden": "true" }, icon(t.icon)),
        h("span", { class: "set-menu-text" }, h("b", { text: t.label }), h("small", { text: t.desc })),
        icon("chevron-right")
      )
    )
  );
}

function settingsNav(value, onPick) {
  const ind = h("span", { class: "set-nav-ind", "aria-hidden": "true" });
  const items = tabs().map((t) =>
    h(
      "button",
      {
        class: "set-nav-item",
        type: "button",
        role: "tab",
        "aria-selected": String(t.value === value),
        "data-value": t.value,
        style: { "--accent": `var(--${t.color})` },
        onClick: () => onPick(t.value),
      },
      h("span", { class: "set-nav-ico", "aria-hidden": "true" }, icon(t.icon)),
      h("span", { class: "set-nav-label", text: t.label })
    )
  );
  const el = h("nav", { class: "set-nav", role: "tablist", "aria-orientation": "vertical", "aria-label": tr("Sekcje ustawień") }, ind, ...items);
  let pos = null;
  function place(anim = true) {
    const b = items.find((x) => x.dataset.value === value);
    if (!b || !b.offsetHeight) return;
    if (!anim || pos === null) ind.style.transition = "none";
    const travel = Math.abs(b.offsetTop - (pos ?? b.offsetTop));
    if (anim) stretchMove(ind, { vertical: true, travel, size: b.offsetHeight * 1.2, max: 0.18 });
    pos = b.offsetTop;
    ind.style.setProperty("--accent", b.style.getPropertyValue("--accent"));
    ind.style.height = `${b.offsetHeight}px`;
    ind.style.transform = `translateY(${b.offsetTop}px)`;
    if (ind.style.transition === "none") requestAnimationFrame(() => (ind.style.transition = ""));
  }
  const ro = new ResizeObserver(() => {
    const rail = el.clientWidth < 120;
    el.classList.toggle("is-rail", rail);
    tabs().forEach((t, i) => {
      if (rail) Object.assign(items[i].dataset, { tip: t.label, tipPlace: "right" });
      else { delete items[i].dataset.tip; delete items[i].dataset.tipPlace; }
    });
    place(false);
  });
  ro.observe(el);
  el.addEventListener("keydown", (e) => {
    const keys = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
    if (!(e.key in keys) && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const i = items.findIndex((x) => x.dataset.value === value);
    const n = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (i + keys[e.key] + items.length) % items.length;
    items[n].focus();
    onPick(items[n].dataset.value);
  });
  return {
    el,
    get value() { return value; },
    set(v, fire = false) {
      if (v === value) return;
      value = v;
      items.forEach((x) => x.setAttribute("aria-selected", String(x.dataset.value === v)));
      place(true);
      if (fire) onPick(v);
    },
    destroy: () => ro.disconnect(),
  };
}

const TAB_ALIAS = { taskbar: "pc", admin: "pc", widget: "push" };

export function openSettings(tab) {
  const nav = isNarrow();
  const anchor = TAB_ALIAS[tab] ? tab : "";
  if (anchor) tab = TAB_ALIAS[tab];
  let current = tab && tabs().some((t) => t.value === tab) ? tab : nav ? null : "look";
  const body = h("div", { class: "set-body" });
  const order = (v) => tabs().findIndex((t) => t.value === v);
  const seg = nav
    ? null
    : settingsNav(current, (v) => {
        if (v === current) return;
        haptic(6);
        seg.set(v);
        show(v, order(v) > order(current) ? 1 : -1);
      });

  function show(v, dir = 0) {
    current = v;
    const t = v ? tabs().find((x) => x.value === v) || tabs()[0] : null;
    if (nav) {
      dlg.setTitle(t ? t.label : tr("Ustawienia"));
      dlg.setBack(t ? () => show(null, -1) : null);
    } else if (seg.value !== t.value) {
      seg.set(t.value, false);
    }
    const old = nav && dir && !reduceMotion() && body.childNodes.length ? outgoing() : null;
    body.replaceChildren(...(t ? t.render().filter(Boolean) : [settingsMenu((x) => show(x, 1))]));
    dlg.body.scrollTop = 0;
    if (old) {
      const w = dlg.body.clientWidth || 1;
      const fromX = Math.min(w, dlg.dragX || 0);
      dlg.dragX = 0;
      const p = fromX / w;
      old.style.zIndex = dir > 0 ? "0" : "2";
      const opts = { duration: dir > 0 ? 440 : 380, easing: EASE.drawer };
      if (dir > 0) {
        animate(body, [{ transform: "translateX(100%)" }, { transform: "none" }], opts);
        animate(old, [{ transform: "none", opacity: 1 }, { transform: "translateX(-30%)", opacity: 0 }], opts).finished.catch(() => {}).then(() => old.remove());
      } else {
        animate(body, [{ transform: `translateX(${(-30 * (1 - p)).toFixed(1)}%)`, opacity: 0.3 + 0.7 * p }, { transform: "none", opacity: 1 }], opts);
        animate(old, [{ transform: `translateX(${fromX}px)` }, { transform: "translateX(100%)" }], opts).finished.catch(() => {}).then(() => old.remove());
      }
      animate(dlg.panel.querySelector(".dlg-titles"), [{ opacity: 0, transform: `translateX(${dir * 24}px)` }, { opacity: 1, transform: "none" }], { duration: 320, easing: EASE.out });
    } else if (dir) {
      animate(body, nav ? [{ opacity: 0, transform: `translateX(${dir * 36}px)` }, { opacity: 1, transform: "none" }] : [{ opacity: 0.35, transform: `translateY(${dir * 10}px)` }, { opacity: 1, transform: "none" }], { duration: nav ? 300 : 220, easing: EASE.out });
    }
  }

  function outgoing() {
    const top = body.offsetTop - dlg.body.scrollTop;
    const old = h("div", { class: "set-out", "aria-hidden": "true", inert: true, style: { top: `${top}px`, left: `${body.offsetLeft}px`, width: `${body.offsetWidth}px` } });
    old.append(...body.childNodes);
    dlg.body.append(old);
    return old;
  }

  const dlg = openDialog({
    title: tr("Ustawienia"),
    icon: "settings",
    size: "xl",
    variant: nav ? "push" : "auto",
    className: "settings-dlg",
    body: seg ? [h("div", { class: "set-layout" }, seg.el, body)] : [body],
    onClose: () => {
      if (settingsDlg === dlg) settingsDlg = null;
      offTab();
      seg?.destroy();
      panelOff?.();
      panelOff = null;
      flushPendingSave();
    },
  });
  settingsDlg = dlg;
  if (!nav) prefetchComputer();
  const offTab = on("settings-tab", (v) => show(v, nav ? 1 : 0));
  show(current);
  if (anchor) {
    const go = () => body.querySelector(`[data-sec="${anchor}"]`)?.scrollIntoView({ block: "start" });
    requestAnimationFrame(go);
    const ro = new ResizeObserver(go);
    ro.observe(body);
    setTimeout(() => ro.disconnect(), 1200);
  }
  return dlg;
}
