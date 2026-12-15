import { h, icon, debounce, haptic, plural, timeAgo } from "./utils.js";
import { state, on, pages, DEVICE_ID } from "./state.js";
import { openDialog, confirmDialog } from "./ui/dialog.js";
import { toast } from "./ui/toast.js";
import { createSegmented, toggleRow } from "./ui/controls.js";
import { sortable, settle } from "./ui/reorder.js";
import { pageIconName, buttonIconName } from "./glyphs.js";
import { describeAction, actionIcon } from "./action-types.js";
import { listDevices, patchDevice, removeDevice, defaultsFor } from "./device.js";

const KIND_ICON = { phone: "smartphone", tablet: "tablet", desktop: "monitor" };
const KIND_NAME = { phone: "Telefon", tablet: "Tablet", desktop: "Komputer" };
const MODE_NAME = { app: "aplikacja z ekranu głównego", browser: "przeglądarka", window: "okno Deckly" };

let deps = null;

function summary(d) {
  const parts = [d.guest ? "Gość" : "", d.online ? "Połączone teraz" : d.seen ? `Ostatnio ${timeAgo(d.seen)}` : "Jeszcze się nie łączyło"];
  const hp = d.pages.hidden.length;
  const hb = d.hidden.length;
  if (hp) parts.push(`${hp} ${plural(hp, "strona ukryta", "strony ukryte", "stron ukrytych")}`);
  if (hb) parts.push(`${hb} ${plural(hb, "przycisk ukryty", "przyciski ukryte", "przycisków ukrytych")}`);
  return parts.filter(Boolean).join(" · ");
}

export function devicesBlock(section, look) {
  deps = { section, look };
  const list = h("div", { class: "list dev-list" }, h("div", { class: "dev-empty", text: "Wczytuję urządzenia…" }));
  const row = (d) =>
    h(
      "button",
      { class: "list-item dev-row", type: "button", dataset: { id: d.id }, onClick: () => openDeviceEditor(d.id) },
      h("span", { class: `li-icon dev-ico${d.online ? " is-on" : ""}`, "aria-hidden": "true" }, icon(KIND_ICON[d.kind] || "monitor")),
      h(
        "span",
        { class: "li-text" },
        h("span", { class: "li-title" }, h("span", { class: "dev-name", text: d.name }), d.id === DEVICE_ID ? h("span", { class: "dev-here", text: "To urządzenie" }) : null),
        h("span", { class: "li-sub", text: summary(d) })
      ),
      icon("chevron-right")
    );
  const load = debounce(async () => {
    if (!list.isConnected && list.dataset.ready) return off();
    try {
      const items = await listDevices();
      list.dataset.ready = "1";
      list.replaceChildren(...(items.length ? items.map(row) : [h("div", { class: "dev-empty", text: "Żadne urządzenie jeszcze się nie łączyło." })]));
    } catch (err) {
      list.replaceChildren(h("div", { class: "dev-empty", text: `Nie udało się wczytać urządzeń. ${err.message}` }));
    }
  }, 250);
  const off = on("ws:devices", () => load());
  load();
  return section(
    "Twoje urządzenia",
    "Każde urządzenie ma własny wygląd, strony i przyciski. Kliknij, aby ustawić je stąd, na przykład telefon z komputera.",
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

const tileName = (b) => b.label || describeAction(b.action) || "Przycisk";

export async function openDeviceEditor(id) {
  let d;
  try {
    d = (await listDevices()).find((x) => x.id === id);
  } catch (err) {
    toast("Nie udało się wczytać urządzenia", { type: "err", detail: err.message });
    return;
  }
  if (!d) return toast("Tego urządzenia już nie ma na liście", { type: "err" });
  const here = id === DEVICE_ID;
  const defaults = defaultsFor(d.kind);
  let pending = {};

  const flush = debounce(async () => {
    const body = pending;
    pending = {};
    if (!Object.keys(body).length) return;
    try {
      d = await patchDevice(id, body);
    } catch (err) {
      toast("Nie udało się zapisać ustawień urządzenia", { type: "err", detail: err.message });
    }
  }, 350);
  const send = (patch) => {
    if (patch.prefs) pending.prefs = { ...(pending.prefs || {}), ...patch.prefs };
    if (patch.pages) pending.pages = { ...(pending.pages || {}), ...patch.pages };
    if (patch.hidden) pending.hidden = patch.hidden;
    if (patch.name !== undefined) pending.name = patch.name;
    flush();
  };

  const get = (k) => (Object.hasOwn(d.prefs, k) ? d.prefs[k] : defaults[k]);
  const set = (k, v) => {
    d.prefs[k] = v;
    send({ prefs: { [k]: v } });
  };

  const name = h("input", { class: "input", type: "text", maxlength: "40", autocomplete: "off", value: d.name, "aria-label": "Nazwa urządzenia" });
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
  const seg = createSegmented({
    full: true,
    label: "Co ustawić",
    value: "pages",
    options: [
      { value: "pages", label: "Strony", icon: "layers" },
      { value: "tiles", label: "Przyciski", icon: "layout-grid" },
      { value: "look", label: "Wygląd", icon: "palette" },
    ],
    onChange: (v) => {
      host.replaceChildren(panes[v]);
      host.closest(".dlg-body")?.scrollTo({ top: 0 });
    },
  });

  function buildPagesPane() {
    const list = h("div", { class: "list pages-list dev-pages" });
    const order = toggleRow({
      title: "Własna kolejność stron",
      desc: "Wyłączona: strony idą w tej samej kolejności co na komputerze",
      iconName: "arrow-down-up",
      checked: Boolean(d.pages.order?.length),
      onChange: (v) => {
        d.pages.order = v ? orderedPages(d).map((p) => p.id) : null;
        send({ pages: { order: d.pages.order } });
        paint();
      },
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
            own ? h("span", { class: "drag-handle li-grip", "aria-hidden": "true", "data-tip": "Przeciągnij, aby zmienić kolejność" }, icon("grip-vertical")) : null,
            h("span", { class: "li-icon" }, icon(pageIconName(p))),
            h("span", { class: "li-text" }, h("span", { class: "li-title", text: p.name }), h("span", { class: "li-sub", text: start ? "Otwiera się na start" : shown ? `${p.buttons.length} ${plural(p.buttons.length, "przycisk", "przyciski", "przycisków")}` : "Ukryta na tym urządzeniu" })),
            h(
              "button",
              {
                class: `icon-btn plain sm dev-start${start ? " is-on" : ""}`,
                type: "button",
                "aria-pressed": String(start),
                "aria-label": `Strona na start: ${p.name}`,
                "data-tip": start ? "Otwiera się na start. Kliknij, aby wracać do ostatnio otwartej" : "Otwieraj tę stronę na start",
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
                "aria-label": `Pokazuj stronę ${p.name}`,
                onClick: () => {
                  if (shown && visible <= 1) return toast("Na urządzeniu musi zostać choć jedna strona", { type: "err" });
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
      onMove: (from, to, dropRect) => {
        const ids = orderedPages(d).map((p) => p.id);
        const [moved] = ids.splice(from, 1);
        ids.splice(to, 0, moved);
        d.pages.order = ids;
        send({ pages: { order: ids } });
        haptic(10);
        paint();
        settle(list.querySelector(`.dev-page[data-page="${CSS.escape(moved)}"]`), dropRect);
      },
    });
    const auto = toggleRow({
      title: "Strona podąża za programem",
      desc: "Gdy na komputerze przejdziesz do programu przypisanego stronie, panel sam ją pokaże, a potem wróci",
      iconName: "focus",
      checked: get("autoPage") !== false,
      onChange: (v) => set("autoPage", v),
    });
    return h(
      "div",
      { class: "dev-pane" },
      deps.section("Strony na tym urządzeniu", "Przełącznik chowa stronę tylko tutaj. Domek wybiera stronę, która otwiera się na start.", list),
      deps.section("Kolejność", "", order.el),
      here ? null : deps.section("Program na komputerze", "", auto.el)
    );
  }

  function buildTilesPane() {
    const hidden = new Set(d.hidden);
    const groups = pages().map((p, i) => {
      const count = h("span", { class: "dev-count" });
      const paintCount = () => {
        const n = p.buttons.filter((b) => hidden.has(b.id)).length;
        count.textContent = n ? `${n} z ${p.buttons.length} ukryte` : `${p.buttons.length} ${plural(p.buttons.length, "przycisk", "przyciski", "przycisków")}`;
      };
      paintCount();
      const chips = p.buttons.map((b) => {
        const chip = h(
          "button",
          { class: "chip dev-chip", type: "button", "aria-pressed": String(!hidden.has(b.id)), "data-tip": hidden.has(b.id) ? "Ukryty. Kliknij, aby pokazać" : "Widoczny. Kliknij, aby ukryć" },
          icon(b.action?.type === "widget" ? actionIcon(b.action) : buttonIconName(b)),
          h("span", { text: tileName(b) })
        );
        chip.addEventListener("click", () => {
          const hide = !hidden.has(b.id);
          if (hide) hidden.add(b.id);
          else hidden.delete(b.id);
          chip.setAttribute("aria-pressed", String(!hide));
          chip.dataset.tip = hide ? "Ukryty. Kliknij, aby pokazać" : "Widoczny. Kliknij, aby ukryć";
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
        h("summary", { class: "dev-sum" }, h("span", { class: "li-icon" }, icon(pageIconName(p))), h("span", { class: "dev-sum-name", text: p.name }), pageOff ? h("span", { class: "dev-tag", text: "strona ukryta" }) : null, count, icon("chevron-down")),
        chips.length ? h("div", { class: "dev-chips" }, chips) : h("p", { class: "field-hint", text: "Na tej stronie nie ma przycisków." })
      );
    });
    return h(
      "div",
      { class: "dev-pane" },
      deps.section("Przyciski i widżety", "Podświetlone widać na tym urządzeniu. Kliknij, aby schować albo pokazać. Na komputerze nic się nie zmienia.", ...groups)
    );
  }

  const head = h(
    "div",
    { class: "dev-head" },
    h("label", { class: "field dev-name-field" }, h("span", { class: "field-label", text: "Nazwa" }), name),
    h("p", { class: "field-hint dev-meta", text: `${KIND_NAME[d.kind] || "Urządzenie"}, ${MODE_NAME[d.mode] || "przeglądarka"}. ${d.online ? "Połączone teraz, zmiany widać od razu." : "Zmiany zobaczy przy następnym połączeniu."}` })
  );

  const reset = async (c) => {
    const ok = await confirmDialog({
      title: `Przywrócić ustawienia domyślne: ${d.name}?`,
      message: "Wszystkie strony i przyciski wrócą na to urządzenie, a wygląd do ustawień domyślnych.",
      confirmText: "Przywróć",
      danger: true,
      iconName: "rotate-ccw",
    });
    if (!ok) return;
    pending = {};
    try {
      await patchDevice(id, { reset: true, prefs: defaults });
      c.close();
      toast("Przywrócono ustawienia domyślne", { type: "ok", icon: "rotate-ccw" });
    } catch (err) {
      toast("Nie udało się przywrócić ustawień", { type: "err", detail: err.message });
    }
  };
  const forget = async (c) => {
    const ok = await confirmDialog({
      title: `Zapomnieć urządzenie ${d.name}?`,
      message: "Zniknie z listy razem ze swoimi ustawieniami. Gdy połączy się znowu, wróci z ustawieniami domyślnymi.",
      confirmText: "Zapomnij",
      danger: true,
      iconName: "trash-2",
    });
    if (!ok) return;
    try {
      await removeDevice(id);
      c.close();
      toast("Zapomniano urządzenie", { type: "info", icon: "trash-2" });
    } catch (err) {
      toast("Nie udało się usunąć urządzenia", { type: "err", detail: err.message });
    }
  };

  openDialog({
    title: here ? "To urządzenie" : d.name,
    subtitle: "Strony, przyciski i wygląd tylko na tym urządzeniu",
    icon: KIND_ICON[d.kind] || "monitor",
    size: "lg",
    className: "dev-dlg",
    body: [head, seg.el, host],
    footer: (c) => [
      h("button", { class: "btn btn-ghost", type: "button", onClick: () => reset(c) }, icon("rotate-ccw"), "Przywróć domyślne"),
      d.online ? null : h("button", { class: "btn btn-ghost danger", type: "button", onClick: () => forget(c) }, icon("trash-2"), "Zapomnij"),
      h("span", { class: "spacer" }),
      h("button", { class: "btn btn-primary", type: "button", onClick: () => c.close() }, "Gotowe"),
    ].filter(Boolean),
    onClose: () => flush.flush?.(),
  });
}
