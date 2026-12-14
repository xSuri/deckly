import { h, icon, flip, plural } from "../utils.js";
import { openPopover } from "./popover.js";
import { buildListbox } from "./select.js";

export function createMultiSelect({ options, values = [], onChange, placeholder = "Wybierz…", label = "", maxChips = 4, searchable, unit = ["pozycja", "pozycje", "pozycji"] }) {
  let sel = new Set(values);
  const chips = h("span", { class: "ms-chips" });
  const field = h(
    "div",
    {
      class: "ms",
      role: "button",
      tabindex: "0",
      "aria-haspopup": "listbox",
      "aria-expanded": "false",
      "aria-label": label || placeholder,
    },
    chips,
    h("span", { class: "select-chev", "aria-hidden": "true" }, icon("chevron-down"))
  );

  const ordered = () => options.filter((o) => sel.has(o.value));

  function paint(animateChange = false) {
    const mutate = () => {
      chips.replaceChildren();
      const list = ordered();
      if (!list.length) {
        chips.append(h("span", { class: "ms-placeholder", text: placeholder }));
        return;
      }
      for (const o of list.slice(0, maxChips)) {
        chips.append(
          h(
            "span",
            { class: "ms-chip", dataset: { v: String(o.value) } },
            o.emoji ? h("b", { text: o.emoji, "aria-hidden": "true" }) : o.icon ? icon(o.icon) : null,
            h("span", { text: o.label }),
            h(
              "button",
              {
                type: "button",
                "aria-label": `Usuń ${o.label}`,
                onClick: (e) => {
                  e.stopPropagation();
                  toggle(o.value);
                },
              },
              icon("x")
            )
          )
        );
      }
      if (list.length > maxChips) chips.append(h("span", { class: "ms-more", text: `+${list.length - maxChips}` }));
    };
    if (animateChange) flip([...chips.children], mutate, { duration: 220 });
    else mutate();
  }

  function emit() {
    paint(true);
    onChange?.(ordered().map((o) => o.value));
  }

  function toggle(v) {
    if (sel.has(v)) sel.delete(v);
    else sel.add(v);
    emit();
    lb?.refresh();
    updateCount?.();
  }

  let lb = null;
  let updateCount = null;

  function open() {
    openPopover({
      anchor: field,
      title: label || placeholder,
      matchWidth: true,
      className: "ms-pop",
      onClose: () => {
        lb = null;
        updateCount = null;
      },
      content: (ctrl) => {
        const count = h("span", { class: "ms-count" });
        updateCount = () => {
          const n = sel.size;
          count.textContent = n ? `${n} ${plural(n, ...unit)}` : "Nic nie wybrano";
        };
        const tools = [
          h(
            "button",
            {
              class: "btn btn-soft btn-sm",
              type: "button",
              onClick: () => {
                options.filter((o) => !o.disabled).forEach((o) => sel.add(o.value));
                emit();
                lb.refresh();
                updateCount();
              },
            },
            icon("list-checks"),
            "Wszystko"
          ),
          h(
            "button",
            {
              class: "btn btn-ghost btn-sm",
              type: "button",
              onClick: () => {
                sel.clear();
                emit();
                lb.refresh();
                updateCount();
              },
            },
            "Wyczyść"
          ),
          count,
        ];
        lb = buildListbox({ options, multi: true, label, searchable, tools, isSelected: (v) => sel.has(v), onPick: (v) => toggle(v) });
        updateCount();
        lb.focus({ keyboard: !ctrl.isSheet });
        const done = ctrl.isSheet
          ? h("div", { class: "pop-foot" }, h("button", { class: "btn btn-primary btn-block", type: "button", onClick: () => ctrl.close() }, "Gotowe"))
          : null;
        return h("div", { class: "lb-wrap" }, lb.node, done);
      },
    });
  }

  field.addEventListener("click", open);
  field.addEventListener("keydown", (e) => {
    if (e.target !== field) return;
    if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
      e.preventDefault();
      open();
    } else if (e.key === "Backspace" && sel.size) {
      const last = ordered().pop();
      if (last) toggle(last.value);
    }
  });

  paint();
  return {
    el: field,
    get values() {
      return ordered().map((o) => o.value);
    },
    set(vals) {
      sel = new Set(vals);
      paint();
    },
    setOptions(next) {
      options = next;
      paint();
    },
  };
}
