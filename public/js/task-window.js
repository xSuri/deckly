import { h, icon, setText, copyText, haptic } from "./utils.js";
import { on } from "./state.js";
import { api } from "./api.js";
import { toast } from "./ui/toast.js";
import { openDialog } from "./ui/dialog.js";
import { onTick } from "./widget-kit.js";
import { runButton } from "./run.js";
import { buttonOf, markSeen, stateMark, taskOf, taskText, tookText, taskClock } from "./tasks.js";
import { describeAction } from "./action-types.js";
import { tr } from "./i18n.js";

let opened = null;

export function openTaskWindow({ id, button = null, instant = false } = {}) {
  if (opened?.id === id) return opened.ctrl;
  opened?.ctrl.close();
  const b = button || buttonOf(id);
  const mark = h("span", { class: "tk-state-mark" });
  const text = h("b", { role: "status" });
  const code = h("span", { class: "tk-code" });
  const more = h("p", { class: "field-hint", hidden: true, text: tr("Widać tylko ostatnie 400 wierszy.") });
  const out = h("pre", { class: "clip-pc tk-out", tabindex: "0", "aria-label": tr("Wynik polecenia") });
  const none = h("p", { class: "field-hint tk-none" });
  const copy = h("button", { class: "btn btn-soft", type: "button", disabled: true }, icon("copy"), tr("Kopiuj"));
  const stop = h("button", { class: "btn btn-soft", type: "button", hidden: true }, icon("square"), tr("Zatrzymaj"));
  const again = h("button", { class: "btn btn-primary", type: "button", hidden: true }, icon("play"), tr("Uruchom ponownie"));
  let lines = [];
  let drawn = "";
  let busy = false;
  let missing = "";
  let alive = true;

  function paint() {
    const t = taskOf(id);
    if (mark.dataset.s !== (t?.state || "")) {
      mark.dataset.s = t?.state || "";
      mark.replaceChildren(stateMark(t));
    }
    setText(text, t ? { run: tr("Pracuje"), ok: tr("Gotowe"), fail: tr("Błąd"), stop: tr("Zatrzymane") }[t.state] : tr("Jeszcze nie uruchomione"));
    setText(code, !t ? "" : t.state === "run" ? taskClock(t) : [tookText(t.ms), t.state === "fail" && Number.isInteger(t.code) && tr`kod ${t.code}`].filter(Boolean).join(" · "));
    const running = t?.state === "run";
    stop.hidden = !running;
    again.hidden = running || !b;
    copy.disabled = !lines.length;
    out.hidden = !lines.length;
    none.hidden = lines.length > 0;
    setText(none, missing || (running ? tr("Czekam na pierwszy wiersz…") : tr("Polecenie niczego nie wypisało.")));
    if (t && !running) markSeen(t);
  }

  async function load() {
    if (busy || !alive) return;
    busy = true;
    try {
      const { task } = await api(`/tasks/${encodeURIComponent(id)}`);
      missing = "";
      const next = task.lines.join("\n");
      if (next !== drawn) {
        const low = !drawn || out.scrollHeight - out.scrollTop - out.clientHeight < 24;
        drawn = next;
        lines = next.trim() ? task.lines : [];
        out.textContent = next;
        if (low) requestAnimationFrame(() => (out.scrollTop = out.scrollHeight));
      }
      more.hidden = !task.cut;
    } catch (err) {
      if (err.status === 404) {
        lines = [];
        drawn = "";
        missing = err.message;
      }
    } finally {
      busy = false;
      if (alive) paint();
    }
  }

  copy.addEventListener("click", async () => {
    if (!(await copyText(drawn))) return toast(tr("Nie udało się skopiować"), { type: "err" });
    haptic(8);
    toast(tr("Skopiowano wynik"), { type: "ok", icon: "copy", duration: 1800 });
  });
  stop.addEventListener("click", async () => {
    stop.disabled = true;
    try {
      await api(`/tasks/${encodeURIComponent(id)}`, { method: "DELETE" });
    } catch (err) {
      if (!err.pin) toast(tr("Nie udało się zatrzymać"), { type: "err", detail: err.message });
    } finally {
      stop.disabled = false;
    }
  });
  again.addEventListener("click", async () => {
    again.disabled = true;
    await runButton(b, { source: "result", again: true, test: id === "test" });
    again.disabled = false;
    load();
  });

  const offs = [
    on("live:tasks", (t) => {
      if (t && t.id !== id) return;
      paint();
      load();
    }),
    onTick(() => {
      if (taskOf(id)?.state !== "run") return;
      paint();
      load();
    }),
  ];
  const ctrl = openDialog({
    title: b?.label || tr("Wynik polecenia"),
    subtitle: b ? describeAction(b.action) : "",
    icon: "list-checks",
    size: "lg",
    className: "dlg-task",
    instant,
    body: [h("div", { class: "tk-head" }, mark, text, code), more, none, out],
    footer: [copy, h("span", { class: "spacer" }), stop, again],
    onClose: () => {
      alive = false;
      opened = null;
      offs.forEach((off) => off());
    },
  });
  opened = { id, ctrl };
  paint();
  load();
  return ctrl;
}
