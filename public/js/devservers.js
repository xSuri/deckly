import { h, icon, haptic, setText, syncChildren, formatUptime, plural } from "./utils.js";
import { rollText } from "./ui/roll.js";
import { api } from "./api.js";
import { toast } from "./ui/toast.js";
import { confirmDialog } from "./ui/dialog.js";
import { runButton } from "./run.js";
import { onTick, sizeModes, cascadeIn } from "./widget-kit.js";
import { openMenu } from "./ui/popover.js";
import { tr } from "./i18n.js";

const POLL_S = 4;
const LOCAL = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);

export function devServersWidget() {
  const count = h("span", { class: "ds-count" });
  const stopAllBtn = h("button", { class: "ds-all fx", type: "button", hidden: true, "data-tip": tr("Zatrzymaj wszystkie serwery"), onClick: () => stopAll() }, icon("square"), h("span", { text: tr("Wszystkie") }));
  const head = h("div", { class: "ds-head" }, h("span", { class: "w-title" }, icon("server"), tr("Serwery")), count, stopAllBtn);
  const list = h("div", { class: "ds-list" });
  const emptyText = h("span", { text: tr("Uruchom np. npm run dev, a serwer pojawi się tutaj") });
  const empty = h("div", { class: "ds-empty" }, icon("server"), h("b", { text: tr("Nic nie działa") }), emptyText);
  const mini = h("button", { class: "ds-mini fx", type: "button", "aria-label": tr("Serwery na komputerze") }, icon("server"), h("b", { class: "ds-mini-n", text: "-" }), h("span", { class: "ds-mini-l" }));
  mini.addEventListener("click", () => {
    haptic(6);
    if (!servers.length) return toast(tr("Nic nie działa na portach"), { type: "info", icon: "server" });
    openMenu(
      mini,
      servers.filter((s) => s.kind !== "service").map((s) => ({ label: `${s.port}  ${s.label}`, iconNode: icon("globe"), onClick: () => openOnPc(s) })),
      { title: tr("Otwórz na komputerze") }
    );
  });
  const el = h("div", { class: "widget w-ds", "data-loading": "" }, head, list, empty, mini);

  const rows = new Map();
  let servers = [];
  let loaded = false;
  let alive = true;
  let tick = 0;
  let busy = false;

  const openOnPc = (s) =>
    runButton({ id: "", label: `localhost:${s.port}`, icon: "globe", color: "green", action: { type: "open", target: `http://localhost:${s.port}/` } }, { source: "widget" });

  async function stop(s) {
    const ok = await confirmDialog({
      title: tr`Zatrzymać ${s.label}?`,
      message: tr`Port ${s.port}, program ${s.app}. Niezapisane zmiany w tym programie przepadną.`,
      confirmText: tr("Zatrzymaj"),
      danger: true,
      iconName: "circle-stop",
    });
    if (!ok) return;
    haptic(14);
    try {
      const res = await api("/devservers/stop", { method: "POST", body: { pid: s.pid, port: s.port } });
      toast(res.result || tr("Zatrzymano"), { type: "ok", icon: "circle-stop" });
      servers = servers.filter((x) => !(x.pid === s.pid && x.port === s.port));
      paint();
      setTimeout(load, 600);
    } catch (err) {
      if (!err.pin) toast(tr("Nie udało się zatrzymać"), { type: "err", detail: err.message });
    }
  }

  async function stopAll() {
    const list = servers.filter((s) => s.canStop !== false);
    if (!list.length) return;
    const ok = await confirmDialog({
      title: tr`Zatrzymać ${list.length} ${plural(list.length, "serwer", "serwery", "serwerów")}?`,
      message: tr`${list.map((s) => `${s.port}  ${s.label}`).join(", ")}. Niezapisane zmiany w tych programach przepadną.`,
      confirmText: tr("Zatrzymaj wszystkie"),
      danger: true,
      iconName: "circle-stop",
    });
    if (!ok) return;
    haptic(14);
    let done = 0;
    const errors = [];
    for (const s of list) {
      try {
        await api("/devservers/stop", { method: "POST", body: { pid: s.pid, port: s.port } });
        done += 1;
      } catch (err) {
        if (err.status !== 404) errors.push(`${s.port}: ${err.message}`);
      }
    }
    if (done) toast(tr`Zatrzymano ${done} ${plural(done, "serwer", "serwery", "serwerów")}`, { type: "ok", icon: "circle-stop" });
    if (errors.length) toast(tr("Nie wszystko się udało"), { type: "err", detail: errors.join(". ") });
    setTimeout(load, 400);
  }

  function row(s) {
    const key = `${s.pid}:${s.port}`;
    let r = rows.get(key);
    if (!r) {
      const since = h("span", { class: "ds-since" });
      const here = s.lan && !LOCAL && s.kind !== "service"
        ? h("button", { class: "ds-btn fx", type: "button", "aria-label": tr`Otwórz port ${s.port} na tym urządzeniu`, "data-tip": tr("Otwórz tutaj"), onClick: (e) => { e.stopPropagation(); window.open(`http://${location.hostname}:${s.port}/`, "_blank", "noopener"); } }, icon("smartphone"))
        : null;
      const stopBtn = s.canStop === false ? null : h("button", { class: "ds-btn ds-stop fx", type: "button", "aria-label": tr`Zatrzymaj ${s.label} na porcie ${s.port}`, "data-tip": tr("Zatrzymaj"), onClick: (e) => { e.stopPropagation(); stop(s); } }, icon("square"));
      const svc = s.kind === "service";
      const main = svc
        ? h("div", { class: "ds-main is-svc", "data-tip": tr`${s.label} działa jako usługa|port ${s.port}` },
            h("span", { class: "ds-port", text: String(s.port) }),
            h("span", { class: "ds-text" }, h("span", { class: "ds-name", text: s.label }), h("span", { class: "ds-sub" }, h("span", { text: tr("usługa") }), since)))
        : h(
            "button",
            { class: "ds-main", type: "button", "aria-label": tr`Otwórz localhost:${s.port} na komputerze`, "data-tip": tr`Otwórz na komputerze|localhost:${s.port}`, onClick: () => openOnPc(s) },
            h("span", { class: "ds-port", text: String(s.port) }),
            h("span", { class: "ds-text" }, h("span", { class: "ds-name", text: s.label }), h("span", { class: "ds-sub" }, h("span", { text: s.app }), since)),
            h("span", { class: "w-go", "aria-hidden": "true" }, icon("arrow-up-right"))
          );
      r = { el: h("div", { class: `ds-row w-row fx-card${svc ? " is-svc" : ""}` }, main, here, stopBtn), since };
      rows.set(key, r);
    }
    const up = s.started ? Math.max(0, (Date.now() - s.started) / 1000) : -1;
    setText(r.since, up < 0 ? "" : ` · ${up < 60 ? tr("przed chwilą") : tr`od ${formatUptime(up)}`}`);
    return r.el;
  }

  function paint() {
    if (!loaded) return;
    el.removeAttribute("data-loading");
    for (const k of [...rows.keys()]) if (!servers.some((s) => `${s.pid}:${s.port}` === k)) rows.delete(k);
    const els = servers.map(row);
    syncChildren(list, els);
    cascadeIn(els);
    const n = servers.length;
    el.classList.toggle("is-empty", !n);
    rollText(count, n ? String(n) : "");
    stopAllBtn.hidden = servers.filter((s) => s.canStop !== false).length < 2;
    rollText(mini.querySelector(".ds-mini-n"), String(n));
    setText(mini.querySelector(".ds-mini-l"), n ? plural(n, "serwer", "serwery", "serwerów") : tr("nic nie działa"));
  }

  async function load() {
    if (!alive || busy || document.visibilityState !== "visible") return;
    busy = true;
    try {
      const res = await api("/devservers");
      servers = Array.isArray(res.servers) ? res.servers : [];
      loaded = true;
      el.classList.remove("is-err");
      paint();
    } catch (err) {
      if (!loaded) {
        loaded = true;
        servers = [];
        emptyText.textContent = err.message || tr("Nie udało się sprawdzić serwerów");
        paint();
      }
      el.classList.add("is-err");
    } finally {
      busy = false;
    }
  }

  const stopModes = sizeModes(el, (w, hgt) => (w < 170 || hgt < 70 ? "mini" : hgt < 150 ? "bar" : "list"));
  const offTick = onTick(() => {
    if (!el.isConnected) return;
    tick += 1;
    if (tick % POLL_S === 0) load();
    else if (loaded) for (const s of servers) if (s.started) row(s);
  });
  load();
  const onVis = () => document.visibilityState === "visible" && load();
  document.addEventListener("visibilitychange", onVis);
  return {
    el,
    destroy() {
      alive = false;
      offTick();
      stopModes();
      document.removeEventListener("visibilitychange", onVis);
    },
  };
}
