import { h, icon, animate, EASE, haptic, isTyping, finePointer, reduceMotion, clamp, flip, stretchMove } from "./utils.js";
import { rollText } from "./ui/roll.js";
import { state, on, emit, pages, viewPages, hiddenHere, currentPage, setPref, findButton, isGuest } from "./state.js";
import { canTailor, setHiddenHere, setPageHiddenHere, setOrderHere, hasOwnOrder, startPageIndex, listDevices, patchDevice } from "./device.js";
import { runButton, SERVER_TYPES } from "./run.js";
import { decorateTile, mountLiveTiles } from "./live-tiles.js";
import { mountPageMarks } from "./page-marks.js";
import { slideKind, startSlide, wheelSlide } from "./tile-slider.js";
import { createWidget } from "./widgets.js";
import { openMenu, openPopover } from "./ui/popover.js";
import { dialogOpen } from "./ui/dialog.js";
import { toast } from "./ui/toast.js";
import { ripple } from "./ui/effects.js";
import { accentVar, actionIcon, contentsText, describeAction, actionDetail, ACTION_TYPES, parseSize, sizeLabel, MAX_SPAN, TERM_SHELLS } from "./action-types.js";
import { presetActive, presetRestoreDialog } from "./presets.js";
import { buttonOf, holdButton, showResult, taskOf } from "./tasks.js";
import { api } from "./api.js";
import { deleteButton, duplicateButton, moveButtonToPage, reorderButtons, resizeButton, placeButtons, movePage } from "./mutations.js";
import { placeItems, rowsOf, FREE_MIN_COLS } from "./placement.js";
import { openButtonEditor, openPageDialog, openNewPageDialog, askDeletePage, openAppPicker } from "./lazy.js";
import { sortable, settle } from "./ui/reorder.js";
import { tileIcon } from "./app-icons.js";
import { pageIconName, buttonIconName } from "./glyphs.js";
import { createSizePicker } from "./ui/size-picker.js";
import { tr, lowerFirst } from "./i18n.js";
import { can } from "./platform.js";

const els = { grid: null, wrap: null, guides: null, tabHosts: [], pageTitle: null, pageCount: null, editBar: null };
let widgets = [];

export function renderTabs() {
  const list = viewPages();
  for (const host of els.tabHosts) {
    const vertical = host.classList.contains("tabs--v");
    const ind = h("span", { class: "tab-ind", "aria-hidden": "true" });
    const tabs = list.map((p, i) =>
      h(
        "button",
        {
          class: "tab",
          type: "button",
          role: "tab",
          id: `${host.id}-t${i}`,
          "aria-selected": String(i === state.pageIndex),
          tabindex: i === state.pageIndex ? "0" : "-1",
          dataset: { page: p.id },
          ...(vertical ? { "aria-label": p.name } : {}),
          ...(vertical && state.prefs.sideMini ? { "data-tip": p.name, "data-tip-place": "right" } : {}),
          onClick: () => {
            if (state.editing && i === state.pageIndex) openPageDialog(p.id);
            else goToPage(i);
          },
          onDblclick: () => openPageDialog(p.id),
        },
        h("span", { class: "tab-emoji", "aria-hidden": "true" }, icon(pageIconName(p))),
        h("span", { class: "tab-name", text: p.name })
      )
    );
    const add = state.editing ? h("button", { class: "tab add", type: "button", role: "tab", "aria-selected": "false", "aria-label": tr("Nowa strona"), onClick: () => openNewPageDialog() }, icon("plus"), vertical ? h("span", { class: "tab-name", text: tr("Nowa strona") }) : null) : null;
    host.replaceChildren(ind, ...tabs, add || "");
    placeIndicator(host, false);
  }
  emit("tabs-rendered");
}

function placeIndicator(host, animated = true) {
  const ind = host.querySelector(".tab-ind");
  const tab = host.querySelector('.tab[aria-selected="true"]');
  if (!ind || !tab) return;
  requestAnimationFrame(() => {
    if (!tab.offsetParent) return;
    if (!animated || reduceMotion()) ind.style.transition = "none";
    const vertical = host.classList.contains("tabs--v");
    const pos = vertical ? tab.offsetTop : tab.offsetLeft;
    const travel = Math.abs(pos - (ind._pos ?? pos));
    ind._pos = pos;
    if (animated) stretchMove(ind, { vertical, travel, size: vertical ? tab.offsetHeight : tab.offsetWidth, max: 0.28 });
    if (vertical) {
      ind.style.height = `${tab.offsetHeight}px`;
      ind.style.transform = `translateY(${tab.offsetTop}px)`;
      if (!animated) requestAnimationFrame(() => (ind.style.transition = ""));
      return;
    }
    ind.style.width = `${tab.offsetWidth}px`;
    ind.style.transform = `translateX(${tab.offsetLeft}px)`;
    if (!animated) requestAnimationFrame(() => (ind.style.transition = ""));
    const left = tab.offsetLeft - 8;
    const right = tab.offsetLeft + tab.offsetWidth + 8;
    if (left < host.scrollLeft || right > host.scrollLeft + host.clientWidth) {
      host.scrollTo({ left: Math.max(0, tab.offsetLeft - host.clientWidth / 2 + tab.offsetWidth / 2), behavior: animated ? "smooth" : "instant" });
    }
  });
}

function selectTab(index) {
  for (const host of els.tabHosts) {
    host.querySelectorAll(".tab[data-page]").forEach((t, i) => {
      const was = t.getAttribute("aria-selected") === "true";
      t.setAttribute("aria-selected", String(i === index));
      t.tabIndex = i === index ? 0 : -1;
      if (i === index && !was && t.offsetParent && !reduceMotion()) {
        t.querySelector(".tab-emoji")?.animate(
          [{ transform: "scale(1)" }, { transform: "scale(0.82)", offset: 0.3 }, { transform: "scale(1)" }],
          { duration: 420, easing: EASE.out }
        );
      }
    });
    placeIndicator(host, true);
  }
}

function css(name) {
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0;
}

let fitFor = { page: null, cols: 0 };
function fitCols(cols, W, gap, max) {
  const page = currentPage();
  const buttons = page?.buttons || [];
  if (state.prefs.fit === false || !buttons.length) return cols;
  if (state.editing) return fitFor.page === page.id && fitFor.cols < cols ? fitFor.cols : cols;
  const top = els.grid.getBoundingClientRect().top + window.scrollY;
  const root = document.documentElement.classList;
  const float = root.contains("has-mp-float") && !root.contains("page-has-np") && window.innerWidth < 1000;
  const reserve = css("--dock-h") + 28 + (float ? 76 : 0);
  const H = window.innerHeight - top - reserve;
  const free = cols >= FREE_MIN_COLS && isFreePage(page);
  let need = 0;
  if (free) for (const b of buttons) if (b.at) need = Math.max(need, b.at[0] + parseSize(b.size)[0]);
  const minCols = free ? Math.max(FREE_MIN_COLS, need) : W < 560 ? 2 : 3;
  const maxCell = max * 1.45;
  let best = cols;
  for (let c = cols - 1; c >= minCols; c--) {
    const cell = (W - gap * (c - 1)) / c;
    if (cell > maxCell) break;
    let cells = 0;
    let tallest = 1;
    const items = [];
    for (const b of buttons) {
      const [w, hgt] = spanFor(b.size, { widget: b.action?.type === "widget", cols: c });
      cells += w * hgt;
      tallest = Math.max(tallest, hgt);
      items.push({ id: b.id, w, h: hgt, at: b.at });
    }
    const rows = free ? rowsOf(placeItems(items, c)) : Math.max(tallest, Math.ceil(cells / c));
    if (rows * (cell + gap) - gap > H) break;
    best = c;
  }
  fitFor = { page: page.id, cols: best };
  return best;
}

function layoutGrid({ flipTiles = true } = {}) {
  const grid = els.grid;
  if (!grid) return;
  const W = grid.clientWidth;
  if (!W) return;
  const gap = css("--gap") || 12;
  const min = css("--tile-min") || 100;
  const max = css("--tile-max") || 190;
  let cols;
  const fixed = Number(state.prefs.cols) || 0;
  if (fixed) {
    cols = clamp(fixed, 1, Math.max(1, Math.floor((W + gap) / (64 + gap))));
  } else {
    cols = Math.max(1, Math.floor((W + gap) / (min + gap)));
    while ((W - gap * (cols - 1)) / cols > max) cols += 1;
    cols = fitCols(cols, W, gap, max);
  }
  cols = clamp(cols, 1, 14);
  const cell = (W - gap * (cols - 1)) / cols;
  const host = els.wrap || grid;
  const changed = state.cols !== cols;
  const apply = () => {
    host.style.setProperty("--cols", String(cols));
    host.style.setProperty("--cell", `${cell.toFixed(2)}px`);
    grid.classList.toggle("cols-1", cols === 1);
    state.cols = cols;
    state.cell = cell;
    if (changed) placeOrFlow();
  };
  const tiles = changed && state.cols && !drag && flipTiles ? [...grid.children].filter((t) => t.classList.contains("tile")) : [];
  if (tiles.length && tiles.length <= 80) flip(tiles, apply, { duration: 420 });
  else apply();
  paintGuides();
}

export const settleGrid = () => layoutGrid({ flipTiles: false });

function spanFor(size, { widget = false, cols = state.cols || 4 } = {}) {
  const [w, hgt] = parseSize(size);
  if (widget && cols <= 3 && w >= 2 && w < cols) return [cols, hgt];
  if (w <= cols) return [w, hgt];
  return [cols, Math.max(1, Math.round((hgt * cols) / w))];
}

function applySpan(tile) {
  const [w, hgt] = spanFor(tile.dataset.size, { widget: tile.classList.contains("tile--widget") });
  tile.style.gridColumn = `span ${w}`;
  tile.style.gridRow = `span ${hgt}`;
}

const isFreePage = (page = currentPage()) => Boolean(page?.buttons?.some((b) => Array.isArray(b.at)));
const freeOn = () => (state.cols || 0) >= FREE_MIN_COLS && isFreePage();
const freeCapable = () => (state.cols || 0) >= FREE_MIN_COLS;
const gridStep = () => (state.cell || 120) + (css("--gap") || 12);

function gridItems({ at = null, live = null } = {}) {
  const btns = new Map((currentPage()?.buttons || []).map((b) => [b.id, b]));
  const out = [];
  for (const el of els.grid?.children || []) {
    if (!el.classList.contains("tile")) continue;
    const id = el.dataset.id || "+add";
    const b = btns.get(id);
    const size = id === live || !b ? el.dataset.size : b.size;
    const [w, hgt] = spanFor(size || "1x1", { widget: el.classList.contains("tile--widget") });
    out.push({ id, el, w, h: hgt, at: at ? at.get(id) : b?.at });
  }
  return out;
}

const restLayout = () => placeItems(gridItems(), state.cols);

function measuredLayout() {
  const step = gridStep();
  const at = new Map();
  for (const t of els.grid.querySelectorAll(".tile[data-id]")) at.set(t.dataset.id, [Math.max(0, Math.round(t.offsetLeft / step)), Math.max(0, Math.round(t.offsetTop / step))]);
  return placeItems(gridItems({ at }), state.cols);
}

function positionsOf(layout) {
  const m = new Map();
  for (const [id, p] of layout) if (id !== "+add") m.set(id, [p.x, p.y]);
  return m;
}

function bottomOf(layout, id) {
  let rows = 0;
  for (const [k, p] of layout) if (k !== id && k !== "+add") rows = Math.max(rows, p.y + p.h);
  return rows;
}

function placeTiles({ at = null, live = null, pin = null, swap = null, animate = false, still = null } = {}) {
  const items = gridItems({ at, live });
  const layout = placeItems(items, state.cols, { pin, swap });
  const apply = () => {
    for (const it of items) {
      const p = layout.get(it.id);
      if (!p) continue;
      it.el.style.gridColumn = `${p.x + 1} / span ${p.w}`;
      it.el.style.gridRow = `${p.y + 1} / span ${p.h}`;
    }
  };
  const moving = animate ? items.map((it) => it.el).filter((el) => el !== still) : [];
  if (moving.length && moving.length <= 80) flip(moving, apply, { duration: 260 });
  else apply();
  return layout;
}

function placeOrFlow() {
  if (!els.grid) return;
  if (freeOn()) return void placeTiles();
  for (const t of els.grid.children) {
    if (!t.classList.contains("tile")) continue;
    if (t.dataset.size) applySpan(t);
    else t.style.gridColumn = t.style.gridRow = "";
  }
}

function pinTile(id) {
  const rest = restLayout();
  const p = rest.get(id);
  return placeTiles({ at: positionsOf(rest), live: id, pin: p ? { id, at: [p.x, p.y] } : null });
}

function syncTileOrder() {
  const grid = els.grid;
  const page = currentPage();
  if (!grid || !page) return;
  const byId = new Map([...grid.querySelectorAll(".tile[data-id]")].map((t) => [t.dataset.id, t]));
  const focused = document.activeElement;
  const keys = finePointer();
  let i = 0;
  for (const b of page.buttons) {
    const t = byId.get(b.id);
    if (!t) continue;
    if (grid.children[i] !== t) grid.insertBefore(t, grid.children[i] || null);
    t.style.setProperty("--i", String(i));
    if (!t.classList.contains("tile--widget")) {
      let k = t.querySelector(".tile-kbd");
      if (!k && i < 9 && keys) {
        k = h("span", { class: "tile-kbd", "aria-hidden": "true" });
        t.insertBefore(k, t.querySelector(".tile-edit"));
      }
      if (k) k.textContent = i < 9 ? String(i + 1) : "";
      if (t.dataset.tip) t.dataset.tip = t.dataset.tip.replace(/\|\d$/, "") + (i < 9 && keys ? `|${i + 1}` : "");
    }
    i++;
  }
  const add = grid.querySelector(".tile--add");
  if (add) grid.append(add);
  if (focused?.isConnected && focused !== document.activeElement) focused.focus({ preventScroll: true });
}

function emptyCellAt(e) {
  if (!state.editing || !freeCapable() || e.target !== els.grid) return null;
  const g = els.grid.getBoundingClientRect();
  const step = gridStep();
  const x = Math.floor((e.clientX - g.left) / step);
  const y = Math.floor((e.clientY - g.top) / step);
  if ((e.clientX - g.left) - x * step > state.cell || (e.clientY - g.top) - y * step > state.cell) return null;
  if (x < 0 || y < 0 || x >= state.cols) return null;
  const layout = isFreePage() ? restLayout() : measuredLayout();
  for (const [id, p] of layout) if (id !== "+add" && x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h) return null;
  return [x, y];
}

let hotCell = null;
function markCell(cell) {
  const key = cell ? cell.join() : "";
  if (key === (hotCell?.key || "")) return;
  hotCell?.el?.classList.remove("is-hot");
  const el = cell && els.guides?.children[cell[1] * (state.cols || 4) + cell[0]];
  el?.classList.add("is-hot");
  hotCell = cell ? { key, el } : null;
  els.grid?.classList.toggle("on-cell", Boolean(cell));
}

function addAtCell(cell) {
  const page = currentPage();
  if (!page) return;
  markCell(null);
  openButtonEditor({
    pageId: page.id,
    at: cell,
    prepare: () => {
      if (!isFreePage(page) && currentPage() === page) placeButtons(page.id, positionsOf(measuredLayout()));
    },
  });
}

function paintGuides() {
  const g = els.guides;
  if (!g) return;
  if (!state.editing || !els.grid) {
    if (g.childElementCount) g.replaceChildren();
    return;
  }
  const gap = css("--gap") || 12;
  const step = (state.cell || 120) + gap;
  const rows = Math.max(2, Math.round((els.grid.scrollHeight + gap) / step) + 1);
  const n = (state.cols || 4) * rows;
  if (g.childElementCount === n) return;
  g.replaceChildren(...Array.from({ length: n }, () => h("i")));
  hotCell = null;
}

function tileFor(b, i) {
  const a = b.action || {};
  const isWidget = a.type === "widget";
  const label = b.label || (isWidget ? "" : describeAction(a));
  const pageName = (id) => pages().find((p) => p.id === id)?.name;
  const desc = isWidget ? "" : describeAction(a, { pageName });
  const hidden = hiddenHere(b.id);
  const holds = holdOf(b);
  const held = holds ? tr`Przytrzymaj: ${describeAction(holds, { pageName })}` : "";
  const tile = h("div", {
    class: `tile${isWidget ? " tile--widget" : ""}${b.appIcon ? " tile--app" : ""}${hidden ? " is-hidden-here" : ""}`,
    role: isWidget || state.editing ? "group" : "button",
    tabindex: "0",
    "aria-label": isWidget ? label || ACTION_TYPES.widget.label : label,
    "aria-description": [desc !== label && desc, held].filter(Boolean).join(". ") || null,
    "data-tip": isWidget ? null : `${desc || label}${held ? ` · ${held}` : ""}${i < 9 && finePointer() ? `|${i + 1}` : ""}`,
    "data-tip-delay": "700",
    dataset: { id: b.id, size: b.size || "1x1", ...(a.type === "media" ? { media: a.key } : {}) },
    style: { "--accent": accentVar(b.color), "--i": String(i) },
  });
  applySpan(tile);

  if (isWidget) {
    const w = createWidget(a.widget);
    w.el.inert = Boolean(state.editing);
    widgets.push(w);
    tile.append(w.el);
  } else {
    const ic = tileIcon(b);
    const detail = b.label ? actionDetail(a, b.label, { pageName }) : null;
    const sub = h("span", { class: `tile-sub${detail?.mono ? " is-mono" : ""}`, "aria-hidden": "true", text: detail?.text || "" });
    tile.append(
      h("span", { class: "tile-state", "aria-hidden": "true" }),
      h("span", { class: "tile-ring", "aria-hidden": "true" }),
      h("span", { class: "tile-body" }, ic, b.label ? h("span", { class: "tile-text" }, h("span", { class: "tile-label", text: b.label }), sub) : null)
    );
    if (holds) tile.append(h("span", { class: "tile-second", "aria-hidden": "true" }));
    if (a.type === "terminal") tile.dataset.kind = "term";
    if (b.confirm) tile.append(h("span", { class: "tile-badge", "data-tip": tr("Z potwierdzeniem"), "aria-hidden": "true" }, icon("shield-check")));
    if (a.type === "macro") tile.append(h("span", { class: "tile-badge left", "data-tip": "Preset", "aria-hidden": "true" }, icon("workflow")));
    if (a.type === "page") tile.append(h("span", { class: "tile-badge", "data-tip": tr("Przejście do strony"), "aria-hidden": "true" }, icon("arrow-right")));
    if (a.type === "media" && a.key === "playpause") tile.append(h("span", { class: "eq", "aria-hidden": "true" }, h("i"), h("i"), h("i")));
    if (i < 9 && finePointer()) tile.append(h("span", { class: "tile-kbd", "aria-hidden": "true", text: String(i + 1) }));
    if (slideKind(b)) {
      tile.dataset.slide = slideKind(b);
      tile.setAttribute("aria-description", tr`${desc}. Przytrzymaj i przesuń w pionie, aby regulować`);
    }
    decorateTile(tile, b);
  }

  tile.append(
    h(
      "span",
      { class: "tile-edit" },
      h("button", { class: "tile-del", type: "button", tabindex: "-1", "aria-label": tr`Usuń ${label}`, "data-tip": tr("Usuń"), onClick: (e) => { e.stopPropagation(); removeTile(b.id); } }, icon("x")),
      h("button", { class: "tile-pen", type: "button", tabindex: "-1", "aria-label": tr`Edytuj ${label}`, "data-tip": tr("Edytuj"), onClick: (e) => { e.stopPropagation(); openButtonEditor({ buttonId: b.id }); } }, icon("pencil")),
      h("button", { class: "tile-size", type: "button", tabindex: "-1", "aria-label": tr`Rozmiar ${label}: ${sizeLabel(b.size)}`, "data-tip": tr("Ciągnij, aby zmienić rozmiar (albo kliknij)"), onPointerdown: (e) => startResize(e, tile, b.id), onClick: (e) => e.stopPropagation() }, icon("move-diagonal-2")),
      hidden ? h("button", { class: "tile-hid fx", type: "button", tabindex: "-1", "aria-label": tr`Pokaż ${label} na tym urządzeniu`, "data-tip": tr("Ukryty na tym urządzeniu. Kliknij, aby pokazać"), onClick: (e) => { e.stopPropagation(); toggleTileHere(b); } }, icon("eye-off"), h("span", { text: tr("Ukryty tutaj") })) : null
    )
  );
  return tile;
}

function addTile() {
  return h(
    "button",
    { class: "tile tile--add", type: "button", "aria-label": tr("Dodaj przycisk"), onClick: () => openButtonEditor({ pageId: currentPage()?.id }) },
    h("span", { class: "tile-body" }, h("span", { class: "tile-icon", "aria-hidden": "true" }, icon("plus")), h("span", { class: "tile-label", text: tr("Dodaj") }))
  );
}

function emptyState() {
  return h(
    "div",
    { class: "empty page-empty" },
    h("div", { class: "page-empty-art", "aria-hidden": "true" }, h("img", { src: "/img/empty-page.jpg", alt: "", decoding: "async" })),
    h("div", { class: "empty-icon" }, icon("layout-grid")),
    h("h3", { text: tr("Ta strona jest pusta") }),
    h("p", { text: tr("Dodaj pierwszy przycisk: aplikację, skrót klawiszowy, sterowanie muzyką albo widżet.") }),
    h(
      "div",
      { class: "empty-actions" },
      h("button", { class: "btn btn-primary", type: "button", onClick: () => openButtonEditor({ pageId: currentPage()?.id }) }, icon("plus"), tr("Dodaj przycisk")),
      h("button", { class: "btn btn-soft", type: "button", onClick: () => openAppPicker() }, icon("app-window"), tr("Aplikacje z komputera"))
    )
  );
}

export function renderGrid({ enter = false } = {}) {
  const grid = els.grid;
  if (!grid) return;
  for (const w of widgets) w.destroy?.();
  widgets = [];
  const page = currentPage();
  const all = page?.buttons || [];
  const shown = all.filter((b) => !hiddenHere(b.id));
  const buttons = state.editing ? all : shown;
  document.documentElement.classList.toggle("page-has-np", shown.some((b) => b.action?.type === "widget" && b.action.widget === "nowplaying"));
  layoutGrid({ flipTiles: false });

  if (!buttons.length && !state.editing) {
    grid.classList.add("is-empty");
    grid.replaceChildren(emptyState());
  } else {
    grid.classList.remove("is-empty");
    const tiles = buttons.map(tileFor);
    if (state.editing) tiles.push(addTile());
    grid.replaceChildren(...tiles);
    if (freeOn()) placeTiles();
  }
  hotCell = null;
  grid.classList.remove("on-cell");
  grid.setAttribute("aria-label", page ? tr`Strona ${page.name}` : tr("Przyciski"));
  if (els.pageTitle) {
    els.pageTitle.replaceChildren(...[page ? h("span", { class: "page-title-ico", "aria-hidden": "true" }, icon(pageIconName(page))) : null, h("span", { text: page?.name || "" })].filter(Boolean));
  }
  if (els.pageCount) rollText(els.pageCount, contentsText(shown));
  syncEditOverlay();
  requestAnimationFrame(paintGuides);
  emit("grid-rendered", { page });

  if (enter && !reduceMotion()) {
    grid.classList.remove("enter");
    void grid.offsetWidth;
    grid.classList.add("enter");
    clearTimeout(grid._enterT);
    grid._enterT = setTimeout(() => grid.classList.remove("enter"), 900);
  }
}

function syncEditOverlay() {
  els.grid?.querySelectorAll(".tile-del, .tile-pen, .tile-size, .tile-hid").forEach((b) => {
    b.tabIndex = state.editing ? 0 : -1;
    b.toggleAttribute("aria-hidden", !state.editing);
  });
}

export function goToPage(index, { focus = false, swipeDir = 0, quiet = false, instant = false } = {}) {
  const list = viewPages();
  if (!list.length) return;
  index = (index + list.length) % list.length;
  if (index === state.pageIndex) return;
  const dir = swipeDir ? (swipeDir > 0 ? "next" : "prev") : index > state.pageIndex ? "next" : "prev";
  state.pageIndex = index;
  setPref("lastPage", list[index].id);
  selectTab(index);
  if (!quiet) haptic(6);

  const sign = dir === "next" ? 1 : -1;
  if (instant) {
    switching?.cancel();
    switching = null;
    renderGrid();
  } else if (swipeDir) {
    switching?.cancel();
    switching = null;
    renderGrid();
    animate(els.grid, [{ opacity: 1 }, { opacity: 1 }], { duration: 1 });
    els.grid.getAnimations().forEach((a) => a.cancel());
    enterPage(sign, 0.6);
  } else {
    switchPage(sign);
  }
  if (focus) requestAnimationFrame(() => els.tabHosts.find((t) => t.offsetParent)?.querySelector('.tab[aria-selected="true"]')?.focus());
}

let switching = null;

function switchPage(sign) {
  const grid = els.grid;
  switching?.cancel();
  switching = null;
  if (!grid || reduceMotion()) {
    renderGrid();
    return;
  }
  const out = grid.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translate3d(${-sign * 14}px, 0, 0)` }], { duration: 80, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" });
  switching = out;
  out.finished.then(
    () => {
      if (switching !== out) return;
      switching = null;
      renderGrid();
      out.cancel();
      enterPage(sign);
    },
    () => {}
  );
}

function enterPage(sign, scale = 1) {
  if (reduceMotion()) return;
  const dx = 18 * sign * scale;
  [...els.grid.children].slice(0, 24).forEach((tile, i) => {
    tile.animate([{ opacity: 0, transform: `translate3d(${dx}px, 0, 0) scale(0.98)` }, { opacity: 1, transform: "none" }], {
      duration: 180,
      delay: Math.min(i, 8) * 5,
      easing: EASE.out,
      fill: "backwards",
    });
  });
  for (const el of [els.pageTitle, els.pageCount]) {
    el?.animate([{ opacity: 0, transform: `translate3d(${dx * 0.5}px, 0, 0)` }, { opacity: 1, transform: "none" }], { duration: 200, easing: EASE.out });
  }
}

export function setEditing(on) {
  if (state.editing === on) return;
  if (on && isGuest()) return;
  state.editing = on;
  document.documentElement.classList.toggle("editing", on);
  haptic(on ? [8, 30, 8] : 8);
  renderTabs();
  renderGrid();
  paintGuides();
  if (on) showEditBar();
  else hideEditBar();
  if (on && !finePointer() && !state.prefs.editHint) {
    setPref("editHint", true);
    toast(tr("Dotknij kafelka, aby go zmienić. Przytrzymaj, aby przesunąć."), { type: "info", icon: "move" });
  }
  emit("editing", on);
}

function showEditBar() {
  els.editBar?.remove();
  els.editBar = h(
    "div",
    { class: "edit-bar", role: "toolbar", "aria-label": tr("Tryb edycji") },
    h("span", { class: "edit-bar-text" }, icon("move"), h("span", { text: finePointer() ? tr("Przeciągnij kafelek, aby go przesunąć, a róg, aby zmienić rozmiar") : tr("Dotknij kafelka, aby go zmienić, albo przytrzymaj, aby przesunąć") })),
    h("button", { class: "btn btn-soft btn-sm", type: "button", "data-tip": tr("Nowy przycisk|N"), onClick: () => openButtonEditor({ pageId: currentPage()?.id }) }, icon("plus"), h("span", { class: "btn-text", text: tr("Przycisk") })),
    h("button", { class: "btn btn-soft btn-sm", type: "button", "data-tip": tr("Dodaj aplikacje z komputera"), onClick: () => openAppPicker() }, icon("app-window"), h("span", { class: "btn-text", text: tr("Aplikacje") })),
    h("button", { class: "btn btn-soft btn-sm", type: "button", "data-tip": tr("Nazwa, ikona i kolejność stron"), onClick: () => openPageDialog(currentPage()?.id) }, icon("layers"), h("span", { class: "btn-text", text: tr("Strona") })),
    h("button", { class: "btn btn-primary btn-sm", type: "button", onClick: () => setEditing(false) }, icon("check"), tr("Gotowe"))
  );
  document.body.append(els.editBar);
}

function hideEditBar() {
  const bar = els.editBar;
  els.editBar = null;
  if (!bar) return;
  const a = animate(bar, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(16px)" }], { duration: 180, easing: "ease-in" });
  Promise.resolve(a.finished).catch(() => {}).then(() => bar.remove());
}

function removeTile(id) {
  const hit = findButton(id);
  if (!hit) return;
  const tile = els.grid.querySelector(`.tile[data-id="${CSS.escape(id)}"]`);
  const name = hit.button.label || describeAction(hit.button.action);
  haptic(12);
  const doDelete = () => {
    const undo = deleteButton(id);
    toast(tr`Usunięto „${name}”`, { type: "info", icon: "trash-2", action: { label: tr("Cofnij"), onClick: undo } });
  };
  if (!tile || reduceMotion()) return doDelete();
  const others = [...els.grid.children].filter((t) => t !== tile);
  const a = animate(tile, [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(0.8)" }], { duration: 170, easing: "ease-in" });
  Promise.resolve(a.finished).catch(() => {}).then(() => {
    const first = new Map(others.map((el) => [el, el.getBoundingClientRect()]));
    tile.remove();
    for (const [el, r] of first) {
      const n = el.getBoundingClientRect();
      if (Math.abs(r.left - n.left) > 1 || Math.abs(r.top - n.top) > 1) {
        el.animate([{ transform: `translate(${r.left - n.left}px, ${r.top - n.top}px)` }, { transform: "none" }], { duration: 300, easing: EASE.out });
      }
    }
    setTimeout(doDelete, 310);
  });
}

const holdOf = (b) => (b.hold && !isGuest() && b.action?.type !== "widget" && !slideKind(b) ? b.hold : null);

function runHold(tile, b) {
  const mark = tile.querySelector(".tile-second");
  if (mark) animate(mark, [{ transform: "scaleX(1)" }, { transform: "scaleX(2.6)" }, { transform: "scaleX(1)" }], { duration: 420, easing: EASE.out });
  return runButton(holdButton(b), { tile, source: "hold" });
}

function taskItems(id) {
  const t = taskOf(id);
  if (!t) return [];
  const show = showResult(id);
  return [
    { label: show.label, iconNode: icon("list-checks"), onClick: show.onClick },
    t.state === "run" ? { label: tr("Zatrzymaj"), iconNode: icon("square"), onClick: () => api(`/tasks/${encodeURIComponent(id)}`, { method: "DELETE" }).catch((err) => toast(tr("Nie udało się zatrzymać"), { type: "err", detail: err.message })) } : null,
    t.state === "fail" ? { label: tr("Uruchom ponownie"), iconNode: icon("rotate-cw"), onClick: () => runButton(buttonOf(id), { source: "menu", again: true }) } : null,
  ].filter(Boolean);
}

function tileVariants(tile, b) {
  const a = b.action || {};
  const run = (action, what) => runButton({ ...b, id: "", label: `${b.label || describeAction(a)}: ${what}`, action, confirm: false }, { tile, source: "menu" });
  const item = (label, ico, action, extra = {}) => ({ label, iconNode: icon(ico), onClick: () => run(action, lowerFirst(label)), ...extra });
  const out = [];
  if (a.type === "open" && !a.close) {
    if (/^https?:\/\//i.test(a.target || "")) {
      out.push({ label: finePointer() ? tr("Otwórz w tej przeglądarce") : tr("Otwórz na tym urządzeniu"), iconNode: icon("external-link"), onClick: () => window.open(a.target, "_blank", "noopener") });
    } else {
      const running = state.live.liveApps.has(b.id);
      if (running && a.focus !== false) out.push(item(tr("Nowe okno"), "app-window", { ...a, focus: false }));
      if (can("admin")) out.push(item(tr("Jako administrator"), "shield", { type: "open", target: a.target, ...(a.args ? { args: a.args } : {}), admin: true }));
      if (running) {
        out.push(item(tr("Zamknij"), "circle-x", { type: "open", target: a.target, close: true }));
        out.push(item(tr("Wymuś zamknięcie"), "x", { type: "open", target: a.target, close: true, force: true }, { danger: true }));
      }
    }
  } else if (a.type === "terminal") {
    if (can("admin")) out.push(a.admin ? item(tr("Bez administratora"), "terminal", { ...a, admin: false }) : item(tr("Jako administrator"), "shield", { ...a, admin: true }));
    if (a.window !== "window") out.push(item(tr("W nowym oknie"), "app-window", { ...a, window: "window" }));
    for (const sh of TERM_SHELLS.filter((x) => x.value !== "auto" && x.value !== (a.shell || "auto"))) out.push(item(tr`W powłoce ${sh.label}`, sh.icon, { ...a, shell: sh.value }));
  } else if (a.type === "service") {
    const st = state.live.services?.[a.name];
    if (st !== "running") out.push(item(tr("Włącz"), "play", { ...a, op: "start" }));
    if (st !== "stopped") out.push(item(tr("Wyłącz"), "square", { ...a, op: "stop" }));
    if (st === "running") out.push(item(tr("Uruchom ponownie"), "rotate-cw", { ...a, op: "restart" }));
  } else if (a.type === "task") {
    out.push(...taskItems(b.id));
  } else if (a.type === "macro" && presetActive(b.id)) {
    out.push({ label: tr("Wróć do stanu sprzed presetu"), iconNode: icon("undo-2"), onClick: () => presetRestoreDialog(b, { tile }) });
  }
  return out;
}

function openTileMenu(tile, b) {
  if (isGuest()) return;
  const otherPages = pages().filter((p) => p.id !== currentPage()?.id);
  const holds = holdOf(b);
  const variants = [
    ...(holds ? [{ label: describeAction(holds, { pageName: (id) => pages().find((p) => p.id === id)?.name }), iconNode: icon(actionIcon(holds)), onClick: () => runHold(tile, b) }, ...taskItems(holdButton(b).id)] : []),
    ...tileVariants(tile, b),
  ];
  openMenu(tile, [
    { head: h("span", { class: "menu-title" }, icon(buttonIconName(b)), h("span", { text: b.label || describeAction(b.action) })) },
    b.action?.type !== "widget" ? { label: tr("Uruchom"), iconNode: icon("play"), onClick: () => runButton(b, { tile }) } : null,
    ...variants,
    variants.length ? "sep" : null,
    { label: tr("Edytuj"), iconNode: icon("pencil"), onClick: () => openButtonEditor({ buttonId: b.id }) },
    { label: tr("Duplikuj"), iconNode: icon("copy"), onClick: () => {
      const copy = duplicateButton(b.id);
      if (copy) toast(tr("Zduplikowano przycisk"), { type: "ok", icon: "copy" });
    } },
    { label: tr`Rozmiar… (${sizeLabel(b.size)})`, iconNode: icon("scaling"), onClick: () => openSizePicker(tile, b.id) },
    otherPages.length
      ? { label: tr("Przenieś na stronę…"), iconNode: icon("arrow-right"), onClick: () => {
          openMenu(tile, otherPages.map((p) => ({ label: p.name, iconNode: icon(pageIconName(p)), onClick: () => {
            const undo = moveButtonToPage(b.id, p.id);
            toast(tr`Przeniesiono na stronę „${p.name}”`, { type: "ok", icon: "arrow-right", action: { label: tr("Cofnij"), onClick: undo } });
          } })), { title: tr("Przenieś na stronę") });
        } }
      : null,
    canTailor() ? { label: hiddenHere(b.id) ? tr("Pokaż na tym urządzeniu") : tr("Ukryj na tym urządzeniu"), iconNode: icon(hiddenHere(b.id) ? "eye" : "eye-off"), onClick: () => toggleTileHere(b) } : null,
    canTailor() ? { label: tr("Na urządzeniach…"), iconNode: icon("smartphone"), onClick: () => openTileDevices(tile, b) } : null,
    { label: state.editing ? tr("Zakończ edycję") : tr("Tryb edycji"), iconNode: icon("layout-grid"), onClick: () => setEditing(!state.editing) },
    "sep",
    { label: tr("Usuń"), iconNode: icon("trash-2"), danger: true, onClick: () => removeTile(b.id) },
  ], { title: b.label || tr("Przycisk") });
}

function setTileSize(tile, size, { animated = true } = {}) {
  const change = () => {
    tile.dataset.size = size;
    if (freeOn() && tile.dataset.id) pinTile(tile.dataset.id);
    else applySpan(tile);
    tile.style.setProperty("--size-label", `"${sizeLabel(size)}"`);
  };
  if (!animated || (tile.dataset.size === size && !freeOn()) || !els.grid) return change();
  const others = [...els.grid.children].filter((t) => t !== tile && t.classList.contains("tile"));
  if (others.length > 80) return change();
  flip(others, change, { duration: 260 });
}

function saveSize(id, size) {
  let undo;
  if (freeOn()) {
    undo = placeButtons(currentPage().id, positionsOf(pinTile(id)), { resize: { id, size } });
    if (undo) syncTileOrder();
  } else undo = resizeButton(id, size);
  if (!undo) return;
  haptic(8);
  toast(tr`Rozmiar ${sizeLabel(size)}`, { type: "ok", icon: "scaling", duration: 2600, action: { label: tr("Cofnij"), onClick: undo } });
  requestAnimationFrame(paintGuides);
}

function startResize(e, tile, id) {
  if (e.button !== 0 || !state.editing) return;
  e.preventDefault();
  e.stopPropagation();
  const handle = e.currentTarget;
  try {
    handle.setPointerCapture(e.pointerId);
  } catch {
  }
  const r = tile.getBoundingClientRect();
  const gap = css("--gap") || 12;
  const step = (state.cell || r.width) + gap;
  const start = tile.dataset.size || "1x1";
  let size = start;
  let moved = false;
  const sx = e.clientX;
  const sy = e.clientY;
  tile.classList.add("is-resizing");
  setTileSize(tile, start, { animated: false });

  const move = (ev) => {
    if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
    moved = true;
    const w = clamp(Math.round((ev.clientX - r.left + gap) / step), 1, Math.min(MAX_SPAN, state.cols || MAX_SPAN));
    const hh = clamp(Math.round((ev.clientY - r.top + gap) / step), 1, MAX_SPAN);
    const next = `${w}x${hh}`;
    if (next === size) return;
    size = next;
    setTileSize(tile, size);
    haptic(4);
    paintGuides();
  };
  const end = (ev) => {
    handle.removeEventListener("pointermove", move);
    handle.removeEventListener("pointerup", end);
    handle.removeEventListener("pointercancel", end);
    tile.classList.remove("is-resizing");
    if (ev.type === "pointercancel") {
      setTileSize(tile, start);
      return;
    }
    if (!moved) {
      openSizePicker(tile, id);
      return;
    }
    if (size !== start) saveSize(id, size);
  };
  handle.addEventListener("pointermove", move);
  handle.addEventListener("pointerup", end);
  handle.addEventListener("pointercancel", end);
}

function openSizePicker(tile, id) {
  const hit = findButton(id);
  if (!hit) return;
  const start = hit.button.size || "1x1";
  let picked = false;
  openPopover({
    anchor: tile,
    title: tr("Rozmiar kafelka"),
    className: "size-pop",
    content: (ctrl) => {
      const picker = createSizePicker({
        value: start,
        cols: state.cols || MAX_SPAN,
        onPreview: (sz) => setTileSize(tile, sz),
        onPick: (sz) => {
          picked = true;
          setTileSize(tile, sz);
          ctrl.close();
          if (sz !== start) saveSize(id, sz);
        },
      });
      if (finePointer()) requestAnimationFrame(() => picker.focus());
      return h("div", { class: "size-pop-body" }, picker.el, h("p", { class: "field-hint", text: finePointer() ? tr("Najedź i kliknij. W trybie edycji możesz też ciągnąć róg kafelka.") : tr("Dotknij pola: szerokość × wysokość w kratkach siatki.") }));
    },
    onClose: () => {
      if (!picked) setTileSize(tile, start);
    },
  });
}

const LONG_PRESS = 480;
const SLIDE_HOLD = 300;
const HOLD_CONFIRM = 900;
let press = null;
let suppressClick = false;
let swipe = null;
let drag = null;
let slide = null;
let hold = null;
let holdHintAt = 0;

function tileFromEvent(e) {
  const tile = e.target.closest(".tile[data-id]");
  return tile && els.grid.contains(tile) ? tile : null;
}

function swallowNextClick() {
  suppressClick = true;
  setTimeout(() => (suppressClick = false), 400);
}

function trackSwipe(e) {
  if (e.pointerType !== "mouse" && !state.editing && !swipe?.on) swipe = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, on: false, dx: 0, samples: [] };
}

function onPointerDown(e) {
  if (e.button !== 0) return;
  const tile = tileFromEvent(e);
  if (e.target.closest(".tile-edit button, .widget button, .widget .slider, .widget .seek")) return;

  trackSwipe(e);

  if (!tile) return;
  const id = tile.dataset.id;
  if (!tile.classList.contains("tile--widget")) ripple(tile, e);
  const button = findButton(id)?.button;
  const touch = e.pointerType !== "mouse";

  press = { tile, id, x: e.clientX, y: e.clientY, t: performance.now(), long: false, pointerId: e.pointerId, type: e.pointerType, slide: !state.editing && Boolean(tile.dataset.slide) };
  if (state.editing) {
    if (touch) press.timer = setTimeout(() => startDrag(e), 220);
  } else if (touch && button && wantsHoldConfirm(button)) {
    press.hold = true;
    press.timer = setTimeout(() => startHold(tile, button, e.pointerId), 90);
  } else if (touch && press.slide) {
    press.timer = setTimeout(() => beginSlide(e), SLIDE_HOLD);
  } else if ((touch || (button && holdOf(button))) && !isGuest()) {
    press.timer = setTimeout(() => {
      if (!press) return;
      press.long = true;
      haptic(22);
      if (!button) return;
      if (holdOf(button)) runHold(tile, button);
      else openTileMenu(tile, button);
    }, LONG_PRESS);
  }
}

function onPointerMove(e) {
  if (drag) return moveDrag(e);
  if (state.editing && e.pointerType === "mouse" && !press) markCell(emptyCellAt(e));
  if (slide) {
    if (e.pointerId === slide.pointerId) slide.ctl.move(e);
    return;
  }
  if (swipe?.on) {
    if (e.pointerId === swipe.id) followSwipe(e);
    return;
  }
  if (press && e.pointerId === press.pointerId) {
    const dx = e.clientX - press.x;
    const dy = e.clientY - press.y;
    const dist = Math.hypot(dx, dy);
    if (state.editing && dist > 6) return startDrag(e);
    if (press.type === "mouse" && press.slide && Math.abs(dy) > 6 && Math.abs(dy) > Math.abs(dx)) return beginSlide(e);
    if (dist > 10) {
      clearTimeout(press.timer);
      if (hold && !hold.done) cancelHold(false);
      if (!state.editing) press = null;
    }
  }
  if (swipe && !swipe.on && e.pointerId === swipe.id) {
    const dx = e.clientX - swipe.x;
    const dy = e.clientY - swipe.y;
    if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.3 && !dialogOpen()) beginSwipe(e);
    else if (Math.abs(dy) > 24) swipe = null;
  }
}

function onPointerUp(e) {
  if (drag) return endDrag(e);
  if (slide && e.pointerId === slide.pointerId) {
    slide.ctl.end();
    slide = null;
    swallowNextClick();
    return;
  }
  if (hold && e.pointerId === hold.pointerId) {
    if (!hold.done) cancelHold(true);
    hold = null;
    swallowNextClick();
  }
  if (press) {
    clearTimeout(press.timer);
    if (press.long) swallowNextClick();
    if (press.hold && !suppressClick) {
      holdHint(press.tile);
      swallowNextClick();
    }
    press = null;
  }
  if (swipe && e.pointerId === swipe.id) {
    if (swipe.on) endSwipe(e);
    swipe = null;
  }
}

function onPointerCancel(e) {
  if (drag) cancelDrag();
  if (slide) {
    slide.ctl.cancel();
    slide = null;
  }
  if (hold && !hold.done) cancelHold(false);
  hold = null;
  if (press) clearTimeout(press.timer);
  press = null;
  if (swipe?.on && (!e || e.pointerId === swipe.id)) springBack();
  swipe = null;
}

function onTouchMove(e) {
  if (slide || swipe?.on || hold) e.preventDefault();
}

function onClick(e) {
  if (suppressClick) {
    suppressClick = false;
    e.stopPropagation();
    e.preventDefault();
    return;
  }
  const tile = tileFromEvent(e);
  if (!tile) {
    const cell = emptyCellAt(e);
    if (cell) addAtCell(cell);
    return;
  }
  if (e.target.closest(".tile-edit button, .widget button, .widget .slider, .widget .seek")) return;
  const hit = findButton(tile.dataset.id);
  if (!hit) return;
  if (state.editing) {
    openButtonEditor({ buttonId: hit.button.id });
    return;
  }
  if (hit.button.action?.type === "widget") return;
  runButton(hit.button, { tile });
}

function onWheel(e) {
  if (state.editing || e.ctrlKey || !finePointer()) return;
  const tile = tileFromEvent(e);
  if (!tile?.dataset.slide) return;
  const hit = findButton(tile.dataset.id);
  if (hit) wheelSlide(tile, hit.button, e);
}

function beginSlide(e) {
  if (!press || slide) return;
  const { tile, id, pointerId } = press;
  clearTimeout(press.timer);
  press = null;
  swipe = null;
  const hit = findButton(id);
  const ctl = hit && startSlide(tile, hit.button, e);
  if (!ctl) return;
  slide = { tile, ctl, pointerId };
  try {
    els.grid.setPointerCapture(pointerId);
  } catch {
  }
}

function wantsHoldConfirm(b) {
  return state.prefs.holdConfirm && !holdOf(b) && b.confirm && SERVER_TYPES.includes(b.action?.type);
}

function startHold(tile, button, pointerId) {
  if (!press || press.tile !== tile) return;
  const fill = h("span", { class: "tile-hold", "aria-hidden": "true" }, h("i"));
  tile.append(fill);
  tile.classList.add("is-holding");
  haptic(8);
  const anim = reduceMotion() ? null : fill.firstChild.animate([{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], { duration: HOLD_CONFIRM - 90, easing: "cubic-bezier(0.4, 0, 0.6, 1)", fill: "forwards" });
  hold = {
    tile,
    button,
    pointerId,
    anim,
    fill,
    done: false,
    timer: setTimeout(() => {
      if (!hold || hold.tile !== tile) return;
      hold.done = true;
      press = null;
      haptic([14, 40, 24]);
      tile.classList.remove("is-holding");
      const a = animate(fill, [{ opacity: 1 }, { opacity: 0 }], { duration: 320, easing: "ease-out" });
      Promise.resolve(a.finished).catch(() => {}).then(() => fill.remove());
      runButton(button, { tile, skipConfirm: true });
    }, HOLD_CONFIRM - 90),
  };
}

function cancelHold(released) {
  const hd = hold;
  if (!hd) return;
  clearTimeout(hd.timer);
  hd.tile.classList.remove("is-holding");
  const remove = () => hd.fill.remove();
  if (hd.anim && hd.anim.playState !== "finished") {
    hd.anim.updatePlaybackRate(-3);
    hd.anim.finished.catch(() => {}).then(remove);
  } else remove();
  if (released) holdHint(hd.tile);
  hold = null;
}

function holdHint(tile) {
  if (Date.now() - holdHintAt < 4000) return;
  holdHintAt = Date.now();
  animate(tile, [{ transform: "translateX(0)" }, { transform: "translateX(-4px)" }, { transform: "translateX(4px)" }, { transform: "translateX(0)" }], { duration: 260 });
  toast(tr("Przytrzymaj, aby wykonać"), { type: "info", icon: "hand", detail: tr("Przycisk z potwierdzeniem wykonuje się po przytrzymaniu (Ustawienia > Wygląd i działanie)."), duration: 2600 });
}

function beginSwipe(e) {
  if (viewPages().length < 1 || !swipe) return;
  swipe.on = true;
  if (press) clearTimeout(press.timer);
  if (hold && !hold.done) cancelHold(false);
  press = null;
  if (switching) {
    switching.cancel();
    switching = null;
    renderGrid();
  }
  els.grid.classList.add("is-swiping");
  try {
    els.grid.setPointerCapture(swipe.id);
  } catch {
  }
  followSwipe(e);
}

function followSwipe(e) {
  const s = swipe;
  const raw = e.clientX - s.x;
  const w = els.grid.clientWidth || window.innerWidth;
  const dx = viewPages().length > 1 ? raw * 0.92 : Math.sign(raw) * w * 0.12 * (1 - Math.exp(-Math.abs(raw) / (w * 0.25)));
  s.dx = dx;
  const now = performance.now();
  s.samples.push({ x: e.clientX, t: now });
  while (s.samples.length > 2 && now - s.samples[0].t > 90) s.samples.shift();
  els.grid.style.transform = `translate3d(${dx.toFixed(1)}px, 0, 0)`;
  els.grid.style.opacity = String(1 - Math.min(0.45, (Math.abs(dx) / w) * 0.7));
}

function endSwipe(e) {
  const s = swipe;
  const w = els.grid.clientWidth || window.innerWidth;
  const first = s.samples[0];
  const v = first ? (e.clientX - first.x) / Math.max(1, performance.now() - first.t) : 0;
  const dx = s.dx;
  const commit = viewPages().length > 1 && (Math.abs(dx) > w * 0.22 || (Math.abs(v) > 0.35 && Math.abs(dx) > 30 && Math.sign(v) === Math.sign(dx)));
  swallowNextClick();
  if (!commit) return springBack();
  const dir = dx < 0 ? 1 : -1;
  const from = { transform: els.grid.style.transform, opacity: els.grid.style.opacity || "1" };
  els.grid.style.transform = "";
  els.grid.style.opacity = "";
  const out = animate(els.grid, [from, { transform: `translate3d(${-dir * w * 0.4}px, 0, 0)`, opacity: 0 }], { duration: Math.max(90, 170 - Math.abs(v) * 40), easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" });
  Promise.resolve(out.finished)
    .catch(() => {})
    .then(() => {
      out.cancel?.();
      els.grid.classList.remove("is-swiping");
      goToPage(state.pageIndex + dir, { swipeDir: dir });
    });
}

function springBack() {
  const from = { transform: els.grid.style.transform || "none", opacity: els.grid.style.opacity || "1" };
  els.grid.style.transform = "";
  els.grid.style.opacity = "";
  els.grid.classList.remove("is-swiping");
  if (from.transform !== "none") animate(els.grid, [from, { transform: "none", opacity: 1 }], { duration: 380, easing: EASE.spring });
}

function onContextMenu(e) {
  const tile = tileFromEvent(e);
  if (!tile) return;
  e.preventDefault();
  if (slide || hold || (press && press.type !== "mouse" && (press.slide || press.hold || press.long || holdOf(findButton(press.id)?.button || {})))) return;
  clearTimeout(press?.timer);
  press = null;
  const hit = findButton(tile.dataset.id);
  if (hit) openTileMenu(tile, hit.button);
}

function startDrag(e) {
  if (!press || drag) return;
  const tile = press.tile;
  clearTimeout(press.timer);
  const r = tile.getBoundingClientRect();
  const ghost = tile.cloneNode(true);
  ghost.classList.add("drag-ghost");
  ghost.removeAttribute("data-id");
  Object.assign(ghost.style, { left: `${r.left}px`, top: `${r.top}px`, translate: "0px 0px", width: `${r.width}px`, height: `${r.height}px` });
  document.body.append(ghost);
  tile.classList.add("is-placeholder");
  try {
    els.grid.setPointerCapture(press.pointerId);
  } catch {
  }
  drag = { tile, ghost, id: press.id, ox: press.x - r.left, oy: press.y - r.top, left: r.left, top: r.top, x: e.clientX, y: e.clientY, lastTarget: null, tab: null, scrollT: 0, free: null };
  if (freeCapable()) {
    const rest = isFreePage() ? restLayout() : measuredLayout();
    const from = rest.get(press.id);
    if (from) drag.free = { base: positionsOf(rest), from, maxY: Math.max(from.y, bottomOf(rest, press.id)), layout: null, home: `${from.x},${from.y}` };
  }
  press = null;
  haptic(16);
  animate(ghost, [{ transform: "scale(1)" }, { transform: "scale(1.06) rotate(-1.5deg)" }], { duration: 180, easing: EASE.out, fill: "forwards" });
  moveDrag(e);
}

function moveDrag(e) {
  const d = drag;
  d.x = e.clientX;
  d.y = e.clientY;
  d.ghost.style.translate = `${e.clientX - d.ox - d.left}px ${e.clientY - d.oy - d.top}px`;

  const edge = 70;
  const bottomLimit = window.innerHeight - css("--dock-h") - edge;
  cancelAnimationFrame(d.scrollT);
  if (e.clientY < edge + 40 || e.clientY > bottomLimit) {
    const step = e.clientY < edge + 40 ? -10 : 10;
    const loop = () => {
      window.scrollBy(0, step);
      d.scrollT = requestAnimationFrame(loop);
    };
    d.scrollT = requestAnimationFrame(loop);
  }

  const under = document.elementFromPoint(e.clientX, e.clientY);
  const tab = under?.closest?.(".tab[data-page]");
  if (d.tab && d.tab !== tab) d.tab.classList.remove("drop-target");
  if (tab && tab.dataset.page !== currentPage()?.id) {
    tab.classList.add("drop-target");
    if (d.tab !== tab) haptic(6);
    d.tab = tab;
    return;
  }
  d.tab = null;

  if (d.free) {
    const f = d.free;
    const g = els.grid.getBoundingClientRect();
    const step = gridStep();
    const tx = clamp(Math.round((e.clientX - d.ox - g.left) / step), 0, Math.max(0, state.cols - f.from.w));
    const ty = clamp(Math.round((e.clientY - d.oy - g.top) / step), 0, f.maxY);
    const key = `${tx},${ty}`;
    if (key === d.lastTarget) return;
    const first = d.lastTarget === null;
    d.lastTarget = key;
    f.layout = placeTiles({ at: f.base, pin: { id: d.id, at: [tx, ty] }, swap: f.from, animate: !first });
    paintGuides();
    if (!first) haptic(4);
    return;
  }

  const target = under?.closest?.(".tile[data-id]");
  if (!target || target === d.tile || !els.grid.contains(target)) return;
  const r = target.getBoundingClientRect();
  const before = e.clientX < r.left + r.width / 2;
  const key = `${target.dataset.id}:${before}`;
  if (key === d.lastTarget) return;
  d.lastTarget = key;
  const siblings = [...els.grid.children].filter((x) => x !== d.tile);
  const first = new Map(siblings.map((el) => [el, el.getBoundingClientRect()]));
  if (before) target.before(d.tile);
  else target.after(d.tile);
  const add = els.grid.querySelector(".tile--add");
  if (add) els.grid.append(add);
  for (const [el, r0] of first) {
    const n = el.getBoundingClientRect();
    const dx = r0.left - n.left;
    const dy = r0.top - n.top;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 260, easing: EASE.out });
  }
  haptic(4);
}

function endDrag() {
  const d = drag;
  drag = null;
  cancelAnimationFrame(d.scrollT);
  swallowNextClick();
  const page = currentPage();
  if (d.tab) {
    d.tab.classList.remove("drop-target");
    const to = pages().find((p) => p.id === d.tab.dataset.page);
    d.ghost.remove();
    d.tile.classList.remove("is-placeholder");
    if (to) {
      const undo = moveButtonToPage(d.id, to.id);
      haptic([10, 40, 10]);
      toast(tr`Przeniesiono na stronę „${to.name}”`, { type: "ok", icon: "arrow-right", action: { label: tr("Cofnij"), onClick: undo } });
    }
    return;
  }
  let r = d.tile.getBoundingClientRect();
  const spot = d.free?.layout?.get(d.id);
  if (spot) {
    const gr = els.grid.getBoundingClientRect();
    const step = gridStep();
    r = { left: gr.left + spot.x * step, top: gr.top + spot.y * step };
  }
  const from = d.ghost.style.translate;
  const to = `${r.left - d.left}px ${r.top - d.top}px`;
  d.ghost.style.translate = to;
  const a = animate(d.ghost, [{ transform: "scale(1.06) rotate(-1.5deg)", translate: from }, { transform: "none", translate: to }], { duration: 220, easing: EASE.out });
  Promise.resolve(a.finished).catch(() => {}).then(() => {
    d.ghost.remove();
    d.tile.classList.remove("is-placeholder");
  });
  if (d.free) {
    if (d.free.layout && d.lastTarget !== d.free.home && placeButtons(page.id, positionsOf(d.free.layout))) syncTileOrder();
    else if (!isFreePage()) placeOrFlow();
    requestAnimationFrame(paintGuides);
    return;
  }
  const ids = [...els.grid.querySelectorAll(".tile[data-id]")].map((t) => t.dataset.id);
  const before = page.buttons.map((b) => b.id).join();
  if (ids.join() !== before) {
    reorderButtons(page.id, ids);
    [...els.grid.querySelectorAll(".tile[data-id]")].forEach((t, i) => {
      t.style.setProperty("--i", String(i));
      const k = t.querySelector(".tile-kbd");
      if (k) k.textContent = i < 9 ? String(i + 1) : "";
    });
  }
}

function cancelDrag() {
  const d = drag;
  drag = null;
  cancelAnimationFrame(d.scrollT);
  d.tab?.classList.remove("drop-target");
  d.ghost.remove();
  d.tile.classList.remove("is-placeholder");
  renderGrid();
}

function nearestTile(from, tiles, key) {
  const c = (el) => {
    const r = el.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  };
  const [fx, fy] = c(from);
  const horiz = key === "ArrowLeft" || key === "ArrowRight";
  const sign = key === "ArrowRight" || key === "ArrowDown" ? 1 : -1;
  let best = null;
  let score = Infinity;
  for (const t of tiles) {
    if (t === from) continue;
    const [x, y] = c(t);
    const main = (horiz ? x - fx : y - fy) * sign;
    if (main < 4) continue;
    const side = Math.abs(horiz ? y - fy : x - fx);
    const sc = main + side * 2;
    if (sc < score) {
      score = sc;
      best = t;
    }
  }
  return best;
}

function onKeyDown(e) {
  if (isTyping(e) || dialogOpen() || e.defaultPrevented) return;
  const tile = document.activeElement?.closest?.(".tile");
  const inGrid = tile && els.grid.contains(tile);

  if (inGrid && (e.key === "Enter" || e.key === " ") && e.target === tile) {
    e.preventDefault();
    const second = e.shiftKey && !state.editing && findButton(tile.dataset.id)?.button;
    if (second && holdOf(second)) {
      if (!e.repeat) runHold(tile, second);
    } else if (e.key === "Enter" || !e.repeat) tile.click();
    return;
  }
  if (inGrid && e.key.startsWith("Arrow")) {
    const tiles = [...els.grid.querySelectorAll(".tile")];
    const i = tiles.indexOf(tile);
    const cols = state.cols || 4;
    if (state.editing && e.shiftKey && !e.altKey && tile.dataset.id) {
      e.preventDefault();
      const [w, hh] = parseSize(tile.dataset.size);
      const d = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
      const next = `${clamp(w + d[0], 1, MAX_SPAN)}x${clamp(hh + d[1], 1, MAX_SPAN)}`;
      if (next !== tile.dataset.size) {
        setTileSize(tile, next);
        saveSize(tile.dataset.id, next);
      }
      return;
    }
    if (state.editing && e.altKey && tile.dataset.id && freeCapable()) {
      e.preventDefault();
      const id = tile.dataset.id;
      const rest = isFreePage() ? restLayout() : measuredLayout();
      const p = rest.get(id);
      const d = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
      if (!p || !d) return;
      const nx = clamp(p.x + d[0], 0, state.cols - p.w);
      const ny = clamp(p.y + d[1], 0, Math.max(p.y, bottomOf(rest, id)));
      if (nx === p.x && ny === p.y) return;
      const layout = placeTiles({ at: positionsOf(rest), pin: { id, at: [nx, ny] }, swap: p, animate: true });
      if (placeButtons(currentPage().id, positionsOf(layout))) syncTileOrder();
      requestAnimationFrame(paintGuides);
      return;
    }
    if (state.editing && e.altKey && tile.dataset.id) {
      e.preventDefault();
      const page = currentPage();
      const ids = page.buttons.map((b) => b.id);
      const from = ids.indexOf(tile.dataset.id);
      const to = clamp(from + (e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 1), 0, ids.length - 1);
      if (from === to) return;
      ids.splice(to, 0, ids.splice(from, 1)[0]);
      reorderButtons(page.id, ids, { skipRender: false });
      requestAnimationFrame(() => els.grid.querySelector(`.tile[data-id="${CSS.escape(tile.dataset.id)}"]`)?.focus());
      return;
    }
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[e.key];
    const next = freeOn() ? nearestTile(tile, tiles, e.key) : tiles[clamp(i + delta, 0, tiles.length - 1)];
    if (next) {
      e.preventDefault();
      next.focus();
    }
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;

  if (/^[1-9]$/.test(e.key) && !state.editing) {
    const btns = (currentPage()?.buttons || []).filter((x) => !hiddenHere(x.id));
    const b = btns[Number(e.key) - 1];
    if (b && b.action?.type !== "widget") {
      e.preventDefault();
      const t = els.grid.querySelector(`.tile[data-id="${CSS.escape(b.id)}"]`);
      t?.classList.add("is-kbd");
      setTimeout(() => t?.classList.remove("is-kbd"), 140);
      runButton(b, { tile: t });
    }
  } else if (e.key === "PageDown" || (e.key === "ArrowRight" && !inGrid)) {
    e.preventDefault();
    goToPage(state.pageIndex + 1, { instant: true });
  } else if (e.key === "PageUp" || (e.key === "ArrowLeft" && !inGrid)) {
    e.preventDefault();
    goToPage(state.pageIndex - 1, { instant: true });
  } else if (e.key === "e" || e.key === "E") {
    e.preventDefault();
    setEditing(!state.editing);
  } else if (e.key === "Escape" && state.editing) {
    setEditing(false);
  } else if ((e.key === "n" || e.key === "N") && state.editing) {
    e.preventDefault();
    openButtonEditor({ pageId: currentPage()?.id });
  }
}

const sorters = new Map();

function toggleTileHere(b) {
  const hide = !hiddenHere(b.id);
  const fail = (err) => toast(tr("Nie udało się zapisać"), { type: "err", detail: err.message });
  setHiddenHere(b.id, hide).catch(fail);
  toast(hide ? tr("Ukryto na tym urządzeniu") : tr("Przycisk znów widać na tym urządzeniu"), {
    type: "ok",
    icon: hide ? "eye-off" : "eye",
    detail: hide && !state.editing ? tr("Ukryte przyciski widać w trybie edycji.") : "",
    action: { label: tr("Cofnij"), onClick: () => setHiddenHere(b.id, !hide).catch(fail) },
  });
}

const KIND_ICON = { phone: "smartphone", tablet: "tablet", desktop: "monitor" };

async function openTileDevices(tile, b) {
  let list;
  try {
    list = await listDevices();
  } catch (err) {
    toast(tr("Nie udało się wczytać urządzeń"), { type: "err", detail: err.message });
    return;
  }
  if (!tile.isConnected) return;
  const here = state.device?.id;
  openMenu(tile, [
    { head: h("span", { class: "menu-title is-note", text: tr("Zaznaczone urządzenia pokazują ten przycisk") }) },
    ...list.map((d) => {
      const shown = !d.hidden.includes(b.id);
      return {
        label: d.id === here ? tr`${d.name} (to urządzenie)` : d.name,
        iconNode: icon(KIND_ICON[d.kind] || "monitor"),
        checked: shown,
        onClick: () => {
          const hidden = shown ? [...d.hidden, b.id] : d.hidden.filter((x) => x !== b.id);
          const done = d.id === here ? setHiddenHere(b.id, shown) : patchDevice(d.id, { hidden });
          done.then(
            () => toast(shown ? tr`Ukryto na: ${d.name}` : tr`Widać na: ${d.name}`, { type: "ok", icon: shown ? "eye-off" : "eye" }),
            (err) => toast(tr("Nie udało się zapisać"), { type: "err", detail: err.message })
          );
        },
      };
    }),
  ], { title: tr("Na urządzeniach") });
}

function moveView(from, to) {
  const view = viewPages();
  const p = view[from];
  const target = view[to];
  if (!p || !target || p === target) return;
  if (hasOwnOrder()) {
    const ids = view.map((x) => x.id);
    ids.splice(from, 1);
    ids.splice(to, 0, p.id);
    const rest = pages().map((x) => x.id).filter((id) => !ids.includes(id));
    setOrderHere([...ids, ...rest]).catch((err) => toast(tr("Nie udało się zapisać kolejności"), { type: "err", detail: err.message }));
    return;
  }
  const all = pages();
  movePage(all.indexOf(p), all.indexOf(target));
}

function hidePageHere(p) {
  const fail = (err) => toast(tr("Nie udało się zapisać"), { type: "err", detail: err.message });
  setPageHiddenHere(p.id, true).catch(fail);
  toast(tr`Ukryto stronę „${p.name}” na tym urządzeniu`, {
    type: "ok",
    icon: "eye-off",
    detail: tr("Przywrócisz ją w Ustawieniach, w sekcji Urządzenia."),
    action: { label: tr("Cofnij"), onClick: () => setPageHiddenHere(p.id, false).catch(fail) },
  });
}

function shiftPage(from, to, { host, dropRect, quiet = false } = {}) {
  const n = viewPages().length;
  to = clamp(to, 0, n - 1);
  if (from === to) return;
  const p = viewPages()[from];
  moveView(from, to);
  haptic(10);
  if (host && dropRect) settle(host.querySelector(`.tab[data-page="${CSS.escape(p.id)}"]`), dropRect);
  if (quiet) return;
  toast(tr`Przeniesiono stronę „${p.name}”`, {
    type: "ok",
    icon: "arrow-right-left",
    action: { label: tr("Cofnij"), onClick: () => moveView(viewPages().findIndex((x) => x.id === p.id), from) },
  });
}

function openTabMenu(tab) {
  if (isGuest()) return;
  const list = viewPages();
  const i = list.findIndex((p) => p.id === tab.dataset.page);
  const p = list[i];
  if (!p) return;
  const vertical = Boolean(tab.closest(".tabs--v"));
  const host = tab.parentElement;
  const n = list.length;
  const move = (to) => () => shiftPage(i, to, { host });
  openMenu(tab, [
    { head: h("span", { class: "menu-title" }, icon(pageIconName(p)), h("span", { text: p.name })) },
    i !== state.pageIndex ? { label: tr("Przejdź"), iconNode: icon("arrow-right"), onClick: () => goToPage(i) } : null,
    i > 0 ? { label: vertical ? tr("Wyżej") : tr("W lewo"), iconNode: icon(vertical ? "arrow-up" : "arrow-left"), onClick: move(i - 1) } : null,
    i < n - 1 ? { label: vertical ? tr("Niżej") : tr("W prawo"), iconNode: icon(vertical ? "arrow-down" : "arrow-right"), onClick: move(i + 1) } : null,
    i > 1 ? { label: tr("Na początek"), iconNode: icon(vertical ? "chevrons-up" : "chevrons-left"), onClick: move(0) } : null,
    i < n - 2 ? { label: tr("Na koniec"), iconNode: icon(vertical ? "chevrons-down" : "chevrons-right"), onClick: move(n - 1) } : null,
    "sep",
    { label: tr("Edytuj stronę…"), iconNode: icon("pencil"), onClick: () => openPageDialog(p.id) },
    { label: tr("Nowa strona…"), iconNode: icon("plus"), onClick: () => openNewPageDialog() },
    { label: state.editing ? tr("Zakończ edycję") : tr("Tryb edycji"), iconNode: icon("layout-grid"), onClick: () => setEditing(!state.editing) },
    canTailor() && n > 1 ? { label: tr("Ukryj na tym urządzeniu"), iconNode: icon("eye-off"), onClick: () => hidePageHere(p) } : null,
    n > 1 ? "sep" : null,
    n > 1 ? { label: tr("Usuń stronę"), iconNode: icon("trash-2"), danger: true, onClick: () => askDeletePage(p.id) } : null,
  ], { title: p.name });
}

function mountTabSorting(host) {
  const vertical = host.classList.contains("tabs--v");
  sorters.set(host, sortable(host, {
    item: ".tab[data-page]",
    axis: vertical ? "y" : "x",
    enabled: () => !isGuest() && viewPages().length > 1,
    onMove: (from, to, dropRect) => shiftPage(from, to, { host, dropRect }),
    onHold: (tab) => openTabMenu(tab),
  }));
  host.addEventListener("contextmenu", (e) => {
    const tab = e.target.closest(".tab[data-page]");
    if (!tab) return;
    e.preventDefault();
    if (sorters.get(host)?.active) return;
    openTabMenu(tab);
  });
}

function onTabsKey(e) {
  const tab = e.target.closest(".tab[data-page]");
  if (!tab) return;
  const vertical = e.currentTarget?.classList?.contains("tabs--v");
  const d = (vertical ? { ArrowDown: 1, ArrowUp: -1 } : { ArrowRight: 1, ArrowLeft: -1 })[e.key] ?? { Home: -Infinity, End: Infinity }[e.key];
  if (d === undefined) return;
  e.preventDefault();
  e.stopPropagation();
  const n = viewPages().length;
  if (e.altKey && !isGuest()) {
    const i = viewPages().findIndex((p) => p.id === tab.dataset.page);
    const to = d === -Infinity ? 0 : d === Infinity ? n - 1 : i + d;
    shiftPage(i, to, { quiet: true });
    requestAnimationFrame(() => els.tabHosts.find((t) => t.offsetParent)?.querySelector(`.tab[data-page="${CSS.escape(tab.dataset.page)}"]`)?.focus());
    return;
  }
  const target = d === -Infinity ? 0 : d === Infinity ? n - 1 : state.pageIndex + d;
  goToPage(clamp(target, 0, n - 1), { focus: true, instant: true });
}

export function mountDeck({ grid, tabHosts, pageTitle, pageCount }) {
  els.grid = grid;
  els.wrap = grid.parentElement?.classList.contains("grid-wrap") ? grid.parentElement : null;
  if (els.wrap) {
    els.guides = h("div", { class: "grid-guides", "aria-hidden": "true" });
    els.wrap.prepend(els.guides);
  }
  els.tabHosts = tabHosts;
  els.pageTitle = pageTitle;
  els.pageCount = pageCount;

  state.pageIndex = startPageIndex();

  new ResizeObserver(() => {
    layoutGrid();
    for (const host of els.tabHosts) placeIndicator(host, false);
  }).observe(grid);
  window.addEventListener("resize", () => layoutGrid(), { passive: true });

  grid.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove, { passive: true });
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerCancel);
  const area = grid.closest(".app-main") || grid;
  if (area !== grid) area.addEventListener("pointerdown", (e) => e.button === 0 && !grid.contains(e.target) && trackSwipe(e));
  area.addEventListener("touchmove", onTouchMove, { passive: false });
  grid.addEventListener("wheel", onWheel, { passive: false });
  grid.addEventListener("click", onClick, true);
  grid.addEventListener("contextmenu", onContextMenu);
  mountLiveTiles(grid);
  document.addEventListener("keydown", onKeyDown);
  for (const host of tabHosts) {
    host.addEventListener("keydown", onTabsKey);
    mountTabSorting(host);
  }

  on("config", (detail = {}) => {
    if (state.pageIndex >= viewPages().length) state.pageIndex = Math.max(0, viewPages().length - 1);
    if (detail.skipRender) return;
    renderTabs();
    renderGrid();
    const fresh = detail.added && els.grid.querySelector(`.tile[data-id="${CSS.escape(detail.added)}"]`);
    if (fresh) {
      fresh.scrollIntoView({ block: "nearest", behavior: reduceMotion() ? "instant" : "smooth" });
      animate(fresh, [{ transform: "scale(0.6)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }], { duration: 420, easing: EASE.spring });
    }
    const back = detail.restored && els.grid.querySelector(`.tile[data-id="${CSS.escape(detail.restored)}"]`);
    if (back) animate(back, [{ transform: "scale(0.94)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 220 });
  });
  on("goto-page", ({ id }) => {
    const i = viewPages().findIndex((p) => p.id === id);
    if (i > -1) goToPage(i);
    else toast(pages().some((p) => p.id === id) ? tr("Ta strona jest ukryta na tym urządzeniu") : tr("Ta strona już nie istnieje"), { type: "err" });
  });
  on("prefs", ({ key }) => {
    if (key === "sideMini") renderTabs();
    if (key === "density" || key === "cols" || key === "fit") requestAnimationFrame(() => layoutGrid());
    if (key === "labels" || key === "density" || key === "iconStyle") renderGrid();
  });

  renderTabs();
  mountPageMarks(tabHosts);
  layoutGrid();
  renderGrid({ enter: true });
}

export { openTileMenu };
