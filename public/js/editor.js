import { h, icon, animate, EASE, haptic, finePointer, plural } from "./utils.js";
import { pages, currentPage, findButton, emit } from "./state.js";
import { openWizard } from "./ui/wizard.js";
import { openDialog, confirmDialog } from "./ui/dialog.js";
import { toast } from "./ui/toast.js";
import { createSegmented, createSwatches, toggleRow } from "./ui/controls.js";
import { createSizePicker } from "./ui/size-picker.js";
import { tileIcon } from "./app-icons.js";
import { slideKind } from "./tile-slider.js";
import { openHoldEditor } from "./hold-editor.js";
import { openIconPicker } from "./ui/icon-picker.js";
import { sparks } from "./ui/effects.js";
import { radioCards, renderActionForm } from "./action-forms.js";
import { createWidget } from "./widgets.js";
import { testAction, SERVER_TYPES } from "./run.js";
import {
  appIdFromTarget, ACTION_TYPES, TYPE_ORDER, TEMPLATES, TEMPLATE_CATEGORIES, COLORS, WIDGETS,
  defaultAction, describeAction, plainName, actionIcon, accentVar, validateAction, isDangerous, parseSize, sizeLabel, smartDeviceIcon, typeArt,
  contentsText,
} from "./action-types.js";
import { addButton, updateButton, addPage, updatePage, deletePage, movePage } from "./mutations.js";
import { galleryPicker, exportPage, importPageFile } from "./gallery.js";
import { glyphFor, pageIconName } from "./glyphs.js";
import { pageAppsField } from "./autopage.js";
import { tr } from "./i18n.js";
import { can } from "./platform.js";

function previewSize(size) {
  const [sw, sh] = parseSize(size);
  const gap = 8;
  const n = Math.max(sw, sh);
  const cell = Math.min(112, Math.floor((236 - gap * (n - 1)) / n));
  return [sw * cell + gap * (sw - 1), sh * cell + gap * (sh - 1)];
}

function previewTile(d, holder) {
  const a = d.action || {};
  const isWidget = a.type === "widget";
  const [w, hgt] = previewSize(d.size);
  holder.style.setProperty("--pv-w", `${w}px`);
  holder.style.setProperty("--pv-h", `${hgt}px`);
  holder.style.setProperty("--pv-accent", accentVar(d.color));
  const tile = h("div", { class: `tile${isWidget ? " tile--widget" : ""}`, style: { "--accent": accentVar(d.color) }, "aria-hidden": "true" });
  let widget = null;
  if (isWidget) {
    widget = createWidget(a.widget);
    tile.append(widget.el);
  } else {
    tile.append(h("span", { class: "tile-body" }, tileIcon(d), d.label ? h("span", { class: "tile-label", text: d.label }) : null));
    if (d.confirm) tile.append(h("span", { class: "tile-badge" }, icon("shield-check")));
    if (d.hold && !slideKind(d)) tile.append(h("span", { class: "tile-second" }));
    if (a.type === "macro") tile.append(h("span", { class: "tile-badge left" }, icon("workflow")));
  }
  return { tile, destroy: () => widget?.destroy?.() };
}

function typeBadge(type, meta) {
  const art = typeArt(type);
  return art
    ? h("span", { class: "tcard-icon tcard-art", "aria-hidden": "true" }, h("img", { src: art, alt: "", decoding: "async", draggable: "false" }))
    : h("span", { class: "tcard-icon", "aria-hidden": "true" }, icon(meta.icon));
}

export function openButtonEditor({ pageId, buttonId, template, at = null, prepare = null } = {}) {
  const hit = buttonId ? findButton(buttonId) : null;
  if (buttonId && !hit) {
    toast(tr("Ten przycisk już nie istnieje"), { type: "err" });
    return;
  }
  const isNew = !hit;
  const targetPage = hit?.page.id || pageId || currentPage()?.id;
  const draft = hit
    ? structuredClone(hit.button)
    : { label: "", emoji: "", icon: "", color: "cyan", size: "1x1", action: null };
  if (draft.emoji) {
    if (!draft.icon) draft.icon = glyphFor(draft.emoji) || "";
    draft.emoji = "";
  }
  const touched = { color: !isNew, size: !isNew, confirm: !isNew };
  let formVersion = 0;

  let typeCards = null;
  const typeHost = h("div");
  function paintTypeCards() {
    typeCards = radioCards({
      label: tr("Typ akcji"),
      value: draft.action?.type,
      options: TYPE_ORDER.map((t) => ({ value: t, label: ACTION_TYPES[t].label, desc: ACTION_TYPES[t].desc, icon: ACTION_TYPES[t].icon, art: typeArt(t), color: ACTION_TYPES[t].color })),
      onChange: (t) => setType(t, true),
    });
    typeHost.replaceChildren(typeCards);
  }

  function setType(t, advance) {
    if (draft.action?.type !== t) {
      draft.action = defaultAction(t);
      formVersion += 1;
      if (!touched.color) draft.color = ACTION_TYPES[t].color;
      if (t === "widget") {
        const w = WIDGETS.find((x) => x.value === draft.action.widget);
        if (!touched.size) draft.size = w.size;
        if (!touched.color) draft.color = w.color;
      } else if (!touched.size) draft.size = "1x1";
    }
    refreshPreview();
    if (advance) setTimeout(() => wiz.next(), 160);
  }

  function applyTemplate(t) {
    draft.action = structuredClone(t.action);
    draft.label = t.label;
    draft.icon = t.icon;
    draft.emoji = "";
    draft.color = t.color;
    draft.size = t.size || "1x1";
    draft.confirm = Boolean(t.confirm);
    touched.color = touched.size = touched.confirm = true;
    formVersion += 1;
    paintTypeCards();
    paintLook();
    refreshPreview();
    haptic(10);
    toast(tr`Szablon „${t.label}” wczytany`, { type: "ok", icon: t.icon, detail: tr("Sprawdź szczegóły i zapisz.") });
    setTimeout(() => wiz.go(t.action.type === "widget" ? 2 : 1), 120);
  }

  function stepAction() {
    paintTypeCards();
    const grid = h("div", { class: "tpls" });
    const paintTpl = (cat) => {
      grid.replaceChildren(
        ...TEMPLATES.filter((t) => t.category === cat).map((t) =>
          h(
            "button",
            { class: "tpl", type: "button", style: { "--accent": accentVar(t.color) }, onClick: () => applyTemplate(t) },
            h("span", { class: "tpl-icon", "aria-hidden": "true" }, icon(t.icon)),
            h("span", { class: "tpl-name", text: t.label })
          )
        )
      );
      animate(grid, [{ opacity: 0.4 }, { opacity: 1 }], { duration: 160 });
    };
    const cats = createSegmented({
      label: tr("Kategoria szablonów"),
      value: TEMPLATE_CATEGORIES[0],
      options: TEMPLATE_CATEGORIES.map((c) => ({ value: c, label: c })),
      onChange: paintTpl,
    });
    paintTpl(TEMPLATE_CATEGORIES[0]);
    return h(
      "div",
      { class: "form-stack" },
      h("h3", { class: "section-title", text: tr("Co ma robić przycisk?") }),
      typeHost,
      h("div", { class: "divider-text" }, h("span", { text: tr("albo zacznij od gotowca") })),
      h("div", { class: "seg-scroll" }, cats.el),
      grid
    );
  }

  const detailsHost = h("div", { class: "form-stack" });
  let renderedVersion = -1;
  function paintDetails() {
    if (renderedVersion === formVersion || !draft.action) return;
    renderedVersion = formVersion;
    const meta = ACTION_TYPES[draft.action.type];
    detailsHost.replaceChildren(
      h("div", { class: "type-chip", style: { "--accent": accentVar(meta.color) } }, typeBadge(draft.action.type, meta), h("span", {}, h("b", { text: meta.label }), h("small", { text: meta.desc })), h("button", { class: "btn btn-ghost btn-sm", type: "button", onClick: () => wiz.go(0) }, tr("Zmień"))),
      renderActionForm(draft.action, {
        pages: pages(),
        onChange: (a, m = {}) => {
          if (a.type === "open") {
            const appId = appIdFromTarget(a.target);
            if (m.app) {
              draft.appIcon = m.app.id;
              if (!draft.label) draft.label = m.app.name.slice(0, 40);
              if (!touched.color) draft.color = "slate";
            } else if (appId) draft.appIcon = appId;
            else if (draft.action?.target !== a.target) delete draft.appIcon;
          }
          draft.action = a;
          if (m.device && a.type === "smart") {
            if (!draft.label) draft.label = m.device.name.slice(0, 40);
            if (!draft.icon && !draft.emoji) draft.icon = smartDeviceIcon(m.device.category);
            if (!touched.color) draft.color = "gold";
          }
          if (m.widget && a.type === "widget") {
            const w = WIDGETS.find((x) => x.value === a.widget);
            if (!touched.size) draft.size = w.size;
            if (!touched.color) draft.color = w.color;
          }
          if (!touched.confirm) draft.confirm = isDangerous(a) || undefined;
          refreshPreview();
          wiz.refreshExtra();
        },
      })
    );
  }

  const lookHost = h("div");
  const stage = h("div", { class: "preview-stage", "aria-label": tr("Podgląd kafelka") });
  let pv = null;
  function refreshPreview() {
    pv?.destroy();
    pv = previewTile(draft, stage);
    stage.replaceChildren(pv.tile);
  }

  function paintLook() {
    const labelInput = h("input", { class: "input", type: "text", maxlength: "40", autocomplete: "off", enterkeyhint: "done", placeholder: tr("Bez nazwy (sama ikona)"), value: draft.label || "" });
    const count = h("span", { class: "field-count", text: `${(draft.label || "").length}/40` });
    labelInput.addEventListener("input", () => {
      draft.label = labelInput.value;
      count.textContent = `${draft.label.length}/40`;
      refreshPreview();
    });
    const suggest = !draft.label && draft.action && draft.action.type !== "widget"
      ? h("button", { class: "chip sm", type: "button", onClick: (e) => {
          draft.label = plainName(draft.action).slice(0, 40);
          labelInput.value = draft.label;
          count.textContent = `${draft.label.length}/40`;
          e.currentTarget.remove();
          refreshPreview();
        } }, icon("lightbulb"), tr("Podpowiedz nazwę"))
      : null;

    const iconBtn = h("button", { class: "icon-btn-lg", type: "button", "aria-label": tr("Wybierz ikonę") });
    const paintIconBtn = () => iconBtn.replaceChildren(draft.appIcon ? tileIcon({ appIcon: draft.appIcon, action: draft.action }) : icon(draft.icon || actionIcon(draft.action)));
    paintIconBtn();
    iconBtn.addEventListener("click", () =>
      openIconPicker({
        anchor: iconBtn,
        value: { icon: draft.icon },
        onPick: ({ icon: ic }) => {
          draft.icon = ic;
          draft.emoji = "";
          if (draft.appIcon) {
            delete draft.appIcon;
            paintLook();
            return;
          }
          paintIconBtn();
          refreshPreview();
          animate(stage.firstElementChild, [{ transform: "scale(0.92)" }, { transform: "scale(1)" }], { duration: 300, easing: EASE.spring });
        },
      })
    );

    const swatches = createSwatches({
      colors: COLORS,
      value: draft.color,
      onChange: (c) => {
        draft.color = c;
        touched.color = true;
        refreshPreview();
      },
    });
    const sizeText = h("span", { class: "field-count", text: sizeLabel(draft.size) });
    const sizes = createSizePicker({
      value: draft.size || "1x1",
      onPreview: (v) => {
        const keep = draft.size;
        draft.size = v;
        refreshPreview();
        draft.size = keep;
        sizeText.textContent = sizeLabel(v);
      },
      onPick: (v) => {
        draft.size = v;
        touched.size = true;
        sizeText.textContent = sizeLabel(v);
        refreshPreview();
      },
    });
    const appId = draft.appIcon || appIdFromTarget(draft.action?.target);
    const appIconRow = appId && draft.action?.type === "open"
      ? toggleRow({
          title: tr("Prawdziwa ikona aplikacji"),
          desc: tr("Ikona z komputera zamiast symbolu"),
          iconName: "app-window",
          checked: Boolean(draft.appIcon),
          onChange: (v) => {
            if (v) draft.appIcon = appId;
            else delete draft.appIcon;
            paintIconBtn();
            refreshPreview();
          },
        })
      : null;
    const confirmRow = toggleRow({
      title: tr("Pytaj przed wykonaniem"),
      desc: tr("Dla akcji, których nie chcesz odpalić przypadkiem"),
      iconName: "shield-check",
      checked: Boolean(draft.confirm),
      onChange: (v) => {
        draft.confirm = v || undefined;
        touched.confirm = true;
        refreshPreview();
      },
    });
    const isWidget = draft.action?.type === "widget";
    const holdHost = h("div", { class: "field" });
    const paintHold = () => {
      const a = draft.hold;
      holdHost.replaceChildren(
        h("span", { class: "field-label" }, tr("Druga akcja"), h("span", { class: "opt", text: tr("opcjonalnie") })),
        h(
          "button",
          {
            class: "hold-row fx-card",
            type: "button",
            onClick: async () => {
              const next = await openHoldEditor({ action: a || null });
              if (next === undefined) return;
              if (next) draft.hold = next;
              else delete draft.hold;
              paintHold();
              refreshPreview();
              holdHost.querySelector("button")?.focus({ preventScroll: true });
            },
          },
          h("span", { class: "hold-ico", "aria-hidden": "true" }, icon(a ? actionIcon(a) : "hand")),
          h("span", { class: "hold-text" }, h("b", { text: a ? describeAction(a, { pageName: (id) => pages().find((p) => p.id === id)?.name }) : tr("Dodaj akcję pod przytrzymaniem") }), h("small", { text: a ? tr("Po przytrzymaniu kafelka") : tr("Np. dotknięcie otwiera VS Code, przytrzymanie listę projektów") })),
          h("span", { class: "hold-go", "aria-hidden": "true" }, icon(a ? "pencil" : "plus"))
        )
      );
    };
    const holdOk = !isWidget && draft.action && !slideKind(draft);
    if (holdOk) paintHold();
    const trayOk = can("tray") && Boolean(draft.action && SERVER_TYPES.includes(draft.action.type));
    const trayRow = trayOk
      ? toggleRow({
          title: tr("W menu ikony na komputerze"),
          desc: draft.confirm ? tr("Przyciski z pytaniem przed wykonaniem nie trafiają do menu") : tr("Pozycja w Szybkich akcjach (prawy klik ikony w zasobniku albo okna na pasku zadań)"),
          iconName: "panels-top-left",
          checked: Boolean(draft.tray),
          onChange: (v) => {
            draft.tray = v || undefined;
          },
        })
      : null;

    lookHost.replaceChildren(
      h(
        "div",
        { class: "look-grid" },
        stage,
        h(
          "div",
          { class: "form-stack" },
          h("div", { class: "field" }, h("label", { class: "field-label" }, isWidget ? tr("Podpis (opcjonalnie)") : tr("Nazwa"), count), h("div", { class: "icon-field" }, isWidget ? null : iconBtn, labelInput), suggest),
          h("div", { class: "field" }, h("span", { class: "field-label", text: tr("Kolor") }), swatches.el),
          appIconRow?.el || null,
          h("div", { class: "field" }, h("span", { class: "field-label" }, tr("Rozmiar kafelka"), sizeText), sizes.el, h("p", { class: "field-hint", text: tr("Szerokość × wysokość w kratkach siatki. Na wąskim ekranie szeroki kafelek zwęzi się sam.") })),
          holdOk ? holdHost : null,
          isWidget ? null : confirmRow.el,
          trayRow?.el || null
        )
      )
    );
    refreshPreview();
  }

  const wiz = openWizard({
    title: isNew ? tr("Nowy przycisk") : tr("Edytuj przycisk"),
    subtitle: isNew ? tr`Strona: ${pages().find((p) => p.id === targetPage)?.name || ""}` : hit.button.label || describeAction(hit.button.action),
    icon: isNew ? "plus" : "pencil",
    size: "lg",
    free: !isNew,
    start: isNew ? 0 : 1,
    finishText: isNew ? tr("Dodaj przycisk") : tr("Zapisz"),
    steps: [
      {
        id: "action",
        title: tr("Akcja"),
        render: stepAction,
        validate: () => (draft.action ? true : tr("Wybierz, co ma robić przycisk")),
      },
      {
        id: "details",
        title: tr("Szczegóły"),
        render: () => detailsHost,
        onEnter: paintDetails,
        validate: () => validateAction(draft.action, { pages: pages() }),
        extra: () =>
          draft.action && SERVER_TYPES.includes(draft.action.type)
            ? h(
                "button",
                {
                  class: "btn btn-ghost",
                  type: "button",
                  "aria-label": tr("Testuj akcję"),
                  onClick: async (e) => {
                    const btn = e.currentTarget;
                    const r = validateAction(draft.action, { pages: pages() });
                    if (r !== true) {
                      toast(r, { type: "err" });
                      wiz.shake(btn);
                      return;
                    }
                    btn.classList.add("is-loading");
                    const ok = await testAction(draft.action, draft.label || "Test");
                    btn.classList.remove("is-loading");
                    if (ok) sparks(btn, { count: 8, spread: 30 });
                  },
                },
                icon("play"),
                h("span", { class: "btn-text", text: tr("Testuj") })
              )
            : null,
      },
      {
        id: "look",
        title: tr("Wygląd"),
        render: () => {
          lookHost.dataset.v = String(formVersion);
          paintLook();
          return lookHost;
        },
        onEnter: () => {
          if (lookHost.dataset.v !== String(formVersion)) {
            lookHost.dataset.v = String(formVersion);
            paintLook();
          } else refreshPreview();
        },
      },
    ],
    onFinish: () => {
      const out = { ...draft };
      if (!out.confirm) delete out.confirm;
      if (!out.tray || !SERVER_TYPES.includes(out.action?.type)) delete out.tray;
      if (!out.icon) delete out.icon;
      if (!out.hold || out.action?.type === "widget" || slideKind(out)) delete out.hold;
      if (isNew) {
        if (Array.isArray(at)) {
          prepare?.();
          out.at = [...at];
        }
        addButton(targetPage, out);
        toast(out.label ? tr`Dodano „${out.label}”` : tr("Dodano przycisk"), { type: "ok", icon: "check" });
      } else {
        updateButton(hit.button.id, out);
        toast(tr("Zapisano zmiany"), { type: "ok" });
      }
      haptic([10, 30, 10]);
      return true;
    },
    onClose: () => pv?.destroy(),
  });

  if (template) applyTemplate(template);
  return wiz;
}

const PAGE_PRESETS = [
  ["code", tr("Dev")], ["music", tr("Muzyka")], ["gamepad-2", tr("Gry")], ["briefcase", tr("Praca")], ["house", tr("Dom")], ["settings", "System"], ["message-circle", tr("Czat")], ["clapperboard", tr("Kino")],
];

const PAGE_COLORS = [{ value: "", label: tr("Bez koloru (motyw)"), hex: "transparent", className: "swatch--none" }, ...COLORS];

function pageForm({ name = "", pageIcon = "", color = "", onSubmit, onColor }) {
  let curIcon = pageIcon;
  let curColor = color;
  const nameInput = h("input", { class: "input", type: "text", maxlength: "24", autocomplete: "off", enterkeyhint: "done", placeholder: tr("Np. Muzyka"), value: name });
  const iconBtn = h("button", { class: "icon-btn-lg", type: "button", "aria-label": tr("Ikona strony") });
  const paintIcon = () => iconBtn.replaceChildren(icon(curIcon || "layers"));
  paintIcon();
  iconBtn.addEventListener("click", () =>
    openIconPicker({ anchor: iconBtn, title: tr("Ikona strony"), allowNone: false, value: { icon: curIcon }, onPick: ({ icon: ic }) => { curIcon = ic || ""; paintIcon(); } })
  );
  nameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      onSubmit();
    }
  });
  const presets = h(
    "div",
    { class: "chips sm" },
    PAGE_PRESETS.map(([ic, n]) =>
      h("button", { class: "chip", type: "button", onClick: () => { curIcon = ic; nameInput.value = n; paintIcon(); } }, icon(ic), n)
    )
  );
  const swatches = createSwatches({
    colors: PAGE_COLORS,
    value: curColor,
    label: tr("Kolor strony"),
    onChange: (v) => {
      curColor = v;
      onColor?.(v);
    },
  });
  return {
    nodes: [
      h("div", { class: "field" }, h("label", { class: "field-label", text: tr("Nazwa i ikona") }), h("div", { class: "icon-field" }, iconBtn, nameInput)),
      presets,
      h("div", { class: "field" }, h("span", { class: "field-label" }, tr("Kolor strony"), h("span", { class: "opt", text: tr("zakładka i tło") })), swatches.el),
    ],
    get values() {
      return { name: nameInput.value.trim(), icon: curIcon, color: curColor };
    },
    nameInput,
  };
}

export function openNewPageDialog() {
  if (pages().length >= 30) {
    toast(tr("Osiągnięto limit 30 stron"), { type: "err" });
    return;
  }
  let form;
  const created = (page, { skipped = 0, from = "" } = {}) => {
    dlg.close();
    emit("goto-page", { id: page.id });
    const n = page.buttons.length;
    toast(tr`Dodano stronę „${page.name}”`, {
      type: "ok",
      icon: pageIconName(page),
      detail: n ? [[`${n} ${plural(n, "przycisk", "przyciski", "przycisków")}`, from].filter(Boolean).join(" "), skipped && tr`pominięto ${skipped}`].filter(Boolean).join(", ") : undefined,
      action: n ? { label: tr("Cofnij"), onClick: () => deletePage(page.id) } : undefined,
    });
  };
  const submit = () => {
    const { name, icon: ic, color } = form.values;
    if (!name) {
      toast(tr("Podaj nazwę strony"), { type: "err" });
      animate(form.nameInput, [{ transform: "translateX(-6px)" }, { transform: "translateX(5px)" }, { transform: "none" }], { duration: 280 });
      return;
    }
    created(addPage({ name, icon: ic, color }));
  };
  form = pageForm({ onSubmit: submit });
  const gallery = galleryPicker({
    onPick: (p) => created(addPage({ name: p.name, icon: p.icon, color: p.color, buttons: p.buttons }), { from: tr("z galerii") }),
  });
  const importBtn = h(
    "button",
    {
      class: "btn btn-soft btn-block",
      type: "button",
      onClick: async () => {
        const p = await importPageFile();
        if (!p || !dlg.el.isConnected) return;
        created(addPage(p), { skipped: p.skipped, from: tr("z pliku") });
      },
    },
    icon("upload"),
    tr("Wczytaj stronę z pliku")
  );
  const dlg = openDialog({
    title: tr("Nowa strona"),
    subtitle: tr("Pusta albo gotowa, z przyciskami"),
    icon: "layers",
    size: "md",
    body: [...form.nodes, h("div", { class: "section-title", text: tr("Gotowe strony") }), gallery, importBtn],
    initialFocus: finePointer() ? form.nameInput : null,
    footer: (c) => [h("button", { class: "btn btn-ghost", type: "button", onClick: () => c.close() }, tr("Anuluj")), h("span", { class: "spacer" }), h("button", { class: "btn btn-primary", type: "button", onClick: submit }, icon("plus"), tr("Dodaj pustą"))],
  });
}

export async function askDeletePage(pageId, { close } = {}) {
  const page = pages().find((p) => p.id === pageId);
  if (!page) return false;
  if (pages().length <= 1) {
    toast(tr("To jedyna strona, nie można jej usunąć"), { type: "err" });
    return false;
  }
  const ok = await confirmDialog({
    title: tr`Usunąć stronę „${page.name}”?`,
    message: page.buttons.length ? tr`Razem z ${page.buttons.length} ${plural(page.buttons.length, "przyciskiem", "przyciskami", "przyciskami")}. Możesz to cofnąć zaraz po usunięciu.` : tr("Strona jest pusta."),
    confirmText: tr("Usuń stronę"),
    danger: true,
  });
  if (!ok) return false;
  const undo = deletePage(page.id);
  close?.();
  if (undo) toast(tr`Usunięto stronę „${page.name}”`, { type: "info", icon: "trash-2", action: { label: tr("Cofnij"), onClick: undo } });
  return Boolean(undo);
}

export function openPageDialog(pageId) {
  const index = pages().findIndex((p) => p.id === pageId);
  const page = pages()[index];
  if (!page) return;
  let form;
  let saved = false;
  const submit = () => {
    const { name, icon: ic, color } = form.values;
    if (!name) {
      toast(tr("Podaj nazwę strony"), { type: "err" });
      return;
    }
    saved = true;
    updatePage(page.id, { name, icon: ic, color, apps: appsField.values });
    dlg.close();
    toast(tr("Zapisano stronę"), { type: "ok" });
  };
  form = pageForm({ name: page.name, pageIcon: pageIconName(page), color: page.color || "", onSubmit: submit, onColor: (c) => emit("page-accent-preview", { id: page.id, color: c }) });
  const appsField = pageAppsField(page.apps || []);
  const n = pages().length;
  const moveRow = h(
    "div",
    { class: "field" },
    h("span", { class: "field-label", text: tr("Kolejność") }),
    h(
      "div",
      { class: "btn-row" },
      h("button", { class: "btn btn-soft", type: "button", disabled: index === 0, onClick: () => { movePage(index, index - 1); dlg.close(); } }, icon("arrow-left"), tr("W lewo")),
      h("button", { class: "btn btn-soft", type: "button", disabled: index === n - 1, onClick: () => { movePage(index, index + 1); dlg.close(); } }, tr("W prawo"), icon("arrow-right"))
    )
  );
  const del = async () => {
    await askDeletePage(page.id, { close: () => dlg.close() });
  };
  const dlg = openDialog({
    title: tr("Strona"),
    subtitle: contentsText(page.buttons),
    icon: pageIconName(page),
    size: "sm",
    body: [
      ...form.nodes,
      appsField.el,
      n > 1 ? moveRow : null,
      page.buttons.length
        ? h("button", { class: "btn btn-soft btn-block", type: "button", onClick: () => exportPage(page) }, icon("download"), tr("Zapisz stronę do pliku"))
        : null,
    ],
    initialFocus: finePointer() ? form.nameInput : null,
    onClose: () => !saved && emit("page-accent-preview", { id: page.id, color: null }),
    footer: (c) => [
      h("button", { class: "btn btn-danger", type: "button", disabled: n <= 1, onClick: del }, icon("trash-2"), tr("Usuń")),
      h("span", { class: "spacer" }),
      h("button", { class: "btn btn-ghost", type: "button", onClick: () => c.close() }, tr("Anuluj")),
      h("button", { class: "btn btn-primary", type: "button", onClick: submit }, tr("Zapisz")),
    ],
  });
}
