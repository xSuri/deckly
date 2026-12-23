import { h, icon, haptic, animate, EASE, setText, syncChildren } from "./utils.js";
import { rollText } from "./ui/roll.js";
import { state, on, isGuest } from "./state.js";
import { createSlider } from "./ui/controls.js";
import { openDialog } from "./ui/dialog.js";
import { openMenu } from "./ui/popover.js";
import { appIconEl } from "./app-icons.js";
import { setVolume, toggleMute } from "./media.js";
import { subscribeAudio, audioData, setAppLevel, setAppMute, setOutput, setMic, appName } from "./audio.js";
import { sizeModes, expandBtn } from "./widget-kit.js";
import { can } from "./platform.js";
import { tr, lang } from "./i18n.js";

const outputIcon = (name = "") => (/słuch|head|airpods|buds|earphone/i.test(name) ? "headphones" : /hdmi|tv|monitor|display/i.test(name) ? "tv" : "speaker");

function mixRow({ key, master = false }) {
  const ico = h("span", { class: "mx-ico" });
  const name = h("span", { class: "mx-name" });
  const val = h("span", { class: "mx-val" });
  const mute = h("button", { class: "mx-mute icon-btn plain", type: "button" }, icon("volume-2"));
  const slider = createSlider({
    min: 0,
    max: 100,
    value: 0,
    label: master ? tr("Głośność główna") : tr("Głośność aplikacji"),
    format: (v) => `${v}%`,
    className: "mx-slider",
    onInput: (v) => {
      rollText(val, `${v}`);
      if (master) {
        if (state.live.volume) state.live.volume.level = v;
        sendMaster(v, false);
      } else setAppLevel(key, v, { name: row.app?.name || "" });
    },
    onChange: (v) => {
      haptic(6);
      if (master) sendMaster(v, true);
      else setAppLevel(key, v, { name: row.app?.name || "", final: true });
    },
  });
  const el = h("div", { class: `mx-row${master ? " is-master" : ""}`, role: "listitem", dataset: { key } }, ico, h("span", { class: "mx-text" }, name, val), slider.el, mute);
  mute.addEventListener("click", (e) => {
    e.stopPropagation();
    haptic(10);
    animate(mute, [{ transform: "scale(0.82)" }, { transform: "scale(1)" }], { duration: 260, easing: EASE.spring });
    if (master) toggleMute();
    else setAppMute(key, "toggle", { name: row.app?.name || "" });
  });
  const row = {
    el,
    slider,
    app: null,
    iconKey: "",
    update(level, muted, label, app) {
      row.app = app || null;
      setText(name, label);
      if (!slider.dragging) {
        slider.set(level);
        rollText(val, `${level}`);
      }
      el.classList.toggle("is-muted", Boolean(muted));
      el.classList.toggle("is-active", Boolean(app?.active));
      const want = muted ? "volume-x" : level < 35 ? "volume-1" : "volume-2";
      if (mute.dataset.i !== want) {
        mute.dataset.i = want;
        mute.replaceChildren(icon(want));
      }
      mute.setAttribute("aria-label", `${muted ? tr("Włącz dźwięk") : tr("Wycisz")}: ${label}`);
      mute.setAttribute("aria-pressed", String(Boolean(muted)));
      const ik = master ? "master" : app?.icon && app.proc ? `p:${app.proc}` : key === "_system" ? "sys" : "none";
      if (ik !== row.iconKey) {
        row.iconKey = ik;
        ico.classList.toggle("is-glyph", !ik.startsWith("p:"));
        ico.replaceChildren(
          ik === "master" ? icon("volume-2") : ik === "sys" ? icon("bell") : ik === "none" ? icon("audio-lines") : appIconEl({ proc: app.proc }, { size: 48, fallback: "audio-lines" })
        );
      }
    },
  };
  return row;
}

let masterT = 0;
let masterLast = 0;
function sendMaster(v, final) {
  clearTimeout(masterT);
  const go = () => {
    masterLast = Date.now();
    setVolume(v, { quiet: !final });
  };
  if (final) return go();
  const wait = 120 - (Date.now() - masterLast);
  if (wait <= 0) go();
  else masterT = setTimeout(go, wait);
}

function outputChip() {
  const ico = h("span", { class: "mx-out-ico" }, icon("speaker"));
  const name = h("span", { class: "mx-out-name", text: tr("Wyjście") });
  const el = h("button", { class: "mx-out chip sm", type: "button", "data-tip": tr("Wyjście dźwięku") }, ico, name, icon("chevrons-up-down"));
  el.addEventListener("click", (e) => {
    e.stopPropagation();
    pickOutput(el);
  });
  return {
    el,
    update(d) {
      const cur = d?.devices?.find((x) => x.default);
      setText(name, cur?.name || tr("Brak urządzenia"));
      const want = outputIcon(cur?.name);
      if (ico.dataset.i !== want) {
        ico.dataset.i = want;
        ico.replaceChildren(icon(want));
      }
      el.disabled = !(d?.devices?.length > 1);
    },
  };
}

function pickOutput(anchor) {
  const list = audioData()?.devices || [];
  if (list.length < 2) return;
  openMenu(
    anchor,
    [
      { head: h("span", { class: "menu-title" }, icon("speaker"), h("span", { text: tr("Wyjście dźwięku") })) },
      ...list.map((d) => ({
        label: d.name,
        checked: Boolean(d.default),
        iconNode: icon(outputIcon(d.name)),
        onClick: async () => {
          haptic(10);
          if (!d.default && (await setOutput(d.id, d.name))) {
            const { toast } = await import("./ui/toast.js");
            toast(tr`Dźwięk: ${d.name}`, { type: "ok", icon: outputIcon(d.name), duration: 2000 });
          }
        },
      })),
    ],
    { title: tr("Wyjście dźwięku") }
  );
}

function micButton() {
  const el = h("button", { class: "mx-mic icon-btn", type: "button" }, icon("mic"));
  el.addEventListener("click", (e) => {
    e.stopPropagation();
    haptic(12);
    animate(el, [{ transform: "scale(0.85)" }, { transform: "scale(1)" }], { duration: 280, easing: EASE.spring });
    setMic("toggle");
  });
  const paint = () => {
    const m = state.live.mic;
    el.hidden = m === -1;
    el.classList.toggle("is-off", m === 1);
    const want = m === 1 ? "mic-off" : "mic";
    if (el.dataset.i !== want) {
      el.dataset.i = want;
      el.replaceChildren(icon(want));
    }
    el.setAttribute("aria-label", m === 1 ? tr("Włącz mikrofon") : tr("Wycisz mikrofon"));
    el.dataset.tip = m === 1 ? tr("Włącz mikrofon") : tr("Wycisz mikrofon");
    el.setAttribute("aria-pressed", String(m === 1));
  };
  paint();
  return { el, paint };
}

function mixerView({ inDialog = false } = {}) {
  const out = outputChip();
  const mic = micButton();
  const list = h("div", { class: "mx-list", role: "list" });
  const empty = h("div", { class: "mx-empty", hidden: true }, icon("audio-lines"), h("span", { text: can("mixer") ? tr("Żadna aplikacja nie odtwarza teraz dźwięku") : tr("Ten system nie daje osobnej głośności programów") }));
  const status = h("div", { class: "mx-status", hidden: true });
  const master = mixRow({ key: "__master", master: true });
  const rows = new Map();

  function paintMaster() {
    const v = state.live.volume;
    master.update(v?.level ?? 0, v?.muted, tr("Wszystko"));
  }

  function paint(d, err) {
    if (err) {
      status.textContent = err.status === 0 ? tr("Brak połączenia z komputerem") : err.message;
      status.hidden = false;
      if (!d) {
        empty.hidden = true;
        return;
      }
    } else status.hidden = true;
    out.update(d);
    mic.paint();
    const apps = [...(d?.apps || [])].sort((a, b) => (a.key === "_system") - (b.key === "_system") || Number(b.active) - Number(a.active) || appName(a).localeCompare(appName(b), lang()));
    const nodes = [master.el];
    const seen = new Set();
    for (const a of apps) {
      seen.add(a.key);
      let r = rows.get(a.key);
      if (!r) {
        r = mixRow({ key: a.key });
        rows.set(a.key, r);
      }
      r.update(a.level, a.muted, appName(a), a);
      nodes.push(r.el);
    }
    for (const k of rows.keys()) if (!seen.has(k)) rows.delete(k);
    syncChildren(list, nodes);
    empty.hidden = apps.length > 0;
    paintMaster();
  }

  const guest = isGuest();
  const el = h("div", { class: `mx${inDialog ? " mx--dialog" : ""}` }, guest ? null : h("div", { class: "mx-head" }, out.el, mic.el), list, empty, status);
  paintMaster();
  if (guest) {
    syncChildren(list, [master.el]);
    status.textContent = tr("Tryb gościa: tylko głośność ogólna");
    status.classList.add("is-note");
    status.hidden = false;
  }
  const offs = [
    guest ? null : subscribeAudio(paint),
    on("live:volume", paintMaster),
    guest ? null : on("live:mic", mic.paint),
  ].filter(Boolean);
  return {
    el,
    list,
    destroy: () => offs.forEach((f) => f()),
    setVertical(v) {
      for (const r of [master, ...rows.values()]) {
        r.slider.el.classList.toggle("is-vertical", v);
        r.slider.el.setAttribute("aria-orientation", v ? "vertical" : "horizontal");
      }
      list.classList.toggle("is-faders", v);
    },
    showError(msg) {
      status.textContent = msg;
      status.hidden = false;
    },
  };
}

export function mixerWidget() {
  const view = mixerView();
  const count = h("b", { class: "mx-count" });
  const mini = h("button", { class: "mx-mini", type: "button", "aria-label": tr("Otwórz mikser") }, icon("audio-lines"), h("span", {}, count, h("small", { text: tr("Mikser") })));
  mini.addEventListener("click", (e) => {
    e.stopPropagation();
    openMixer();
  });
  const head = h("div", { class: "mx-whead" }, h("span", { class: "w-title" }, icon("audio-lines"), tr("Mikser")), expandBtn(tr("Mikser na pełnym ekranie"), () => openMixer()));
  const el = h("div", { class: "widget w-mixer" }, head, view.el, mini);
  let vertical = false;
  setText(count, "-");
  const off = isGuest() ? () => {} : subscribeAudio((d) => {
    const n = (d?.apps || []).filter((a) => a.active).length;
    setText(count, n ? String(n) : "-");
    if (vertical) view.setVertical(true);
  });
  const stopModes = sizeModes(
    el,
    (w, hgt) => (w < 200 && hgt < 200 ? "mini" : w >= 330 && hgt >= 280 && w >= hgt * 0.9 ? "faders" : hgt < 190 ? "bar" : "rows"),
    (mode) => {
      vertical = mode === "faders";
      view.setVertical(vertical);
    }
  );
  return { el, destroy: () => { off(); stopModes(); view.destroy(); } };
}

let openCtl = null;

export function openMixer({ instant = false } = {}) {
  if (openCtl) return openCtl;
  const view = mixerView({ inDialog: true });
  const mq = matchMedia("(min-width: 720px) and (min-height: 520px)");
  const orient = () => view.setVertical(mq.matches);
  orient();
  const off = isGuest() ? () => {} : subscribeAudio(() => orient());
  mq.addEventListener("change", orient);
  openCtl = openDialog({
    instant,
    title: tr("Mikser"),
    subtitle: can("mixer") ? tr("Głośność aplikacji, wyjście dźwięku i mikrofon") : tr("Głośność, wyjście dźwięku i mikrofon"),
    icon: "audio-lines",
    size: "lg",
    className: "dlg-mixer",
    body: view.el,
    onClose: () => {
      off();
      mq.removeEventListener("change", orient);
      view.destroy();
      openCtl = null;
    },
  });
  return openCtl;
}
