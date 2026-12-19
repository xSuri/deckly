import { h, icon, animate, EASE, haptic, plural, uid } from "./utils.js";
import { emit, pages, currentPage } from "./state.js";
import { api } from "./api.js";
import { toast } from "./ui/toast.js";
import { createSelect } from "./ui/select.js";
import { confirmDialog } from "./ui/dialog.js";
import { addPage, addButtons } from "./mutations.js";
import { smartDeviceIcon, LIMITS } from "./action-types.js";
import { tr } from "./i18n.js";

const TTL = 30000;
let devCache = null;

export async function smartStatus() {
  return api("/smarthome");
}

export async function loadSmartDevices({ refresh = false } = {}) {
  if (!refresh && devCache && Date.now() - devCache.at < TTL) return devCache.devices;
  const res = await api(`/smarthome/devices${refresh ? "?refresh=1" : ""}`);
  devCache = { at: Date.now(), devices: res.devices || [] };
  return devCache.devices;
}

export function openSmartSettings() {
  import("./settings.js").then((m) => m.openSettings("smarthome"));
}

export const smartButton = (d) => ({
  label: d.name.slice(0, 40),
  icon: smartDeviceIcon(d.category),
  color: "gold",
  size: "1x1",
  action: { type: "smart", device: d.id, op: "toggle", name: d.name.slice(0, 80) },
});

const devicesOnPanel = () => new Set(pages().flatMap((p) => p.buttons).filter((b) => b.action?.type === "smart").map((b) => b.action.device));

const GUIDE = [
  [tr("Urządzenia z LSC Smart Connect usuń w tamtej aplikacji i dodaj ponownie w Smart Life (to ta sama platforma Tuya, sparujesz je tak samo)."), "smartphone"],
  [tr("Na komputerze załóż darmowe konto na platform.tuya.com (Tuya Developer Platform)."), "globe"],
  [tr("Cloud > Development > Create Cloud Project. Nazwa dowolna, Industry: Smart Home, Development Method: Smart Home, Data Center: Central Europe. Usługi API zostaw domyślne."), "cloud"],
  [tr("W projekcie otwórz Devices > Link App Account > Add App Account i zeskanuj kod QR w Smart Life (Ja, ikona skanera w prawym górnym rogu)."), "qr-code"],
  [tr("W zakładce Overview skopiuj Access ID i Access Secret i wklej je poniżej."), "key-round"],
];

function guideList() {
  return h(
    "ol",
    { class: "install-list" },
    GUIDE.map(([text, ic], i) => h("li", {}, h("span", { class: "install-num", text: String(i + 1) }), h("span", { class: "install-ico", "aria-hidden": "true" }, icon(ic)), h("span", { text })))
  );
}

function connectForm(st, onDone) {
  const idId = uid("f");
  const secId = uid("f");
  const accessId = h("input", { class: "input input-mono", id: idId, type: "text", maxlength: "64", autocomplete: "off", spellcheck: "false", autocapitalize: "none", placeholder: tr("Np. 7xk3f9q2m4…") });
  const secret = h("input", { class: "input input-mono", id: secId, type: "password", maxlength: "64", autocomplete: "off", spellcheck: "false", autocapitalize: "none", placeholder: "••••••••••••••••" });
  const eye = h("button", { class: "icon-btn plain sm sh-eye", type: "button", "aria-label": tr("Pokaż Access Secret"), "aria-pressed": "false", onClick: () => {
    const show = secret.type === "password";
    secret.type = show ? "text" : "password";
    eye.setAttribute("aria-pressed", String(show));
    eye.replaceChildren(icon(show ? "eye-off" : "eye"));
  } }, icon("eye"));
  let region = st.region || "eu";
  const regionSel = createSelect({
    label: tr("Region (Data Center)"),
    value: region,
    options: (st.regions || []).map((r) => ({ value: r.value, label: r.label, desc: r.value === "eu" ? tr("Polska i większość Europy") : "" })),
    onChange: (v) => (region = v),
  });
  const btn = h("button", { class: "btn btn-primary", type: "button" }, icon("link"), tr("Połącz"));
  for (const el of [accessId, secret]) el.addEventListener("input", () => (el.value = el.value.replace(/[^A-Za-z0-9]/g, "")));
  const submit = async () => {
    if (accessId.value.length < 10) {
      accessId.setAttribute("aria-invalid", "true");
      accessId.focus();
      return toast(tr("Wklej Access ID z platform.tuya.com"), { type: "err" });
    }
    if (secret.value.length < 16) {
      secret.setAttribute("aria-invalid", "true");
      secret.focus();
      return toast(tr("Wklej Access Secret z platform.tuya.com"), { type: "err" });
    }
    btn.classList.add("is-loading");
    btn.disabled = true;
    try {
      const res = await api("/smarthome", { method: "POST", body: { accessId: accessId.value, accessSecret: secret.value, region } });
      devCache = { at: Date.now(), devices: res.devices || [] };
      secret.value = "";
      const n = devCache.devices.length;
      haptic([10, 40, 10]);
      toast(tr("Połączono ze Smart Life"), { type: "ok", icon: "lightbulb", detail: n ? tr`Znaleziono ${n} ${plural(n, "urządzenie", "urządzenia", "urządzeń")}.` : tr("Nie ma jeszcze urządzeń. Połącz konto Smart Life z projektem (krok 4).") });
      emit("smarthome");
      onDone();
    } catch (err) {
      toast(tr("Nie udało się połączyć"), { type: "err", detail: err.message });
    } finally {
      btn.classList.remove("is-loading");
      btn.disabled = false;
    }
  };
  btn.addEventListener("click", submit);
  secret.addEventListener("keydown", (e) => e.key === "Enter" && submit());
  for (const el of [accessId, secret]) el.addEventListener("input", () => el.removeAttribute("aria-invalid"));
  return h(
    "div",
    { class: "form-stack" },
    h("div", { class: "field" }, h("label", { class: "field-label", for: idId, text: tr("Access ID (Client ID)") }), accessId),
    h("div", { class: "field" }, h("label", { class: "field-label", for: secId, text: tr("Access Secret (Client Secret)") }), h("div", { class: "sh-secret" }, secret, eye)),
    h("div", { class: "field" }, h("span", { class: "field-label", text: tr("Region (Data Center)") }), regionSel.el, h("p", { class: "field-hint", text: tr("Taki sam jak przy tworzeniu projektu Tuya.") })),
    h("div", { class: "btn-row" }, btn)
  );
}

function deviceRow(d, onPanel) {
  const add = h("button", { class: "icon-btn plain sm", type: "button", "aria-label": tr`Dodaj przycisk: ${d.name}`, "data-tip": onPanel ? tr("Jest już na panelu, dodaj kolejny") : tr("Dodaj przycisk na bieżącą stronę"), onClick: () => {
    const page = currentPage();
    if (!page) return;
    if (page.buttons.length >= LIMITS.buttonsPerPage) return toast(tr("Ta strona jest pełna"), { type: "err" });
    addButtons(page.id, [smartButton(d)]);
    haptic(8);
    toast(tr`Dodano: ${d.name}`, { type: "ok", icon: "plus", detail: tr`Na stronie „${page.name}”. Włącza i wyłącza; jasność i kolor ustawisz w edycji przycisku.` });
    row.classList.add("is-added");
  } }, icon("plus"));
  const sub = d.product && d.product !== d.name ? d.product : "";
  const row = h(
    "div",
    { class: `list-item sh-dev${d.online ? "" : " is-offline"}${onPanel ? " is-added" : ""}` },
    h("span", { class: "li-icon sh-dev-ico", "aria-hidden": "true" }, icon(smartDeviceIcon(d.category))),
    h("span", { class: "li-text" }, h("span", { class: "li-title", text: d.name }), sub ? h("span", { class: "li-sub", text: sub }) : null),
    d.online ? h("span", { class: "sh-dot", "aria-label": tr("online") }) : h("span", { class: "tag sh-off", text: tr("Offline") }),
    add
  );
  return row;
}

function connectedView(st, onChange) {
  const list = h("div", { class: "list sh-list" }, h("p", { class: "field-hint", text: tr("Wczytuję urządzenia…") }));
  const count = h("span", { class: "sh-count" });
  let devices = [];

  const addAll = h("button", { class: "btn btn-soft", type: "button", disabled: true }, icon("layers"), tr("Strona „Dom” ze wszystkimi"));
  addAll.addEventListener("click", () => {
    const usable = devices.filter((d) => d.caps?.switch);
    if (!usable.length) return toast(tr("Brak urządzeń z włącznikiem"), { type: "err" });
    if (pages().length >= LIMITS.pages) return toast(tr("Osiągnięto limit stron"), { type: "err" });
    const p = addPage({ name: tr("Dom"), icon: "house" });
    const n = addButtons(p.id, usable.slice(0, LIMITS.buttonsPerPage).map(smartButton));
    emit("goto-page", { id: p.id });
    haptic([10, 40, 10]);
    toast(tr`Dodano ${n} ${plural(n, "przycisk", "przyciski", "przycisków")}`, { type: "ok", icon: "house", detail: tr("Każdy włącza i wyłącza urządzenie. Jasność i kolor ustawisz w edycji przycisku.") });
    paint();
  });

  const refresh = h("button", { class: "btn btn-ghost", type: "button" }, icon("refresh-cw"), tr("Odśwież"));
  const paint = () => {
    const panel = devicesOnPanel();
    count.textContent = devices.length ? String(devices.length) : "";
    addAll.disabled = !devices.some((d) => d.caps?.switch);
    list.replaceChildren(
      ...(devices.length
        ? devices.map((d) => deviceRow(d, panel.has(d.id)))
        : [h("div", { class: "note" }, icon("info"), h("span", { text: tr("Brak urządzeń. Połącz konto Smart Life z projektem: Devices > Link App Account (kod QR w aplikacji), potem Odśwież.") }))])
    );
  };
  const load = async (force) => {
    refresh.classList.add("is-loading");
    refresh.disabled = true;
    try {
      devices = await loadSmartDevices({ refresh: force });
      paint();
      if (force) animate(list, [{ opacity: 0.4 }, { opacity: 1 }], { duration: 220, easing: EASE.out });
    } catch (err) {
      list.replaceChildren(h("div", { class: "note warn" }, icon("triangle-alert"), h("span", { text: err.message })));
    } finally {
      refresh.classList.remove("is-loading");
      refresh.disabled = false;
    }
  };
  refresh.addEventListener("click", () => load(true));

  const disconnect = h("button", { class: "btn btn-ghost danger", type: "button" }, icon("log-out"), tr("Odłącz"));
  disconnect.addEventListener("click", async () => {
    const ok = await confirmDialog({
      title: tr("Odłączyć smarthome?"),
      message: tr("Klucze Tuya zostaną usunięte z komputera. Przyciski zostaną, ale nie zadziałają, dopóki nie połączysz się ponownie."),
      confirmText: tr("Odłącz"),
      danger: true,
      iconName: "log-out",
    });
    if (!ok) return;
    try {
      await api("/smarthome", { method: "DELETE" });
      devCache = null;
      toast(tr("Odłączono smarthome"), { type: "info", icon: "log-out" });
      emit("smarthome");
      onChange();
    } catch (err) {
      toast(tr("Nie udało się odłączyć"), { type: "err", detail: err.message });
    }
  });

  load(false);
  return [
    h(
      "div",
      { class: "sh-status" },
      h("span", { class: "sh-status-ico", "aria-hidden": "true" }, icon("cloud")),
      h("span", { class: "sh-status-text" }, h("b", { text: tr("Połączono ze Smart Life") }), h("small", { text: `${(st.regions || []).find((r) => r.value === st.region)?.label || st.region} · ${st.accessId}` })),
      disconnect
    ),
    h(
      "section",
      { class: "set-section" },
      h("div", { class: "set-head sh-head" }, h("h3", { class: "section-title" }, tr("Urządzenia"), " ", count), refresh),
      list,
      h("div", { class: "btn-row" }, addAll)
    ),
    h("div", { class: "note" }, icon("lightbulb"), h("span", { text: tr("Przycisk dla urządzenia dodasz też w kreatorze: Nowy przycisk > Smarthome. Tam ustawisz jasność, kolor albo samo włączanie, a w Presecie połączysz kilka lampek z programami i dźwiękiem.") })),
    h("div", { class: "note warn" }, icon("calendar"), h("span", { text: tr("Darmowy okres usługi IoT Core w projekcie Tuya trzeba co jakiś czas przedłużyć: platform.tuya.com > Cloud > Cloud Services > IoT Core > Extend Trial Period. Gdy wygaśnie, przycisk pokaże o tym komunikat.") })),
  ];
}

export function tabSmarthome() {
  const host = h("div", { class: "sh-tab form-stack" }, h("p", { class: "field-hint", text: tr("Sprawdzam połączenie…") }));
  const render = async (animated) => {
    let st;
    try {
      st = await smartStatus();
    } catch (err) {
      host.replaceChildren(h("div", { class: "note warn" }, icon("triangle-alert"), h("span", { text: err.message })));
      return;
    }
    const nodes = st.configured
      ? connectedView(st, () => render(true))
      : [
          h("div", { class: "note" }, icon("lightbulb"), h("span", { text: tr("Lampki, taśmy LED i gniazdka z aplikacji Smart Life jako przyciski na panelu. Panel łączy się z chmurą Tuya przez internet (tak jak aplikacja w telefonie). Klucze zostają tylko na tym komputerze.") })),
          h("section", { class: "set-section" }, h("div", { class: "set-head" }, h("h3", { class: "section-title", text: tr("Jak połączyć") }), h("p", { class: "field-hint", text: tr("Jednorazowo, około 10 minut.") })), guideList(), h("a", { class: "btn btn-soft sh-link", href: "https://platform.tuya.com/", target: "_blank", rel: "noopener noreferrer" }, icon("external-link"), tr("Otwórz platform.tuya.com"))),
          h("section", { class: "set-section" }, h("div", { class: "set-head" }, h("h3", { class: "section-title", text: tr("Klucze projektu Tuya") }), h("p", { class: "field-hint", text: tr("Najwygodniej wkleić je na komputerze, na którym masz otwartą stronę Tuya.") })), connectForm(st, () => render(true))),
        ];
    host.replaceChildren(...nodes.filter(Boolean));
    if (animated) animate(host, [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 260, easing: EASE.out });
  };
  render(false);
  return [host];
}
