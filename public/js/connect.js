import { h, icon, copyText, animate, EASE } from "./utils.js";
import { state, on } from "./state.js";
import { api } from "./api.js";
import { openDialog } from "./ui/dialog.js";
import { toast } from "./ui/toast.js";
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

function devicesSection() {
  const count = h("span", { class: "cn-count", text: "0" });
  const list = h("div", { class: "cn-dev-list", role: "list", "aria-live": "polite" });
  const empty = h("div", { class: "cn-empty" }, h("span", { class: "cn-pulse", "aria-hidden": "true" }), h("span", { text: tr("Czekam na telefon. Zeskanuj kod, a pojawi się tutaj.") }));
  const el = h("section", { class: "cn-devices" }, h("div", { class: "cn-devices-head" }, icon("wifi"), h("span", { text: tr("Połączone teraz") }), count), list, empty);
  const rows = new Map();
  let seen = null;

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
        if (!old && seen && !seen.has(d.id)) fresh.push([row, d]);
      }
      return row;
    });
    for (const id of [...rows.keys()]) if (!items.some((d) => d.id === id)) rows.delete(id);
    list.replaceChildren(...next);
    count.textContent = String(items.length);
    empty.hidden = items.length > 0;
    if (!seen) seen = new Set(items.map((d) => d.id));
    for (const [row, d] of fresh) {
      seen.add(d.id);
      row.classList.add("is-new");
      animate(row, [{ opacity: 0, transform: "translateY(8px) scale(0.98)" }, { opacity: 1, transform: "none" }], { duration: 360, easing: EASE.out });
      toast(tr`Połączono: ${d.name}`, { type: "ok", icon: KIND_ICON[d.kind] || "wifi", detail: d.ip });
    }
  }

  api("/clients")
    .then((res) => render(res.list || []))
    .catch(() => (el.hidden = true));
  const off = on("ws:clients", ({ list: items }) => render(items || []));
  return { el, off };
}

let open = null;

export function openConnect() {
  if (open) return open;
  const block = qrBlock({ size: 236 });
  const pin = Boolean(state.info?.pinRequired);
  const step = (iconName, text) => h("li", {}, h("span", { class: "cn-step-ico", "aria-hidden": "true" }, icon(iconName)), h("span", { text }));
  const info = h(
    "div",
    { class: "cn-info" },
    h("h3", { class: "cn-title", text: tr("Zeskanuj kod aparatem telefonu") }),
    h("ol", { class: "cn-steps" }, step("wifi", tr("Telefon w tej samej sieci Wi-Fi co komputer")), step("scan-line", tr("Aparat pokaże link. Dotknij go, a panel się otworzy")), step("shield", pin ? tr("Wpisz PIN panelu") : tr("Panel otworzy się od razu (bez PIN-u)"))),
    block.addrs
  );
  const devices = devicesSection();
  const setPin = h("button", { class: "btn btn-soft btn-sm", type: "button", onClick: () => {
    dlg.close();
    dlg.closed.then(() => import("./settings.js").then((m) => m.openSettings("security")));
  } }, icon("shield"), tr("Ustaw PIN"));
  const note = pin
    ? null
    : h("div", { class: "note warn cn-note" }, icon("shield-alert"), h("span", { text: tr("Panel nie ma PIN-u, więc każdy w Twojej sieci Wi-Fi może sterować komputerem.") }), setPin);
  const hint = h("p", { class: "field-hint cn-hint", text: tr("Telefon się nie łączy? Zezwól Node.js w Zaporze Windows dla sieci prywatnych. Panel działa tylko w Twojej sieci domowej.") });

  const dlg = openDialog({
    title: tr("Połącz telefon"),
    subtitle: state.info?.hostname ? tr`Komputer ${state.info.hostname}` : "",
    icon: "qr-code",
    size: "lg",
    className: "connect-dlg",
    body: [h("div", { class: "cn-top" }, block.qr, info), devices.el, note, hint].filter(Boolean),
    onClose: () => {
      open = null;
      devices.off();
      block.dispose();
    },
  });
  open = dlg;
  return dlg;
}
