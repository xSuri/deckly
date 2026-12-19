import { h, icon, animate, EASE, reduceMotion, finePointer } from "./utils.js";
import { state, setPref, pages } from "./state.js";
import { openDialog, dialogOpen } from "./ui/dialog.js";
import { confetti } from "./ui/effects.js";
import { tr } from "./i18n.js";

const MOVE_MS = 520;

const isVisible = (el) => {
  if (!el?.isConnected) return false;
  if (el.checkVisibility && !el.checkVisibility()) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};
const firstVisible = (sel) => [...document.querySelectorAll(sel)].find(isVisible) || null;
const clamp = (v, a, b) => Math.min(Math.max(v, a), Math.max(a, b));

function buildSteps() {
  const mouse = finePointer();
  const steps = [
    {
      icon: "compass",
      title: tr("Krótki samouczek"),
      text: tr("W pół minuty pokażę Ci, co gdzie jest. Możesz przerwać w każdej chwili, a samouczek wróci na życzenie z Ustawień i z wyszukiwarki."),
      next: tr("Pokaż"),
    },
    {
      target: () => firstVisible("#main .grid .tile[data-id]:not(.tile--widget)"),
      icon: mouse ? "mouse-pointer-click" : "hand",
      title: tr("Kafelki to akcje"),
      text: mouse
        ? tr("Kliknięcie od razu wykonuje akcję na komputerze: muzyka, aplikacja, skrót, makro. Prawy przycisk myszy otwiera menu kafelka.")
        : tr("Dotknięcie od razu wykonuje akcję na komputerze: muzyka, aplikacja, skrót, makro. Przytrzymaj kafelek, aby otworzyć jego menu."),
      keys: mouse ? [["1-9", tr("uruchamia kafelek o tym numerze")]] : null,
    },
    {
      target: () => firstVisible("#main .grid .tile--widget"),
      icon: "activity",
      title: tr("Widżety na żywo"),
      text: tr("Muzyka z okładką, głośność, zegar i obciążenie komputera odświeżają się same. Niektóre otworzysz na pełnym ekranie przyciskiem w rogu."),
    },
    {
      target: () => (pages().length > 1 ? firstVisible("#tabs-side, #tabs-dock") : null),
      icon: "layers",
      title: tr("Strony"),
      text: mouse
        ? tr("Każda strona to osobny zestaw kafelków, np. muzyka, praca, gry. Przełączasz je tutaj.")
        : tr("Każda strona to osobny zestaw kafelków, np. muzyka, praca, gry. Przełączasz je tutaj albo przesuwając palcem w bok po siatce."),
      keys: mouse ? [["← →", tr("poprzednia i następna strona")]] : null,
    },
    {
      target: () => firstVisible(".sys-chip"),
      icon: "gauge",
      title: tr("Monitor komputera"),
      text: tr("Procesor, pamięć i karta graficzna na żywo. Kliknij, aby otworzyć monitor na cały ekran: procesy, dyski, sieć i podzespoły."),
    },
    {
      target: () => firstVisible(".player-btn"),
      icon: "disc-3",
      title: tr("Odtwarzacz"),
      text: tr("Gdy gra muzyka, tutaj otworzysz okładkę i sterowanie na pełnym ekranie."),
      keys: mouse ? [["P", tr("odtwarzacz")]] : null,
    },
    {
      target: () => firstVisible(".top-actions .edit-btn"),
      icon: "pencil",
      title: tr("Tryb edycji"),
      text: mouse
        ? tr("Przeciągaj kafelki, zmieniaj ich rozmiar za narożnik i dodawaj nowe przyciskiem +.")
        : tr("Przeciągaj kafelki palcem, zmieniaj ich rozmiar za narożnik i dodawaj nowe przyciskiem +."),
      keys: mouse ? [["E", tr("włącza i wyłącza edycję")]] : null,
    },
    {
      target: () => firstVisible(".top-actions .act-search"),
      icon: "search",
      title: tr("Szukaj i polecenia"),
      text: tr("Znajdź dowolny kafelek po nazwie albo szybko otwórz monitor, odtwarzacz, automatyzacje czy ustawienia."),
      keys: mouse ? [["Ctrl+K", tr("otwiera wyszukiwarkę")]] : null,
    },
    {
      target: () => firstVisible(".top-actions .act-settings"),
      icon: "settings",
      title: tr("Ustawienia"),
      text: tr("Wygląd i motyw, połączenie telefonu kodem QR, PIN, kopia zapasowa i autostart z Windows. Tu też wrócisz do samouczka."),
    },
    {
      icon: "party-popper",
      title: tr("Gotowe!"),
      text: tr("To wszystko. Ułóż panel po swojemu w trybie edycji i miłego klikania."),
      next: tr("Zaczynamy"),
      nextIcon: "rocket",
    },
  ];
  return steps.filter((s) => !s.target || s.target());
}

let active = null;
export function maybeTour({ retries = 4 } = {}) {
  if (state.prefs.tourDone || active || !pages().length) return false;
  if (dialogOpen() || document.querySelector("dialog[open]")) {
    if (retries > 0) setTimeout(() => maybeTour({ retries: retries - 1 }), 2500);
    return false;
  }
  openTour();
  return true;
}

export function openTour() {
  if (active) return active;
  const steps = buildSteps();
  let index = -1;
  let token = 0;
  let closing = false;
  let target = null;
  let firstPaint = true;

  const hole = h("div", { class: "tour-hole is-empty", "aria-hidden": "true" });
  const badge = h("div", { class: "tour-badge", "aria-hidden": "true" });
  const count = h("span", { class: "tour-count" });
  const title = h("h3", { class: "tour-title", id: "tour-title" });
  const text = h("p", { class: "tour-text" });
  const keys = h("div", { class: "tour-keys" });
  const progFill = h("i");
  const back = h("button", { class: "btn btn-ghost tour-back", type: "button", "aria-label": tr("Poprzedni krok"), onClick: () => go(index - 1) }, icon("arrow-left"), h("span", { text: tr("Wstecz") }));
  const skip = h("button", { class: "btn btn-ghost tour-skip", type: "button", onClick: () => finish(false) }, tr("Pomiń"));
  const next = h("button", { class: "btn btn-primary tour-next", type: "button", onClick: () => (index >= steps.length - 1 ? finish(true) : go(index + 1)) });
  const content = h("div", { class: "tour-content", "aria-live": "polite" }, h("div", { class: "tour-top" }, badge, count), title, text, keys);
  const card = h(
    "div",
    { class: "tour-card", role: "group", "aria-labelledby": "tour-title" },
    h("div", { class: "tour-prog", "aria-hidden": "true" }, progFill),
    content,
    h("div", { class: "tour-foot" }, skip, h("span", { class: "spacer" }), back, next)
  );
  const pos = h("div", { class: "tour-pos" }, card);

  const dlg = openDialog({ ariaLabel: tr("Samouczek"), variant: "center", instant: true, hideClose: true, dismissible: false, flush: true, className: "tour-dlg", body: [hole, pos] });
  active = dlg;

  dlg.el.addEventListener("cancel", (e) => {
    e.preventDefault();
    finish(false);
  });
  dlg.el.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight" && index < steps.length - 1) {
      e.preventDefault();
      go(index + 1);
    } else if (e.key === "ArrowLeft" && index > 0) {
      e.preventDefault();
      go(index - 1);
    }
  });

  let raf = 0;
  const onResize = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const box = placeHole(target);
      placeCard(box);
    });
  };
  window.addEventListener("resize", onResize);
  window.visualViewport?.addEventListener("resize", onResize);

  function margins() {
    const cs = getComputedStyle(dlg.el);
    return { t: parseFloat(cs.paddingTop) || 12, r: parseFloat(cs.paddingRight) || 12, b: parseFloat(cs.paddingBottom) || 12, l: parseFloat(cs.paddingLeft) || 12 };
  }

  function placeHole(el) {
    if (!el || !isVisible(el)) {
      hole.classList.add("is-empty");
      hole.style.transform = `translate3d(${Math.round(innerWidth / 2)}px, ${Math.round(innerHeight / 2)}px, 0)`;
      hole.style.width = hole.style.height = "0px";
      hole.style.borderRadius = "999px";
      return null;
    }
    const r = el.getBoundingClientRect();
    const pad = Math.min(r.width, r.height) < 60 ? 5 : 8;
    const radius = Math.min(30, (parseFloat(getComputedStyle(el).borderTopLeftRadius) || 12) + pad);
    const box = { left: r.left - pad, top: r.top - pad, width: r.width + pad * 2, height: r.height + pad * 2 };
    box.right = box.left + box.width;
    box.bottom = box.top + box.height;
    hole.classList.remove("is-empty");
    hole.style.transform = `translate3d(${Math.round(box.left)}px, ${Math.round(box.top)}px, 0)`;
    hole.style.width = `${Math.round(box.width)}px`;
    hole.style.height = `${Math.round(box.height)}px`;
    hole.style.borderRadius = `${radius}px`;
    return box;
  }

  function placeCard(box) {
    const m = margins();
    const W = innerWidth;
    const H = innerHeight;
    const narrow = W < 640;
    const cw = narrow ? W - m.l - m.r : Math.min(384, W - m.l - m.r);
    pos.style.width = `${cw}px`;
    const ch = pos.offsetHeight;
    const gap = 16;
    let x;
    let y;
    if (!box) {
      x = (W - cw) / 2;
      y = (H - ch) / 2;
    } else if (narrow) {
      x = m.l;
      const bottom = H - m.b - ch;
      y = box.bottom + gap <= bottom || box.top - gap < m.t + ch ? bottom : m.t;
    } else {
      x = clamp(box.left + box.width / 2 - cw / 2, m.l, W - m.r - cw);
      if (box.bottom + gap + ch <= H - m.b) y = box.bottom + gap;
      else if (box.top - gap - ch >= m.t) y = box.top - gap - ch;
      else {
        y = clamp(box.top + box.height / 2 - ch / 2, m.t, H - m.b - ch);
        if (box.right + gap + cw <= W - m.r) x = box.right + gap;
        else if (box.left - gap - cw >= m.l) x = box.left - gap - cw;
      }
    }
    pos.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(Math.max(m.t, y))}px, 0)`;
  }

  function ensureInView(el) {
    if (!el || el.closest(".topbar, .dock")) return Promise.resolve();
    const r = el.getBoundingClientRect();
    const dock = document.querySelector(".dock");
    const bottomEdge = innerHeight - (dock && isVisible(dock) ? dock.getBoundingClientRect().height : 0) - 16;
    if (r.top >= 72 && r.bottom <= bottomEdge) return Promise.resolve();
    return new Promise((resolve) => {
      let done = false;
      const end = () => {
        if (done) return;
        done = true;
        window.removeEventListener("scrollend", end);
        resolve();
      };
      window.addEventListener("scrollend", end);
      setTimeout(end, 700);
      el.scrollIntoView({ block: r.height > innerHeight * 0.6 ? "start" : "center", behavior: reduceMotion() ? "instant" : "smooth" });
    });
  }

  function fill(s, i) {
    badge.replaceChildren(icon(s.icon));
    count.textContent = tr`Krok ${i + 1} z ${steps.length}`;
    title.textContent = s.title;
    text.textContent = s.text;
    keys.replaceChildren(...(s.keys || []).map(([k, d]) => h("span", { class: "tour-key" }, h("kbd", { class: "k", text: k }), h("span", { text: d }))));
    keys.hidden = !s.keys?.length;
    back.hidden = i === 0;
    skip.hidden = i === steps.length - 1;
    next.replaceChildren(h("span", { text: s.next || tr("Dalej") }), icon(s.nextIcon || "arrow-right"));
    progFill.style.transform = `scaleX(${(i + 1) / steps.length})`;
    pos.classList.toggle("is-center", !s.target);
  }

  async function go(i) {
    if (closing || i < 0 || i >= steps.length || i === index) return;
    const dir = i > index ? 1 : -1;
    const seq = ++token;
    index = i;
    const s = steps[i];
    target = s.target?.() || null;

    if (firstPaint) {
      firstPaint = false;
      fill(s, i);
      await ensureInView(target);
      if (seq !== token) return;
      hole.style.transition = pos.style.transition = "none";
      placeHole(null);
      placeCard(null);
      void pos.offsetWidth;
      hole.style.transition = pos.style.transition = "";
      animate(hole, [{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: "ease" });
      animate(card, [{ opacity: 0, transform: "translateY(10px) scale(0.97)" }, { opacity: 1, transform: "none" }], { duration: 420, easing: EASE.out });
      if (target) requestAnimationFrame(() => placeCard(placeHole(target)));
      focusNext();
      return;
    }

    const out = animate(content, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translateX(${-dir * 10}px)` }], { duration: 120, easing: "ease-out", fill: "forwards" });
    await ensureInView(target);
    if (seq !== token) return;
    const box = placeHole(target);
    await Promise.resolve(out.finished).catch(() => {});
    if (seq !== token) return;
    fill(s, i);
    out.cancel?.();
    placeCard(box);
    animate(content, [{ opacity: 0, transform: `translateX(${dir * 12}px)` }, { opacity: 1, transform: "none" }], { duration: 300, delay: 60, easing: EASE.out, fill: "backwards" });
    focusNext();
  }

  function focusNext() {
    if (finePointer()) requestAnimationFrame(() => next.focus({ preventScroll: true }));
  }

  async function finish(completed) {
    if (closing) return;
    closing = true;
    token++;
    setPref("tourDone", true);
    window.removeEventListener("resize", onResize);
    window.visualViewport?.removeEventListener("resize", onResize);
    cancelAnimationFrame(raf);
    const a = animate(card, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(0.97)" }], { duration: 160, easing: "ease-out", fill: "forwards" });
    animate(hole, [{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: "ease", fill: "forwards" });
    await Promise.resolve(a.finished).catch(() => {});
    await new Promise((r) => setTimeout(r, 60));
    dlg.close();
    await dlg.closed;
    active = null;
    if (completed) confetti({ count: 70 });
  }

  requestAnimationFrame(() => go(0));
  return dlg;
}
