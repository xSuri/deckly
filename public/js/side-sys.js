import { h, icon, animate, EASE, reduceMotion } from "./utils.js";
import { api } from "./api.js";
import { isGuest } from "./state.js";
import { toast } from "./ui/toast.js";
import { marquee } from "./ui/marquee.js";
import { tr } from "./i18n.js";

const LABELS = { cpu: tr("Procesor"), ram: tr("Pamięć RAM"), gpu: tr("Karta graficzna"), temp: tr("Temperatura"), net: tr("Sieć") };
const DOTS = { cpu: "var(--cyan)", ram: "var(--violet)", gpu: "var(--pink)", temp: "var(--gold)", net: "var(--green)" };
const TONES = { "#fb7185": "var(--rose)", "#fb923c": "var(--orange)" };
const ROWS = 3;
const coarse = matchMedia("(pointer: coarse)");
const idleText = () => (coarse.matches ? tr("Dotknij wiersza, aby zobaczyć więcej") : tr("Kliknij wiersz, aby zobaczyć więcej"));
const backText = () => (coarse.matches ? tr("Dotknij obok, aby wrócić") : tr("Kliknij obok, aby wrócić"));

export function mountSysFlip(card, rows, { netRows = () => null, onOpen = () => {} } = {}) {
  const front = rows.cpu.parentElement;
  const back = h("div", { class: "ss-back", inert: true });
  front.after(back);
  const footText = h("span", { class: "ss-foot-text", text: idleText() });
  const foot = h("div", { class: "ss-foot", "aria-live": "polite" }, footText);
  card.append(foot);
  const footLine = marquee(footText);

  let data = null;
  let at = 0;
  let inflight = null;
  let timer = 0;
  let hovering = false;
  let open = null;
  let hoverKey = null;
  let hotRow = null;
  let backRows = [];
  let busy = false;

  const load = () => {
    if (inflight || isGuest()) return inflight || Promise.resolve();
    inflight = api("/sys/more")
      .then((r) => {
        data = r.more || null;
        at = Date.now();
        if (open) paintBack(open, false);
        syncFoot();
      })
      .catch(() => {})
      .finally(() => (inflight = null));
    return inflight;
  };
  const wanted = () => (hovering || open) && !document.hidden && card.offsetParent !== null;
  const tick = () => {
    if (!wanted()) {
      clearInterval(timer);
      timer = 0;
      return;
    }
    if (Date.now() - at > 1800) load();
  };
  const wake = () => {
    if (!timer) timer = setInterval(tick, 1000);
    tick();
  };

  const moreOf = (key) => (key === "net" ? netRows() : data?.[key]) || null;

  let footKey = "";
  const setFoot = (key, text, dot = "") => {
    if (key === footKey) {
      footLine.set(text, { restart: false });
      return;
    }
    footKey = key;
    const apply = () => {
      footLine.set(text);
      foot.style.setProperty("--dc", dot || "transparent");
      foot.classList.toggle("has-dot", Boolean(dot));
    };
    footText.getAnimations().forEach((a) => a.cancel());
    if (reduceMotion()) return apply();
    animate(footText, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-6px)" }], { duration: 100, easing: "ease-in", fill: "forwards" }).finished.then(
      () => {
        if (footKey !== key) return;
        apply();
        footText.getAnimations().forEach((a) => a.cancel());
        animate(footText, [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 200, easing: EASE.out });
      },
      () => {}
    );
  };
  const syncFoot = () => {
    if (open) {
      if (hotRow?.tip) return setFoot(`row:${hotRow.id}`, hotRow.tip, DOTS[open]);
      return setFoot("back", backText());
    }
    if (hoverKey) {
      const m = moreOf(hoverKey);
      if (m?.hint) return setFoot(`hint:${hoverKey}`, m.hint, DOTS[hoverKey]);
      if (m?.more?.length) return setFoot(`hint:${hoverKey}`, tr("Kliknij, aby zobaczyć szczegóły"), DOTS[hoverKey]);
      if (data || hoverKey === "net") return setFoot(`hint:${hoverKey}`, tr("Kliknij, aby otworzyć monitor"), DOTS[hoverKey]);
    }
    setFoot("idle", idleText());
  };

  const title = h("span", { class: "ssb-title", text: " " });
  const closeBtn = h("button", { class: "ssb-close fx", type: "button", "aria-label": tr("Wróć do odczytów"), "data-tip": tr("Wróć|Esc"), onClick: (e) => (e.stopPropagation(), flip(null, { viaKeys: e.detail === 0 })) }, icon("chevron-left"), h("span", { class: "ssb-dot", "aria-hidden": "true" }), title);
  const head = h("div", { class: "ssb-head" }, closeBtn);
  const rowEl = (r) => {
    const k = h("span", { class: "ssb-k", text: r.k });
    const v = h("b", { class: "ssb-v", text: r.v });
    if (TONES[r.c]) v.style.color = TONES[r.c];
    if (!r.id) return h("div", { class: "ssb-row" }, k, v);
    const el = h("button", { class: "ssb-row is-act fx", type: "button", "aria-label": `${r.k}, ${r.v}. ${r.tip || ""}` }, k, v, icon("chevron-right"));
    const hot = (on) => {
      hotRow = on ? r : hotRow === r ? null : hotRow;
      syncFoot();
    };
    el.addEventListener("pointerenter", () => hot(true));
    el.addEventListener("pointermove", () => hotRow !== r && hot(true));
    el.addEventListener("pointerleave", () => hot(false));
    el.addEventListener("focus", () => hot(true));
    el.addEventListener("blur", () => hot(false));
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      act(r);
    });
    return el;
  };
  const filler = () => h("div", { class: "ssb-row is-empty", "aria-hidden": "true" }, h("span", { class: "ssb-k", text: " " }));
  const paintBack = (key, fresh) => {
    const list = (moreOf(key)?.more || []).slice(0, ROWS);
    back.style.setProperty("--dc", DOTS[key] || "var(--text-3)");
    title.textContent = LABELS[key] || " ";
    const sig = list.map((r) => `${r.k}|${r.id || ""}`).join("\n");
    if (!fresh && sig === back.dataset.sig) {
      backRows.forEach((el, i) => {
        const v = el.querySelector(".ssb-v");
        if (!v || !list[i]) return;
        if (v.textContent !== list[i].v) v.textContent = list[i].v;
        v.style.color = TONES[list[i].c] || "";
      });
      return;
    }
    back.dataset.sig = sig;
    backRows = list.map(rowEl);
    if (hotRow && !list.some((r) => r.id === hotRow.id)) hotRow = null;
    const fill = Array.from({ length: ROWS - backRows.length }, filler);
    back.replaceChildren(head, ...backRows, ...fill);
  };
  paintBack(null, true);

  const act = async (r) => {
    try {
      const res = await api("/sys/act", { method: "POST", body: { id: r.id } });
      toast(res.result || tr("Gotowe"));
    } catch (err) {
      toast(err.message || tr("Nie udało się"), { type: "err" });
    }
  };

  const flip = async (key, { viaKeys = false } = {}) => {
    if (busy || key === open) return;
    busy = true;
    try {
      if (key) {
        if (!data && key !== "net") await load();
        if (!moreOf(key)?.more?.length) return onOpen();
        open = key;
        hotRow = null;
        paintBack(key, true);
        await animate(front, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-8px)" }], { duration: 150, easing: "ease-in", fill: "forwards" }).finished;
        card.classList.add("is-flipped");
        front.inert = true;
        back.inert = false;
        [head, ...backRows].forEach((el, i) => animate(el, [{ opacity: 0, transform: "translateY(9px)" }, { opacity: 1, transform: "none" }], { duration: 240, delay: 20 + i * 38, easing: EASE.out, fill: "backwards" }));
        if (viaKeys) closeBtn.focus();
        wake();
      } else {
        const was = open;
        open = null;
        hotRow = null;
        await animate(back, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(6px)" }], { duration: 120, easing: "ease-in", fill: "forwards" }).finished;
        card.classList.remove("is-flipped");
        back.inert = true;
        front.inert = false;
        back.getAnimations().forEach((a) => a.cancel());
        front.getAnimations().forEach((a) => a.cancel());
        animate(front, [{ opacity: 0, transform: "translateY(-8px)" }, { opacity: 1, transform: "none" }], { duration: 220, easing: EASE.out });
        if (viaKeys) rows[was]?.focus();
      }
    } finally {
      busy = false;
      syncFoot();
    }
  };

  for (const [key, el] of Object.entries(rows)) {
    el.addEventListener("pointerenter", () => ((hoverKey = key), syncFoot()));
    el.addEventListener("pointermove", () => hoverKey !== key && ((hoverKey = key), syncFoot()));
    el.addEventListener("pointerleave", () => (hoverKey === key && (hoverKey = null), syncFoot()));
    el.addEventListener("focus", () => ((hoverKey = key), wake(), syncFoot()));
    el.addEventListener("blur", () => (hoverKey === key && (hoverKey = null), syncFoot()));
    el.addEventListener("click", (e) => flip(key, { viaKeys: e.detail === 0 }));
  }
  back.addEventListener("click", (e) => {
    if (!e.target.closest(".ssb-row.is-act, .ssb-close")) flip(null);
  });
  card.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && open) {
      e.stopPropagation();
      flip(null, { viaKeys: true });
    }
  });
  card.addEventListener("pointerenter", () => {
    hovering = true;
    wake();
  });
  card.addEventListener("pointerleave", () => {
    hovering = false;
    hoverKey = null;
    syncFoot();
  });
  coarse.addEventListener("change", () => ((footKey = ""), syncFoot()));
  return { close: () => flip(null) };
}
