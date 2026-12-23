import { h, plural } from "./utils.js";
import { state, on, pages } from "./state.js";

const AGENTS = ["claude", "codex"];

export function waitingOn(page) {
  const shown = new Set((page?.buttons || []).filter((b) => b.action?.type === "widget").map((b) => b.action.widget));
  return AGENTS.reduce((n, id) => n + (shown.has(id) ? state.live[id]?.counts?.waiting || 0 : 0), 0);
}

export const waitingText = (n) => (n ? `${n} ${plural(n, "sesja czeka", "sesje czekają", "sesji czeka")}` : "");

export function mountPageMarks(hosts) {
  const paint = () => {
    for (const host of hosts) {
      for (const tab of host.querySelectorAll(".tab[data-page]")) {
        const page = pages().find((p) => p.id === tab.dataset.page);
        const n = waitingOn(page);
        let mark = tab.querySelector(".tab-wait");
        if (!mark) {
          if (!n) continue;
          mark = h("i", { class: "tab-wait", "aria-hidden": "true" });
          tab.querySelector(".tab-emoji")?.append(mark);
          void mark.offsetWidth;
        }
        mark.classList.toggle("is-shown", n > 0);
        tab.setAttribute("aria-label", n ? `${page.name}, ${waitingText(n)}` : page?.name || "");
      }
    }
  };
  on("tabs-rendered", paint);
  for (const id of AGENTS) on(`live:${id}`, paint);
  paint();
}
