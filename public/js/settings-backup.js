import { h, icon, plural } from "./utils.js";
import { state, emit } from "./state.js";
import { api, restoreBackup, settledRev } from "./api.js";
import { confirmDialog } from "./ui/dialog.js";
import { toast } from "./ui/toast.js";
import { tr, locale } from "./i18n.js";

const KINDS = {
  day: { icon: "history", color: "cyan", text: tr("Automatyczna") },
  manual: { icon: "save", color: "gold", text: tr("Zrobiona ręcznie") },
  before: { icon: "undo-2", color: "violet", text: tr("Sprzed wczytania kopii") },
};

const dateText = (ms) => new Date(ms).toLocaleString(locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const pagesText = (n) => `${n} ${plural(n, "strona", "strony", "stron")}`;
const buttonsText = (n) => `${n} ${plural(n, "przycisk", "przyciski", "przycisków")}`;

async function download() {
  try {
    const res = await fetch("/api/export", { headers: state.pin ? { "X-Pin": state.pin } : {} });
    if (!res.ok) throw new Error(tr`Błąd ${res.status}`);
    const blob = await res.blob();
    const a = h("a", { href: URL.createObjectURL(blob), download: tr`deckly-kopia-${new Date().toISOString().slice(0, 10)}.json` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast(tr("Pobrano kopię"), { type: "ok", icon: "download" });
  } catch (err) {
    toast(tr("Nie udało się pobrać kopii"), { type: "err", detail: err.message });
  }
}

async function putBack(source, rev) {
  try {
    await restoreBackup(source, rev);
    state.pageIndex = 0;
    emit("config", { source: "import" });
    toast(tr("Wczytano kopię"), { type: "ok", icon: "undo-2" });
    return true;
  } catch (err) {
    if (!err.changedElsewhere) {
      toast(tr("Nie udało się wczytać kopii"), { type: "err", detail: err.message });
      return false;
    }
    const fresh = await settledRev();
    const anyway = await confirmDialog({
      title: tr("Panel właśnie się zmienił"),
      message: tr("Ktoś zapisał zmiany na innym urządzeniu. Wczytanie kopii usunie także te zmiany."),
      confirmText: tr("Wczytaj mimo to"),
      danger: true,
      iconName: "undo-2",
    });
    return anyway ? putBack(source, fresh) : false;
  }
}

async function readFile(f) {
  let problem = f.size > 1024 * 1024 ? tr("Plik jest za duży (maks. 1 MB)") : "";
  let data = null;
  if (!problem) {
    try {
      data = JSON.parse(await f.text());
      if (!Array.isArray(data?.pages) || !data.pages.length) problem = tr("W pliku nie ma stron z przyciskami");
    } catch {
      problem = tr("Ten plik nie wygląda na kopię ustawień panelu");
    }
  }
  if (!problem) return data;
  toast(problem, { type: "err" });
  return null;
}

async function askAndPutBack(title, source, pages, buttons) {
  const rev = await settledRev();
  const ok = await confirmDialog({
    title,
    message: tr`W tej kopii jest: ${pagesText(pages)}, ${buttonsText(buttons)}. Zastąpią obecne strony i automatyzacje. Obecny panel zapisze się najpierw jako kopia, a PIN zostaje bez zmian.`,
    confirmText: tr("Wczytaj kopię"),
    iconName: "undo-2",
  });
  return ok && putBack(source, rev);
}

export function backupTab(section) {
  const list = h("div", { class: "list bk-list", "aria-live": "polite" }, h("div", { class: "dev-empty", text: tr("Wczytuję kopie…") }));

  const row = (b) => {
    const kind = KINDS[b.kind] || KINDS.day;
    const when = dateText(b.at);
    return h(
      "div",
      { class: "list-item bk-row", dataset: { id: b.id } },
      h("span", { class: "li-icon", style: `--accent: var(--${kind.color})`, "aria-hidden": "true" }, icon(kind.icon)),
      h("span", { class: "li-text" }, h("span", { class: "li-title", text: when }), h("span", { class: "li-sub bk-sub", text: `${kind.text} · ${pagesText(b.pages)}, ${buttonsText(b.buttons)}` })),
      h("button", { class: "btn btn-soft btn-sm", type: "button", "aria-label": tr`Przywróć kopię z ${when}`, onClick: async () => {
        if (await askAndPutBack(tr`Przywrócić kopię z ${when}?`, { id: b.id }, b.pages, b.buttons)) load();
      } }, tr("Przywróć"))
    );
  };
  const show = (items) =>
    list.replaceChildren(...(items.length ? items.map(row) : [h("div", { class: "dev-empty", text: tr("Nie ma jeszcze żadnej kopii. Pierwsza powstanie przy najbliższej zmianie w panelu.") })]));
  async function load() {
    try {
      show((await api("/backups")).backups);
    } catch (err) {
      list.replaceChildren(h("div", { class: "dev-empty", text: tr`Nie udało się wczytać kopii. ${err.message}` }));
    }
  }

  const nowBtn = h("button", { class: "btn btn-soft", type: "button" }, icon("save"), tr("Zrób kopię teraz"));
  nowBtn.addEventListener("click", async () => {
    nowBtn.disabled = true;
    try {
      await settledRev();
      const res = await api("/backups", { method: "POST", body: {} });
      show(res.backups);
      toast(res.created ? tr("Zapisano kopię") : tr("Nic się nie zmieniło od ostatniej kopii"), { type: res.created ? "ok" : "info", icon: "save" });
    } catch (err) {
      toast(tr("Nie udało się zapisać kopii"), { type: "err", detail: err.message });
    } finally {
      nowBtn.disabled = false;
    }
  });

  const file = h("input", { type: "file", accept: "application/json,.json", hidden: true });
  file.addEventListener("change", async () => {
    const f = file.files?.[0];
    file.value = "";
    const data = f && (await readFile(f));
    if (!data) return;
    const buttons = data.pages.reduce((n, p) => n + (p?.buttons?.length || 0), 0);
    if (await askAndPutBack(tr("Wczytać kopię z pliku?"), { data: { settings: data.settings, pages: data.pages, schedules: data.schedules } }, data.pages.length, buttons)) load();
  });

  load();
  return [
    section(tr("Kopie na tym komputerze"), tr("Deckly sam zapisuje kopię raz dziennie, przed pierwszą zmianą w panelu. Zostaje 14 ostatnich dni i 10 kopii zrobionych ręcznie."), h("div", { class: "btn-row" }, nowBtn), list),
    section(
      tr("Kopia w pliku"),
      tr("Strony, przyciski i automatyzacje w jednym pliku, na przykład na inny komputer. Bez PIN-u i kluczy Smarthome."),
      h("div", { class: "btn-row" }, h("button", { class: "btn btn-soft", type: "button", onClick: download }, icon("download"), tr("Pobierz kopię")), h("button", { class: "btn btn-soft", type: "button", onClick: () => file.click() }, icon("upload"), tr("Wczytaj z pliku")), file)
    ),
  ];
}
