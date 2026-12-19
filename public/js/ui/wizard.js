import { h, icon, animate, EASE, haptic, isTyping } from "../utils.js";
import { openDialog } from "./dialog.js";
import { toast } from "./toast.js";
import { tr } from "../i18n.js";

export function openWizard(opts) {
  const { steps, free = false, finishText = tr("Zapisz"), finishIcon = "check", onFinish } = opts;
  let index = 0;
  const panes = new Map();
  const stepBtns = [];
  const lines = [];
  const done = new Set();

  const view = h("div", { class: "wiz-view" });
  const stepper = h("nav", { class: "wiz-steps", "aria-label": tr("Kroki") });
  steps.forEach((s, i) => {
    if (i > 0) {
      const line = h("span", { class: "wiz-line", "aria-hidden": "true" }, h("i"));
      lines.push(line);
      stepper.append(line);
    }
    const b = h(
      "button",
      { class: "wiz-step", type: "button", onClick: () => jump(i) },
      h("span", { class: "wiz-num" }, String(i + 1)),
      h("span", { class: "wiz-label", text: s.title })
    );
    stepBtns.push(b);
    stepper.append(b);
  });
  const root = h("div", { class: "wiz" }, stepper, view);

  const backBtn = h("button", { class: "btn btn-ghost", type: "button", "aria-label": tr("Wstecz"), onClick: () => back() }, icon("chevron-left"), h("span", { class: "btn-text", text: tr("Wstecz") }));
  const nextBtn = h("button", { class: "btn btn-primary", type: "button", "aria-label": tr("Dalej"), onClick: () => next() }, h("span", { class: "btn-text", text: tr("Dalej") }), icon("chevron-right"));
  const finishBtn = h("button", { class: "btn btn-primary", type: "button", onClick: () => finish() }, icon(finishIcon), h("span", { text: finishText }));
  const extraSlot = h("div", { class: "wiz-extra" });
  const spacer = h("span", { class: "wiz-spacer" });

  const ctx = {
    get index() {
      return index;
    },
    next: () => next(),
    back: () => back(),
    go: (i) => jump(i),
    finish: () => finish(),
    refreshExtra: () => paintFooter(),
    shake: (el) => shake(el),
    dialog: null,
  };

  const dlg = openDialog({
    title: opts.title,
    subtitle: opts.subtitle,
    icon: opts.icon,
    emoji: opts.emoji,
    size: opts.size || "lg",
    className: "wiz-dlg",
    flush: true,
    body: root,
    onClose: opts.onClose,
  });
  ctx.dialog = dlg;

  function paneFor(i) {
    if (!panes.has(i)) {
      const s = steps[i];
      const pane = h(
        "section",
        { class: "wiz-pane", "aria-label": s.title },
        s.lead ? h("p", { class: "wiz-lead", text: s.lead }) : null,
        s.render(ctx)
      );
      panes.set(i, pane);
    }
    return panes.get(i);
  }

  function paintStepper() {
    stepBtns.forEach((b, i) => {
      const isDone = done.has(i) && i !== index;
      b.classList.toggle("is-current", i === index);
      b.classList.toggle("is-done", isDone);
      b.setAttribute("aria-current", i === index ? "step" : "false");
      b.disabled = !free && i > index && !done.has(i - 1);
      const num = b.firstElementChild;
      num.replaceChildren(isDone ? icon("check") : String(i + 1));
    });
    lines.forEach((l, i) => l.classList.toggle("is-done", i < index || (done.has(i) && done.has(i + 1))));
  }

  function paintFooter() {
    const last = index === steps.length - 1;
    const extra = steps[index].extra?.(ctx);
    extraSlot.replaceChildren(...(extra ? [extra] : []));
    const items = [];
    if (index > 0) items.push(backBtn);
    if (extra) items.push(extraSlot);
    items.push(spacer);
    if (!last) {
      nextBtn.className = free ? "btn btn-soft" : "btn btn-primary";
      items.push(nextBtn);
    }
    if (last || free) items.push(finishBtn);
    dlg.setFooter(items);
  }

  function show(i, dir) {
    const prevPane = panes.get(index);
    const fromH = dlg.panel.getBoundingClientRect().height;
    index = i;
    const pane = paneFor(i);
    if (prevPane && prevPane !== pane) prevPane.remove();
    if (!pane.isConnected) view.append(pane);
    view.scrollTop = 0;
    paintStepper();
    paintFooter();
    steps[i].onEnter?.(ctx);

    if (dir) {
      animate(pane, [{ opacity: 0, transform: `translateX(${dir * 26}px)` }, { opacity: 1, transform: "none" }], { duration: 260, easing: EASE.out });
      if (!dlg.sheet) {
        const toH = dlg.panel.getBoundingClientRect().height;
        if (Math.abs(toH - fromH) > 4) {
          animate(dlg.panel, [{ height: `${fromH}px` }, { height: `${toH}px` }], { duration: 240, easing: EASE.out });
        }
      }
    }
    if (dir && matchMedia("(pointer: fine)").matches) {
      const first = pane.querySelector("input:not([type=hidden]), textarea");
      if (first && !first.closest("[hidden]")) requestAnimationFrame(() => first.focus({ preventScroll: true }));
    }
  }

  function shake(el = nextBtn) {
    haptic([10, 40, 10]);
    animate(el, [{ transform: "translateX(0)" }, { transform: "translateX(-6px)" }, { transform: "translateX(5px)" }, { transform: "translateX(-3px)" }, { transform: "translateX(0)" }], { duration: 320, easing: "ease-out" });
  }

  let errToast = null;
  function validate(i) {
    const r = steps[i].validate ? steps[i].validate(ctx) : true;
    if (r === true || r === undefined) {
      done.add(i);
      errToast?.dismiss();
      errToast = null;
      return true;
    }
    done.delete(i);
    if (i !== index) show(i, i < index ? -1 : 1);
    errToast?.dismiss();
    errToast = toast(String(r), { type: "err" });
    flagEmpty(panes.get(i));
    return false;
  }

  function flagEmpty(pane) {
    const f = [...(pane?.querySelectorAll("input:not([type=hidden]):not([type=search]):not([disabled]), textarea") || [])].find((x) => !x.value.trim() && !x.closest("[hidden]"));
    if (!f) return;
    f.setAttribute("aria-invalid", "true");
    f.addEventListener("input", () => f.removeAttribute("aria-invalid"), { once: true });
    requestAnimationFrame(() => f.focus());
  }

  function next() {
    if (!validate(index)) {
      shake(index === steps.length - 1 ? finishBtn : nextBtn);
      return;
    }
    if (index < steps.length - 1) {
      haptic(6);
      show(index + 1, 1);
    }
  }

  function back() {
    if (index > 0) show(index - 1, -1);
  }

  function jump(i) {
    if (i === index) return;
    if (i < index) return show(i, -1);
    for (let k = index; k < i; k++) {
      if (!validate(k)) {
        shake(stepBtns[i]);
        return;
      }
    }
    show(i, 1);
  }

  let busy = false;
  async function finish() {
    if (busy) return;
    for (let k = 0; k < steps.length; k++) {
      if (!validate(k)) {
        shake(finishBtn);
        return;
      }
    }
    busy = true;
    finishBtn.classList.add("is-loading");
    try {
      const ok = await onFinish?.(ctx);
      if (ok !== false) dlg.close(true);
    } catch (err) {
      toast(err.message || tr("Nie udało się zapisać"), { type: "err" });
      shake(finishBtn);
    } finally {
      busy = false;
      finishBtn.classList.remove("is-loading");
    }
  }

  root.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing) return;
    const t = e.target;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      finish();
    } else if (t.tagName === "INPUT" && isTyping(e) && t.type !== "search") {
      e.preventDefault();
      if (index === steps.length - 1) finish();
      else next();
    }
  });

  if (free) steps.forEach((_, i) => done.add(i));
  show(Math.min(Math.max(0, opts.start || 0), steps.length - 1), 0);
  return ctx;
}
