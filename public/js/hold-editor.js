import { h, icon } from "./utils.js";
import { pages } from "./state.js";
import { openDialog } from "./ui/dialog.js";
import { createSelect } from "./ui/select.js";
import { toast } from "./ui/toast.js";
import { renderActionForm } from "./action-forms.js";
import { ACTION_TYPES, TYPE_ORDER, defaultAction, validateAction } from "./action-types.js";
import { tr } from "./i18n.js";

export function openHoldEditor({ action = null } = {}) {
  let draft = structuredClone(action) || { type: "tool", tool: "projects" };
  let answer;
  const host = h("div");
  const paint = () => host.replaceChildren(renderActionForm(draft, { pages: pages(), onChange: (a) => (draft = a) }));
  const type = createSelect({
    label: tr("Typ akcji"),
    value: draft.type,
    options: TYPE_ORDER.filter((t) => t !== "widget").map((t) => ({ value: t, label: ACTION_TYPES[t].label, desc: ACTION_TYPES[t].desc, icon: ACTION_TYPES[t].icon })),
    onChange: (t) => {
      draft = defaultAction(t);
      paint();
    },
  });
  paint();
  const save = () => {
    const ok = validateAction(draft, { pages: pages() });
    if (ok !== true) return toast(ok, { type: "err" });
    answer = draft;
    ctrl.close();
  };
  const ctrl = openDialog({
    title: tr("Druga akcja"),
    subtitle: tr("Uruchamia się po przytrzymaniu kafelka"),
    icon: "hand",
    size: "md",
    className: "dlg-hold",
    body: [h("div", { class: "field" }, h("span", { class: "field-label", text: tr("Co ma zrobić przytrzymanie") }), type.el), host],
    footer: [
      action ? h("button", { class: "btn btn-ghost danger", type: "button", onClick: () => ((answer = null), ctrl.close()) }, icon("trash-2"), tr("Usuń")) : h("button", { class: "btn btn-ghost", type: "button", onClick: () => ctrl.close() }, tr("Anuluj")),
      h("span", { class: "spacer" }),
      h("button", { class: "btn btn-primary", type: "button", onClick: save }, icon("check"), tr("Zapisz")),
    ],
  });
  return ctrl.closed.then(() => answer);
}
