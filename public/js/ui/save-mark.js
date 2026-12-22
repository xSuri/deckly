import { h, icon, animate } from "../utils.js";
import { tr } from "../i18n.js";

export function saveMark() {
  const el = h("span", { class: "save-mark", role: "status" });
  let state = "";
  let timer = 0;
  const show = (next, name, text) => {
    clearTimeout(timer);
    if (state === next) return;
    state = next;
    el.dataset.state = next;
    const body = h("span", { class: "save-mark-in" }, icon(name), h("span", { class: "save-mark-text", text }));
    el.replaceChildren(body);
    animate(body, [{ opacity: 0, transform: "scale(0.9)" }, { opacity: 1, transform: "none" }], { duration: 160 });
  };
  const clear = () => {
    clearTimeout(timer);
    state = "";
    el.dataset.state = "";
    el.replaceChildren();
  };
  return {
    el,
    clear,
    saving: () => show("saving", "refresh-cw", tr("Zapisuję…")),
    saved() {
      show("saved", "check", tr("Zapisano"));
      timer = setTimeout(clear, 2200);
    },
  };
}
