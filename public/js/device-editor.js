import { h, icon, animate, debounce, haptic, plural, timeAgo } from "./utils.js";
import { state, on, pages, DEVICE_ID } from "./state.js";
import { openDialog, confirmDialog } from "./ui/dialog.js";
import { toast } from "./ui/toast.js";
import { createSegmented, toggleRow } from "./ui/controls.js";
import { sortable, settle } from "./ui/reorder.js";
import { openMenu } from "./ui/popover.js";
import { saveMark } from "./ui/save-mark.js";
import { pageIconName, buttonIconName } from "./glyphs.js";
import { describeAction, actionIcon } from "./action-types.js";
import { listDevices, patchDevice, removeDevice, defaultsFor } from "./device.js";
import { tr } from "./i18n.js";

const KIND_ICON = { phone: "smartphone", tablet: "tablet", desktop: "monitor" };
const KIND_NAME = { phone: tr("Telefon"), tablet: tr("Tablet"), desktop: tr("Komputer") };
const MODE_NAME = { app: tr("aplikacja z ekranu głównego"), browser: tr("przeglądarka"), window: tr("okno Deckly") };

let deps = null;

function summary(d) {
  const parts = [d.guest ? tr("Gość") : "", d.online ? tr("Połączone teraz") : d.seen ? tr`Ostatnio ${timeAgo(d.seen)}` : tr("Jeszcze się nie łączyło")];
  const hp = d.pages.hidden.length;
  const hb = d.hidden.length;
  if (hp) parts.push(`${hp} ${plural(hp, "strona ukryta", "strony ukryte", "stron ukrytych")}`);
  if (hb) parts.push(`${hb} ${plural(hb, "przycisk ukryty", "przyciski ukryte", "przycisków ukrytych")}`);
  return parts.filter(Boolean).join(" · ");
}

export function devicesBlock(section, look) {
  deps = { section, look };
  const list = h("div", { class: "list dev-list" }, h("div", { class: "dev-empty", text: tr("Wczytuję urządzenia…") }));
  const row = (d) =>
    h(
      "button",
      { class: "list-item dev-row", type: "button", dataset: { id: d.id }, onClick: () => openDeviceEditor(d.id) },
      h("span", { class: `li-icon dev-ico${d.online ? " is-on" : ""}`, "aria-hidden": "true" }, icon(KIND_ICON[d.kind] || "monitor")),
      h(
        "span",
        { class: "li-text" },
        h("span", { class: "li-title" }, h("span", { class: "dev-name", text: d.name }), d.id === DEVICE_ID ? h("span", { class: "dev-here", text: tr("To urządzenie") }) : null),
        h("span", { class: "li-sub", text: summary(d) })
      ),
      icon("chevron-right")
    );
  const load = debounce(async () => {
    if (!list.isConnected && list.dataset.ready) return off();
    try {
      const items = await listDevices();
      list.dataset.ready = "1";
      list.replaceChildren(...(items.length ? items.map(row) : [h("div", { class: "dev-empty", text: tr("Żadne urządzenie jeszcze się nie łączyło.") })]));
    } catch (err) {
      list.replaceChildren(h("div", { class: "dev-empty", text: tr`Nie udało się wczytać urządzeń. ${err.message}` }));
    }
  }, 250);
  const off = on("ws:devices", () => load());
  load();
  return section(
    tr("Twoje urządzenia"),
    tr("Każde urządzenie ma własny wygląd, strony i przyciski. Kliknij, aby ustawić je stąd, na przykład telefon z komputera."),
    list
  );
}

function orderedPages(d) {
  const all = pages();
  const order = d.pages.order;
  if (!order?.length) return all;
  const pos = new Map(order.map((id, i) => [id, i]));
  return all.map((p, i) => [p, pos.has(p.id) ? pos.get(p.id) : order.length + i]).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
}

const tileName = (b) => b.label || describeAction(b.action) || tr("Przycisk");

export async function openDeviceEditor(id) {
  let d;
  try {
    d = (await listDevices()).find((x) => x.id === id);
  } catch (err) {
    toast(tr("Nie udało się wczytać urządzenia"), { type: "err", detail: err.message });
    return;
  }
  if (!d) return toast(tr("Tego urządzenia już nie ma na liście"), { type: "err" });
  const here = id === DEVICE_ID;
  const defaults = defaultsFor(d.kind);
  let pending = {};
  let saving = 0;
  const mark = saveMark();

  const flush = debounce(async () => {
    const body = pending;
    pending = {};
    if (!Object.keys(body).length) return;
    saving += 1;
    try {
      d = await patchDevice(id, body);
      saving -= 1;
      if (!saving && !Object.keys(pending).length) mark.saved();
    } catch (err) {
      saving -= 1;
      mark.clear();
      toast(tr("Nie udało się zapisać ustawień urządzenia"), { type: "err", detail: err.message });
    }
  }, 350);
  const send = (patch) => {
    if (patch.prefs) pending.prefs = { ...(pending.prefs || {}), ...patch.prefs };
    if (patch.pages) pending.pages = { ...(pending.pages || {}), ...patch.pages };
    if (patch.hidden) pending.hidden = patch.hidden;
    if (patch.name !== undefined) pending.name = patch.name;
    mark.saving();
    flush();
  };

  const get = (k) => (Object.hasOwn(d.prefs, k) ? d.prefs[k] : defaults[k]);
  const set = (k, v) => {
    d.prefs[k] = v;
    send({ prefs: { [k]: v } });
  };

  const name = h("input", { class: "input", type: "text", maxlength: "40", autocomplete: "off", value: d.name, "aria-label": tr("Nazwa urządzenia") });
  name.addEventListener("input", () => {
    const v = name.value.trim();
    if (v) {
      d.name = v;
      send({ name: v });
    }
  });

  const pagesPane = buildPagesPane();
  const tilesPane = buildTilesPane();
  const lookPane = h("div", { class: "dev-pane" }, ...deps.look(here ? { here: true, editor: true } : { get, set, here: false, kind: d.kind, editor: true }).filter(Boolean));
  const panes = { pages: pagesPane, tiles: tilesPane, look: lookPane };
  const host = h("div", { class: "dev-panes" }, pagesPane);
  const order = Object.keys(panes);
  let tab = "pages";
  const seg = createSegmented({
    full: true,
    label: tr("Co ustawić"),
    value: "pages",
    options: [
      { value: "pages", label: tr("Strony"), icon: "layers" },
      { value: "tiles", label: tr("Przyciski"), icon: "layout-grid" },
      { value: "look", label: tr("Wygląd"), icon: "palette" },
    ],
    onChange: (v) => {
      const side = order.indexOf(v) > order.indexOf(tab) ? 1 : -1;
      tab = v;
      host.replaceChildren(panes[v]);
      host.closest(".dlg-body")?.scrollTo({ top: 0 });
      animate(panes[v], [{ opacity: 0, transform: `translateX(${side * 8}px)` }, { opacity: 1, transform: "none" }], { duration: 180 });
    },
  });

  function buildPagesPane() {
    const list = h("div", { class: "list pages-list dev-pages" });
    const ownOrder = toggleRow({
      title: tr("Własna kolejność stron"),
      desc: tr("Wyłączona: strony idą w tej samej kolejności co na komputerze"),
      iconName: "arrow-down-up",
      checked: Boolean(d.pages.order?.length),
      onChange: (v) => {
        d.pages.order = v ? orderedPages(d).map((p) => p.id) : null;
        send({ pages: { order: d.pages.order } });
        paint();
      },
    });
    const move = (pageId, to, dropRect) => {
      const ids = orderedPages(d).map((p) => p.id);
      const from = ids.indexOf(pageId);
      const target = Math.max(0, Math.min(ids.length - 1, to));
      if (from < 0 || from === target) return;
      const row = () => list.querySelector(`.dev-page[data-page="${CSS.escape(pageId)}"]`);
      const rect = dropRect || row()?.getBoundingClientRect();
      ids.splice(from, 1);
      ids.splice(target, 0, pageId);
      d.pages.order = ids;
      send({ pages: { order: ids } });
      haptic(10);
      paint();
      settle(row(), rect);
    };
    const grip = (p) => h("button", { class: "drag-handle li-grip", type: "button", "aria-haspopup": "menu", "aria-label": tr`Kolejność strony ${p.name}`, "data-tip": tr("Przeciągnij albo kliknij, aby zmienić kolejność") }, icon("grip-vertical"));
    const gripOf = (pageId) => list.querySelector(`.dev-page[data-page="${CSS.escape(pageId)}"] .li-grip`);
    const orderMenu = (pageId) => {
      const ids = orderedPages(d).map((p) => p.id);
      const i = ids.indexOf(pageId);
      const last = ids.length - 1;
      const go = (to) => () => {
        move(pageId, to);
        gripOf(pageId)?.focus({ preventScroll: true });
      };
      if (last < 1) return;
      openMenu(gripOf(pageId), [
        i > 0 ? { label: tr("Wyżej"), iconNode: icon("chevron-up"), onClick: go(i - 1) } : null,
        i < last ? { label: tr("Niżej"), iconNode: icon("chevron-down"), onClick: go(i + 1) } : null,
        i > 1 ? { label: tr("Na początek"), iconNode: icon("chevrons-up"), onClick: go(0) } : null,
        i < last - 1 ? { label: tr("Na koniec"), iconNode: icon("chevrons-down"), onClick: go(last) } : null,
      ]);
    };
    list.addEventListener("click", (e) => {
      const page = e.target.closest(".li-grip")?.closest(".dev-page");
      if (page) orderMenu(page.dataset.page);
    });
    list.addEventListener("keydown", (e) => {
      const page = e.target.closest(".li-grip")?.closest(".dev-page")?.dataset.page;
      const step = { ArrowUp: -1, ArrowDown: 1, Home: -Infinity, End: Infinity }[e.key];
      if (!page || !step) return;
      e.preventDefault();
      move(page, orderedPages(d).findIndex((p) => p.id === page) + step);
      gripOf(page)?.focus({ preventScroll: true });
    });
    const paint = () => {
      const own = Boolean(d.pages.order?.length);
      list.classList.toggle("is-sortable", own);
      const visible = pages().filter((p) => !d.pages.hidden.includes(p.id)).length;
      list.replaceChildren(
        ...orderedPages(d).map((p) => {
          const shown = !d.pages.hidden.includes(p.id);
          const start = d.pages.start === p.id;
          const sw = h("span", { class: "switch", "aria-hidden": "true", "aria-checked": String(shown) });
          return h(
            "div",
            { class: `list-item dev-page${shown ? "" : " is-off"}`, dataset: { page: p.id } },
            own ? grip(p) : null,
            h("span", { class: "li-icon" }, icon(pageIconName(p))),
            h("span", { class: "li-text" }, h("span", { class: "li-title", text: p.name }), h("span", { class: "li-sub", text: start ? tr("Otwiera się na start") : shown ? `${p.buttons.length} ${plural(p.buttons.length, "przycisk", "przyciski", "przycisków")}` : tr("Ukryta na tym urządzeniu") })),
            h(
              "button",
              {
                class: `icon-btn plain sm dev-start${start ? " is-on" : ""}`,
                type: "button",
                "aria-pressed": String(start),
                "aria-label": tr`Strona na start: ${p.name}`,
                "data-tip": start ? tr("Otwiera się na start. Kliknij, aby wracać do ostatnio otwartej") : tr("Otwieraj tę stronę na start"),
                disabled: !shown,
                onClick: () => {
                  d.pages.start = start ? "" : p.id;
                  send({ pages: { start: d.pages.start } });
                  haptic(8);
                  paint();
                },
              },
              icon("house")
            ),
            h(
              "button",
              {
                class: "dev-switch",
                type: "button",
                role: "switch",
                "aria-checked": String(shown),
                "aria-label": tr`Pokazuj stronę ${p.name}`,
                onClick: () => {
                  if (shown && visible <= 1) return toast(tr("Na urządzeniu musi zostać choć jedna strona"), { type: "err" });
                  d.pages.hidden = shown ? [...d.pages.hidden, p.id] : d.pages.hidden.filter((x) => x !== p.id);
                  if (shown && d.pages.start === p.id) d.pages.start = "";
                  send({ pages: { hidden: d.pages.hidden, start: d.pages.start } });
                  haptic(8);
                  paint();
                },
              },
              sw
            )
          );
        })
      );
    };
    paint();
    sortable(list, {
      item: ".dev-page",
      axis: "y",
      handle: ".li-grip",
      enabled: () => Boolean(d.pages.order?.length),
      onMove: (from, to, dropRect) => move(orderedPages(d)[from].id, to, dropRect),
      onTap: (el) => orderMenu(el.dataset.page),
    });
    const auto = toggleRow({
      title: tr("Strona podąża za programem"),
      desc: tr("Gdy na komputerze przejdziesz do programu przypisanego stronie, panel sam ją pokaże, a potem wróci"),
      iconName: "focus",
      checked: get("autoPage") !== false,
      onChange: (v) => set("autoPage", v),
    });
    return h(
      "div",
      { class: "dev-pane" },
      deps.section(tr("Strony na tym urządzeniu"), tr("Przełącznik chowa stronę tylko tutaj. Domek wybiera stronę, która otwiera się na start."), list),
      deps.section(tr("Kolejność"), "", ownOrder.el),
      here ? null : deps.section(tr("Program na komputerze"), "", auto.el)
    );
  }

  function buildTilesPane() {
    const hidden = new Set(d.hidden);
    const groups = pages().map((p, i) => {
      const count = h("span", { class: "dev-count" });
      const paintCount = () => {
        const n = p.buttons.filter((b) => hidden.has(b.id)).length;
        count.textContent = n ? tr`${n} z ${p.buttons.length} ukryte` : `${p.buttons.length} ${plural(p.buttons.length, "przycisk", "przyciski", "przycisków")}`;
      };
      paintCount();
      const chips = p.buttons.map((b) => {
        const chip = h(
          "button",
          { class: "chip dev-chip", type: "button", "aria-pressed": String(!hidden.has(b.id)), "data-tip": hidden.has(b.id) ? tr("Ukryty. Kliknij, aby pokazać") : tr("Widoczny. Kliknij, aby ukryć") },
          icon(b.action?.type === "widget" ? actionIcon(b.action) : buttonIconName(b)),
          h("span", { text: tileName(b) })
        );
        chip.addEventListener("click", () => {
          const hide = !hidden.has(b.id);
          if (hide) hidden.add(b.id);
          else hidden.delete(b.id);
          chip.setAttribute("aria-pressed", String(!hide));
          chip.dataset.tip = hide ? tr("Ukryty. Kliknij, aby pokazać") : tr("Widoczny. Kliknij, aby ukryć");
          d.hidden = [...hidden];
          send({ hidden: d.hidden });
          haptic(6);
          paintCount();
        });
        return chip;
      });
      const pageOff = d.pages.hidden.includes(p.id);
      return h(
        "details",
        { class: "dev-group", open: i === 0 && p.buttons.length > 0 },
        h("summary", { class: "dev-sum" }, h("span", { class: "li-icon" }, icon(pageIconName(p))), h("span", { class: "dev-sum-name", text: p.name }), pageOff ? h("span", { class: "dev-tag", text: tr("strona ukryta") }) : null, count, icon("chevron-down")),
        chips.length ? h("div", { class: "dev-chips" }, chips) : h("p", { class: "field-hint", text: tr("Na tej stronie nie ma przycisków.") })
      );
    });
    return h(
      "div",
      { class: "dev-pane" },
      deps.section(tr("Przyciski i widżety"), tr("Podświetlone widać na tym urządzeniu. Kliknij, aby schować albo pokazać. Na komputerze nic się nie zmienia."), ...groups)
    );
  }

  const head = h(
    "div",
    { class: "dev-head" },
    h("label", { class: "field dev-name-field" }, h("span", { class: "field-label", text: tr("Nazwa") }), name),
    h("p", { class: "field-hint dev-meta", text: `${KIND_NAME[d.kind] || tr("Urządzenie")}, ${MODE_NAME[d.mode] || tr("przeglądarka")}. ${d.online ? tr("Połączone teraz, zmiany widać od razu.") : tr("Zmiany zobaczy przy następnym połączeniu.")}` })
  );

  const reset = async (c) => {
    const ok = await confirmDialog({
      title: tr`Przywrócić ustawienia domyślne: ${d.name}?`,
      message: tr("Wszystkie strony i przyciski wrócą na to urządzenie, a wygląd do ustawień domyślnych."),
      confirmText: tr("Przywróć"),
      danger: true,
      iconName: "rotate-ccw",
    });
    if (!ok) return;
    pending = {};
    try {
      await patchDevice(id, { reset: true, prefs: defaults });
      c.close();
      toast(tr("Przywrócono ustawienia domyślne"), { type: "ok", icon: "rotate-ccw" });
    } catch (err) {
      toast(tr("Nie udało się przywrócić ustawień"), { type: "err", detail: err.message });
    }
  };
  const forget = async (c) => {
    const ok = await confirmDialog({
      title: tr`Zapomnieć urządzenie ${d.name}?`,
      message: tr("Zniknie z listy razem ze swoimi ustawieniami. Gdy połączy się znowu, wróci z ustawieniami domyślnymi."),
      confirmText: tr("Zapomnij"),
      danger: true,
      iconName: "trash-2",
    });
    if (!ok) return;
    try {
      await removeDevice(id);
      c.close();
      toast(tr("Zapomniano urządzenie"), { type: "info", icon: "trash-2" });
    } catch (err) {
      toast(tr("Nie udało się usunąć urządzenia"), { type: "err", detail: err.message });
    }
  };

  openDialog({
    title: here ? tr("To urządzenie") : d.name,
    subtitle: tr("Strony, przyciski i wygląd tylko na tym urządzeniu"),
    icon: KIND_ICON[d.kind] || "monitor",
    size: "lg",
    className: "dev-dlg",
    body: [head, seg.el, host],
    footer: (c) => [
      h("button", { class: "btn btn-ghost", type: "button", onClick: () => reset(c) }, icon("rotate-ccw"), tr("Przywróć domyślne")),
      d.online ? null : h("button", { class: "btn btn-ghost danger", type: "button", onClick: () => forget(c) }, icon("trash-2"), tr("Zapomnij")),
      h("span", { class: "spacer" }),
      mark.el,
      h("button", { class: "btn btn-primary", type: "button", onClick: () => c.close() }, tr("Gotowe")),
    ].filter(Boolean),
    onClose: () => flush.flush?.(),
  });
}
