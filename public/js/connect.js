import { h, icon, copyText, animate, EASE } from "./utils.js";
import { state, on, emit } from "./state.js";
import { api } from "./api.js";
import { openDialog } from "./ui/dialog.js";
import { toast } from "./ui/toast.js";
import { firewallText } from "./settings-system.js";
import { hasPin, pinForm } from "./pin-form.js";
import { tr, locale } from "./i18n.js";

export function panelAddresses() {
  const port = state.info?.port || location.port || 7788;
  const all = (state.info?.addresses || []).map((ip) => `http://${ip}:${port}`);
  if (!all.length) all.push(location.origin);
  const byName = state.info?.hostname ? `http://${state.info.hostname.toLowerCase()}.local:${port}` : "";
  return { main: all[0], others: all.slice(1), byName };
}

export function loadQr(img, url) {
  return fetch(`/api/qr?url=${encodeURIComponent(url)}`, { headers: state.pin ? { "X-Pin": state.pin } : {} })
    .then((r) => (r.ok ? r.blob() : Promise.reject(new Error("qr"))))
    .then((b) => {
      const src = URL.createObjectURL(b);
      const free = () => URL.revokeObjectURL(src);
      img.addEventListener("load", free, { once: true });
      img.addEventListener("error", free, { once: true });
      img.src = src;
    });
}

export function qrBlock({ size = 180 } = {}) {
  const { main, others, byName } = panelAddresses();
  let current = main;
  let objUrl = "";
  const img = h("img", { alt: tr("Kod QR z adresem panelu"), width: String(size), height: String(size) });
  const qr = h("div", { class: "qr-img", style: { width: `${size + 20}px`, height: `${size + 20}px` } }, img);
  const load = async () => {
    try {
      const res = await fetch(`/api/qr?url=${encodeURIComponent(current)}`, { headers: state.pin ? { "X-Pin": state.pin } : {} });
      if (!res.ok) throw new Error();
      const next = URL.createObjectURL(await res.blob());
      if (objUrl) URL.revokeObjectURL(objUrl);
      img.src = objUrl = next;
    } catch {
      img.removeAttribute("src");
    }
  };
  load();

  const rows = [];
  const addrRow = (a, hint) => {
    const row = h(
      "div",
      { class: `addr${a === current ? " is-current" : ""}` },
      h("span", { text: a }),
      hint ? h("small", { class: "addr-hint", text: hint }) : null,
      h("button", { class: "icon-btn plain sm", type: "button", "aria-label": tr`Pokaż kod QR dla ${a}`, "data-tip": tr("Pokaż kod QR"), onClick: () => {
        current = a;
        rows.forEach((r) => r.classList.toggle("is-current", r === row));
        load();
      } }, icon("qr-code")),
      h("button", { class: "icon-btn plain sm", type: "button", "aria-label": tr`Kopiuj ${a}`, "data-tip": tr("Kopiuj adres"), onClick: async () => {
        if (await copyText(a)) toast(tr("Skopiowano adres"), { type: "ok", icon: "copy" });
      } }, icon("copy"))
    );
    rows.push(row);
    return row;
  };
  const list = h("div", { class: "addr-list" }, addrRow(main, tr("w tej sieci Wi-Fi")), byName ? addrRow(byName, tr("po nazwie komputera (nie każdy router to obsługuje)")) : null);
  const more = others.length
    ? h("details", { class: "addr-more" }, h("summary", { text: tr`Inne adresy (${others.length}), zwykle niepotrzebne` }), h("div", { class: "addr-list" }, others.map((a) => addrRow(a))))
    : null;
  return {
    qr,
    addrs: h("div", { class: "addr-col" }, list, more),
    dispose: () => objUrl && URL.revokeObjectURL(objUrl),
  };
}

const KIND_ICON = { phone: "smartphone", tablet: "tablet", computer: "laptop", other: "wifi" };

function timeOf(since) {
  const local = since - (state.live?.clockOffset || 0);
  return new Date(local).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
}

function deviceRow(d) {
  const meta = [d.ip, tr`od ${timeOf(d.since)}`, d.tabs > 1 ? tr`${d.tabs} karty` : ""].filter(Boolean).join(" · ");
  return h(
    "div",
    { class: "cn-dev", "data-kind": d.kind },
    h("span", { class: "cn-dev-ico", "aria-hidden": "true" }, icon(KIND_ICON[d.kind] || "wifi")),
    h("span", { class: "cn-dev-text" }, h("b", { text: d.name }), h("small", { text: meta })),
    d.role === "guest" ? h("span", { class: "cn-badge", text: tr("Gość") }) : h("span", { class: "cn-live", "aria-hidden": "true" })
  );
}

export function phoneArrived(host, d) {
  host.querySelector(".cn-hello")?.remove();
  const el = h("div", { class: "cn-hello", role: "status" }, h("span", { class: "cn-hello-ico", "aria-hidden": "true" }, icon("check")), h("b", { text: d.name }), h("small", { text: tr("Połączono") }));
  host.append(el);
  animate(el, [{ opacity: 0, transform: "scale(0.94)" }, { opacity: 1, transform: "none" }], { duration: 280 });
  animate(el.firstChild, [{ transform: "scale(0.3)" }, { transform: "scale(1.12)", offset: 0.6 }, { transform: "none" }], { duration: 520, delay: 80, fill: "backwards" });
  setTimeout(() => {
    if (!el.isConnected) return;
    const out = animate(el, [{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: "forwards" });
    Promise.resolve(out.finished).catch(() => {}).then(() => el.remove());
  }, 3200);
}

function arrivals(onArrive) {
  let tabs = null;
  return (items) => {
    const came = tabs ? items.filter((d) => d.tabs > (tabs.get(d.id) || 0)) : [];
    tabs = new Map(items.map((d) => [d.id, d.tabs]));
    if (came.length) onArrive(came[came.length - 1]);
  };
}

export function greetPhones(host) {
  const see = arrivals((d) => phoneArrived(host, d));
  let shown = false;
  const off = on("ws:clients", ({ list }) => {
    if (!host.isConnected) return shown && off();
    shown = true;
    see(list || []);
  });
  api("/clients")
    .then((res) => see(res.list || []))
    .catch(() => {});
  return off;
}

export function devicesSection(onArrive) {
  const count = h("span", { class: "cn-count", text: "0" });
  const list = h("div", { class: "cn-dev-list", role: "list", "aria-live": "polite" });
  const empty = h("div", { class: "cn-empty" }, h("span", { class: "cn-pulse", "aria-hidden": "true" }), h("span", { text: tr("Czekam na telefon. Zeskanuj kod, a pojawi się tutaj.") }));
  const el = h("section", { class: "cn-devices" }, h("div", { class: "cn-devices-head" }, icon("wifi"), h("span", { text: tr("Połączone teraz") }), count), list, empty);
  const rows = new Map();
  const see = arrivals(onArrive);
  let ready = false;

  function render(items) {
    const fresh = [];
    const next = items.map((d) => {
      let row = rows.get(d.id);
      const sig = `${d.tabs}|${d.role}|${d.since}`;
      if (!row || row.dataset.sig !== sig) {
        const old = row;
        row = deviceRow(d);
        row.dataset.sig = sig;
        row.setAttribute("role", "listitem");
        rows.set(d.id, row);
        if (!old && ready) fresh.push(row);
      }
      return row;
    });
    for (const id of [...rows.keys()]) if (!items.some((d) => d.id === id)) rows.delete(id);
    list.replaceChildren(...next);
    count.textContent = String(items.length);
    empty.hidden = items.length > 0;
    ready = true;
    for (const row of fresh) {
      row.classList.add("is-new");
      animate(row, [{ opacity: 0, transform: "translateY(8px) scale(0.98)" }, { opacity: 1, transform: "none" }], { duration: 360, easing: EASE.out });
    }
    see(items);
  }

  api("/clients")
    .then((res) => render(res.list || []))
    .catch(() => (el.hidden = true));
  const off = on("ws:clients", ({ list: items }) => render(items || []));
  return { el, off };
}

const NO_PIN = tr("Bez PIN-u Deckly działa tylko na tym komputerze. Ustaw PIN, a telefon i tablet się połączą.");

export function pinFirst() {
  if (hasPin()) return null;
  const set = h("button", { class: "btn btn-soft btn-sm", type: "button", onClick: () => emit("settings-tab", "security") }, icon("shield"), tr("Ustaw PIN"));
  return h("div", { class: "note warn cn-note" }, icon("shield-alert"), h("span", { text: NO_PIN }), set);
}

let open = null;

export function openConnect() {
  if (open) return open;
  let leave = () => {};
  const fill = (dlg) => {
    leave();
    const view = hasPin() ? scanView() : setPinView(() => fill(dlg));
    leave = view.leave;
    dlg.setBody(view.body);
  };
  const dlg = openDialog({
    title: tr("Połącz telefon"),
    subtitle: state.info?.hostname ? tr`Komputer ${state.info.hostname}` : "",
    icon: "qr-code",
    size: "lg",
    className: "connect-dlg",
    onClose: () => {
      open = null;
      leave();
    },
  });
  fill(dlg);
  open = dlg;
  return dlg;
}

function setPinView(onSaved) {
  const text = h("div", { class: "cn-pin-text" }, h("h3", { class: "cn-title", text: tr("Najpierw ustaw PIN") }), h("p", { class: "field-hint", text: NO_PIN }));
  return { body: [h("div", { class: "cn-pin" }, h("span", { class: "cn-pin-ico", "aria-hidden": "true" }, icon("shield")), text, pinForm({ onSaved }))], leave: () => {} };
}

function scanView() {
  const block = qrBlock({ size: 236 });
  const step = (iconName, text) => h("li", {}, h("span", { class: "cn-step-ico", "aria-hidden": "true" }, icon(iconName)), h("span", { text }));
  const info = h(
    "div",
    { class: "cn-info" },
    h("h3", { class: "cn-title", text: tr("Zeskanuj kod aparatem telefonu") }),
    h("ol", { class: "cn-steps" }, step("wifi", tr("Telefon w tej samej sieci Wi-Fi co komputer")), step("scan-line", tr("Aparat pokaże link. Dotknij go, a panel się otworzy")), step("shield", tr("Wpisz PIN panelu"))),
    block.addrs
  );
  const devices = devicesSection((d) => phoneArrived(block.qr, d));
  const hint = h("p", { class: "field-hint cn-hint", text: firewallText() });
  return {
    body: [h("div", { class: "cn-top" }, block.qr, info), devices.el, hint],
    leave: () => {
      devices.off();
      block.dispose();
    },
  };
}
