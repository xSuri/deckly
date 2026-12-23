import { h, icon, hasIcon, timeAgo, animate, EASE } from "./utils.js";
import { state, on, emit, findButton } from "./state.js";
import { api } from "./api.js";
import { openDialog, confirmDialog } from "./ui/dialog.js";
import { createSegmented } from "./ui/controls.js";
import { toast } from "./ui/toast.js";
import { runButton } from "./run.js";
import { accentVar, ACTION_TYPES } from "./action-types.js";
import { glyphFor } from "./glyphs.js";
import { tr, locale } from "./i18n.js";

const SOURCE = { harmonogram: [tr("Automatyzacja"), "brand"], automatyzacja: [tr("Automatyzacja"), "brand"], "menu ikony": [tr("Menu ikony"), ""], skupienie: [tr("Skupienie"), "brand"], test: ["Test", ""], panel: ["", ""] };

export async function loadHistory() {
  try {
    const res = await api("/history");
    state.history = res.history || [];
    emit("history");
  } catch {
  }
}

function row(e) {
  const hit = e.buttonId ? findButton(e.buttonId) : null;
  const [srcLabel, srcCls] = SOURCE[e.source] || ["", ""];
  const iconNode = icon((e.icon && hasIcon(e.icon) ? e.icon : glyphFor(e.emoji)) || ACTION_TYPES[e.type]?.icon || "zap");
  const body = [
    h("span", { class: "li-icon", style: { "--accent": accentVar(e.color) } }, iconNode, h("span", { class: `li-dot ${e.ok ? "ok" : "err"}`, "aria-hidden": "true" })),
    h(
      "span",
      { class: "li-text" },
      h("span", { class: "li-title", text: e.label || ACTION_TYPES[e.type]?.label || tr("Akcja") }),
      h(
        "span",
        { class: "li-sub" },
        e.ok ? null : h("span", { class: "tag err", text: tr("Błąd") }),
        srcLabel ? h("span", { class: `tag ${srcCls}`, text: srcLabel }) : null,
        h("span", { text: e.ok ? String(e.result || "").split("\n")[0].slice(0, 80) || tr("Wykonano") : e.error || tr("Nie udało się") })
      )
    ),
    h("span", { class: "li-meta", "data-tip": Number.isFinite(e.ms) ? tr`Trwało ${(e.ms / 1000).toLocaleString(locale(), { maximumFractionDigits: e.ms < 10000 ? 1 : 0 })} s` : null }, h("span", { text: timeAgo(e.at), dataset: { at: String(e.at) } })),
  ];
  if (hit && hit.button.action?.type !== "widget") {
    return h("button", { class: "list-item", type: "button", "data-tip": tr("Uruchom ponownie"), onClick: () => runButton(hit.button, { source: "history" }) }, ...body, h("span", { class: "li-go", "aria-hidden": "true" }, icon("rotate-ccw")));
  }
  return h("div", { class: "list-item" }, ...body);
}

export function openHistory() {
  let filter = "all";
  const list = h("div", { class: "list" });
  const offs = [];

  function paint() {
    const items = state.history.filter((e) => filter === "all" || !e.ok);
    if (!items.length) {
      list.replaceChildren(
        h(
          "div",
          { class: "empty" },
          h("div", { class: "empty-icon" }, icon(filter === "all" ? "history" : "circle-check")),
          h("h3", { text: filter === "all" ? tr("Jeszcze nic się nie wydarzyło") : tr("Bez błędów") }),
          h("p", { text: filter === "all" ? tr("Tu pojawią się akcje uruchomione z panelu, innych urządzeń i automatyzacji.") : tr("Wszystkie ostatnie akcje się udały.") })
        )
      );
      return;
    }
    list.replaceChildren(...items.slice(0, 120).map(row));
  }

  const seg = createSegmented({
    label: tr("Filtr"),
    value: filter,
    options: [
      { value: "all", label: tr("Wszystko") },
      { value: "err", label: tr("Błędy"), icon: "circle-alert" },
    ],
    onChange: (v) => {
      filter = v;
      paint();
    },
  });

  const dlg = openDialog({
    title: tr("Historia"),
    subtitle: tr("Ostatnie akcje z tego komputera"),
    icon: "history",
    size: "lg",
    body: [seg.el, list],
    footer: (c) => [
      h(
        "button",
        {
          class: "btn btn-ghost danger",
          type: "button",
          onClick: async () => {
            if (!state.history.length) return;
            const ok = await confirmDialog({ title: tr("Wyczyścić historię?"), message: tr("Dotyczy wszystkich urządzeń."), confirmText: tr("Wyczyść"), danger: true });
            if (!ok) return;
            try {
              await api("/history", { method: "DELETE" });
            } catch (err) {
              toast(tr("Nie udało się wyczyścić"), { type: "err", detail: err.message });
            }
          },
        },
        icon("trash-2"),
        tr("Wyczyść")
      ),
      h("span", { class: "spacer" }),
      h("button", { class: "btn btn-primary", type: "button", onClick: () => c.close() }, tr("Zamknij")),
    ],
    onClose: () => offs.forEach((f) => f()),
  });

  paint();
  loadHistory();
  offs.push(
    on("history", paint),
    on("history:new", (e) => {
      if (filter === "err" && e.ok) return;
      const el = row(e);
      list.querySelector(".empty")?.remove();
      list.prepend(el);
      while (list.children.length > 120) list.lastElementChild.remove();
      animate(el, [{ opacity: 0, transform: "translateY(-8px) scale(0.98)" }, { opacity: 1, transform: "none" }], { duration: 300, easing: EASE.out });
    })
  );
  const t = setInterval(() => {
    if (!dlg.el.isConnected) return clearInterval(t);
    list.querySelectorAll("[data-at]").forEach((s) => (s.textContent = timeAgo(Number(s.dataset.at))));
  }, 30000);
  return dlg;
}
