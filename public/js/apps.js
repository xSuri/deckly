import { h, icon, fold, plural, haptic } from "./utils.js";
import { pages, currentPage, emit } from "./state.js";
import { api } from "./api.js";
import { openDialog } from "./ui/dialog.js";
import { createSegmented } from "./ui/controls.js";
import { toast } from "./ui/toast.js";
import { appIconEl, appIdFromTarget } from "./app-icons.js";
import { addPage, addButtons } from "./mutations.js";
import { rememberAppNames, LIMITS } from "./action-types.js";
import { tr } from "./i18n.js";

let listCache = null;

export async function loadApps({ refresh = false } = {}) {
  if (listCache && !refresh) return listCache;
  const res = await api(`/apps${refresh ? "?refresh=1" : ""}`);
  listCache = res.apps || [];
  rememberAppNames(listCache);
  return listCache;
}

export const appTarget = (id) => `shell:AppsFolder\\${id}`;

export function appButton(app) {
  return {
    label: app.name.slice(0, 40),
    appIcon: app.id,
    color: "slate",
    size: "1x1",
    action: { type: "open", target: appTarget(app.id) },
  };
}

function idsOnPage(page) {
  const out = new Set();
  for (const b of page?.buttons || []) {
    if (b.appIcon) out.add(b.appIcon);
    const id = appIdFromTarget(b.action?.target);
    if (id) out.add(id);
  }
  return out;
}

export function openAppPicker({ mode = "multi", onPick } = {}) {
  const single = mode === "single";
  const selected = new Set();
  let apps = [];
  let query = "";
  let dest = "current";
  const present = idsOnPage(currentPage());

  const search = h("input", { class: "input", type: "search", placeholder: tr("Szukaj aplikacji…"), autocomplete: "off", enterkeyhint: "search", "aria-label": tr("Szukaj aplikacji") });
  const grid = h("div", { class: "ap-grid", role: single ? "listbox" : "group", "aria-label": tr("Aplikacje") });
  const count = h("span", { class: "ap-count" });
  const allBtn = h("button", { class: "btn btn-ghost btn-sm", type: "button" }, icon("list-checks"), h("span", { class: "btn-text", text: tr("Zaznacz wszystkie") }));
  const refreshBtn = h("button", { class: "icon-btn sm", type: "button", "aria-label": tr("Odśwież listę"), "data-tip": tr("Odśwież listę (np. po instalacji)") }, icon("refresh-cw"));
  const addBtn = h("button", { class: "btn btn-primary", type: "button", disabled: true }, icon("plus"), h("span", { text: tr("Dodaj") }));

  const visible = () => {
    const q = fold(query.trim());
    return q ? apps.filter((a) => fold(a.name).includes(q)) : apps;
  };

  function paintCount() {
    const n = selected.size;
    count.textContent = single ? `${apps.length} ${plural(apps.length, "aplikacja", "aplikacje", "aplikacji")}` : n ? tr`Zaznaczono ${n}` : `${apps.length} ${plural(apps.length, "aplikacja", "aplikacje", "aplikacji")}`;
    addBtn.disabled = !n;
    addBtn.lastChild.textContent = n ? tr`Dodaj ${n}` : tr("Dodaj");
    const vis = visible().filter((a) => !present.has(a.id));
    const allOn = vis.length > 0 && vis.every((a) => selected.has(a.id));
    allBtn.lastChild.textContent = allOn ? tr("Odznacz widoczne") : query ? tr("Zaznacz widoczne") : tr("Zaznacz wszystkie");
  }

  function card(a) {
    const on = present.has(a.id);
    const el = h(
      "button",
      {
        class: `ap-item${on ? " is-present" : ""}${selected.has(a.id) ? " is-sel" : ""}`,
        type: "button",
        role: single ? "option" : "checkbox",
        "aria-checked": single ? null : String(selected.has(a.id)),
        dataset: { id: a.id },
        "data-tip": on ? tr("Już jest na tej stronie") : a.name.length > 22 ? a.name : null,
      },
      appIconEl({ app: a.id }, { size: 64, fallback: "app-window", className: "ap-ico" }),
      h("span", { class: "ap-name", text: a.name }),
      single ? null : h("span", { class: "ap-check", "aria-hidden": "true" }, icon("check"))
    );
    return el;
  }

  function paintGrid() {
    const list = visible();
    grid.replaceChildren(...(list.length ? list.map(card) : [h("p", { class: "ap-empty", text: query ? tr("Nic nie pasuje do wyszukiwania") : tr("Brak aplikacji") })]));
    paintCount();
  }

  grid.addEventListener("click", (e) => {
    const item = e.target.closest(".ap-item");
    if (!item) return;
    const app = apps.find((a) => a.id === item.dataset.id);
    if (!app) return;
    haptic(6);
    if (single) {
      onPick?.(app);
      dlg.close();
      return;
    }
    if (present.has(app.id)) {
      toast(tr`„${app.name}” już jest na tej stronie`, { type: "info", icon: "check" });
      return;
    }
    if (selected.has(app.id)) selected.delete(app.id);
    else selected.add(app.id);
    item.classList.toggle("is-sel", selected.has(app.id));
    item.setAttribute("aria-checked", String(selected.has(app.id)));
    paintCount();
  });

  search.addEventListener("input", () => {
    query = search.value;
    paintGrid();
  });

  allBtn.addEventListener("click", () => {
    const vis = visible().filter((a) => !present.has(a.id));
    const allOn = vis.every((a) => selected.has(a.id));
    for (const a of vis) allOn ? selected.delete(a.id) : selected.add(a.id);
    paintGrid();
  });

  refreshBtn.addEventListener("click", async () => {
    refreshBtn.disabled = true;
    try {
      apps = await loadApps({ refresh: true });
      paintGrid();
      toast(tr("Lista aplikacji odświeżona"), { type: "ok", icon: "refresh-cw" });
    } catch (err) {
      toast(tr("Nie udało się odświeżyć listy"), { type: "err", detail: err.message });
    } finally {
      refreshBtn.disabled = false;
    }
  });

  const destSeg = single
    ? null
    : createSegmented({
        label: tr("Gdzie dodać"),
        value: dest,
        options: [
          { value: "current", label: tr`Na stronę „${currentPage()?.name || ""}”`, icon: "layout-grid" },
          { value: "new", label: tr("Na nową stronę"), icon: "layers" },
        ],
        onChange: (v) => (dest = v),
      });

  addBtn.addEventListener("click", () => {
    const chosen = apps.filter((a) => selected.has(a.id)).map(appButton);
    if (!chosen.length) return;
    const per = LIMITS.buttonsPerPage;
    let firstNew = null;
    let added = 0;
    let rest = chosen;
    if (dest === "current") {
      const page = currentPage();
      const room = Math.max(0, per - (page?.buttons.length || 0));
      added += addButtons(page?.id, rest.slice(0, room));
      rest = rest.slice(room);
    }
    for (let n = 1; rest.length && pages().length < LIMITS.pages; n += 1) {
      const p = addPage({ name: n === 1 ? tr("Aplikacje") : tr`Aplikacje ${n}`, icon: "app-window" });
      firstNew ||= p.id;
      added += addButtons(p.id, rest.slice(0, per));
      rest = rest.slice(per);
    }
    dlg.close();
    if (firstNew && dest === "new") emit("goto-page", { id: firstNew });
    toast(tr`Dodano ${added} ${plural(added, "aplikację", "aplikacje", "aplikacji")}`, {
      type: rest.length ? "err" : "ok",
      icon: "app-window",
      detail: rest.length
        ? tr`Nie zmieściło się ${rest.length} (limit stron).`
        : firstNew && dest === "current"
        ? tr("Część trafiła na nową stronę „Aplikacje” (limit 120 na stronę).")
        : tr("Zbędne usuniesz w trybie edycji (X na kafelku)."),
    });
  });

  const head = h("div", { class: "ap-tools" }, h("div", { class: "ap-search" }, icon("search"), search), single ? null : allBtn, refreshBtn);
  const dlg = openDialog({
    title: single ? tr("Wybierz aplikację") : tr("Aplikacje z komputera"),
    subtitle: single ? tr("Kliknij aplikację, którą ma uruchamiać przycisk") : tr("Zaznacz aplikacje, które chcesz mieć w panelu"),
    icon: "app-window",
    size: "xl",
    className: "apps-dlg",
    initialFocus: search,
    body: [head, grid],
    footer: single ? [count] : [count, h("span", { class: "spacer" }), destSeg.el, addBtn],
  });

  grid.replaceChildren(h("div", { class: "ap-empty" }, icon("loader-circle"), h("span", { text: tr("Wczytuję listę aplikacji…") })));
  loadApps()
    .then((list) => {
      apps = list;
      paintGrid();
    })
    .catch((err) => {
      grid.replaceChildren(h("p", { class: "ap-empty", text: tr`Nie udało się wczytać aplikacji: ${err.message}` }));
    });
  return dlg;
}

const KNOWN = {
  "spotify:": /spotify/i,
  "explorer.exe": /^Microsoft\.Windows\.Explorer$/i,
  "notepad.exe": /WindowsNotepad/i,
  "calc.exe": /WindowsCalculator/i,
  "wt.exe": /WindowsTerminal/i,
  "mspaint.exe": /Paint/i,
  "ms-settings:": /immersivecontrolpanel/i,
  "taskmgr.exe": /taskmgr\.exe$/i,
  "cmd.exe": /\\cmd\.exe$/i,
  "powershell.exe": /WindowsPowerShell.*powershell\.exe$/i,
  "code": /VisualStudioCode|\\code\.exe$/i,
  "chrome.exe": /^Chrome$/i,
  "msedge.exe": /^MSEdge$/i,
  "firefox.exe": /firefox/i,
  "discord": /discord/i,
  "steam": /steam/i,
};

export async function suggestAppIcons() {
  const apps = await loadApps();
  const out = [];
  for (const page of pages()) {
    for (const b of page.buttons) {
      if (b.appIcon || b.action?.type !== "open") continue;
      const target = String(b.action.target || "").trim();
      let app = null;
      const direct = appIdFromTarget(target);
      if (direct) app = apps.find((a) => a.id === direct);
      const base = target.toLowerCase().split(/[\\/]/).pop();
      if (!app && KNOWN[base]) app = apps.find((a) => KNOWN[base].test(a.id));
      if (!app && base) app = apps.find((a) => a.id.toLowerCase().endsWith(`\\${base}`));
      if (!app && b.label) app = apps.find((a) => fold(a.name) === fold(b.label));
      if (app) out.push({ page, button: b, app });
    }
  }
  return out;
}

