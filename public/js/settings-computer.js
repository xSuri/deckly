import { h, icon, haptic } from "./utils.js";
import { on, isGuest } from "./state.js";
import { api } from "./api.js";
import { toast } from "./ui/toast.js";
import { confirmDialog } from "./ui/dialog.js";
import { createSegmented, createSwatches, toggleRow } from "./ui/controls.js";
import { fmtBytes } from "./charts.js";

const TB_ROWS = [
  { value: "cpu", label: "Procesor", desc: "obciążenie i temperatura", icon: "cpu" },
  { value: "gpu", label: "Karta graficzna", desc: "obciążenie i temperatura", icon: "gpu" },
  { value: "ram", label: "Pamięć RAM", desc: "procent i zajęte GB", icon: "memory-stick" },
  { value: "vram", label: "Pamięć karty", desc: "zajęte GB grafiki", icon: "layers" },
  { value: "net", label: "Sieć", desc: "pobieranie i wysyłanie", icon: "arrow-down-up" },
];
const TB_COLORS = [
  { value: "multi", label: "Każdy inny", c1: "var(--cyan)", c2: "var(--violet)" },
  { value: "cyan", label: "Turkus", c1: "var(--cyan)", c2: "var(--cyan)" },
  { value: "violet", label: "Fiolet", c1: "var(--violet)", c2: "var(--violet)" },
  { value: "green", label: "Zieleń", c1: "var(--green)", c2: "var(--green)" },
  { value: "amber", label: "Bursztyn", c1: "var(--gold)", c2: "var(--gold)" },
  { value: "rose", label: "Róż", c1: "var(--pink)", c2: "var(--pink)" },
];

function tbPreview() {
  const spark = (d) => `<svg viewBox="0 0 48 14" preserveAspectRatio="none" aria-hidden="true"><path class="tbp-area" d="${d} L48 14 L0 14 Z"/><path class="tbp-line" d="${d}"/></svg>`;
  const row = (label, pct, d) => {
    const s = h("span", { class: "tbp-spark" });
    s.innerHTML = spark(d);
    return h("div", { class: "tbp-row" }, h("span", { class: "tbp-label", text: label }), s, h("span", { class: "tbp-val", text: pct }));
  };
  const el = h(
    "div",
    { class: "tbp", "aria-hidden": "true" },
    row("CPU", "24%", "M0 11 L6 10 L12 12 L18 7 L24 9 L30 5 L36 8 L42 6 L48 8"),
    row("GPU", "61%", "M0 8 L6 9 L12 5 L18 6 L24 3 L30 6 L36 4 L42 5 L48 3")
  );
  return { el, set: (hex) => el.style.setProperty("--pc", hex) };
}

function orderPicker({ items, values, onChange, min = 0, max = Infinity, label, minText, maxText, toastIcon }) {
  let rows = [...values];
  const el = h("div", { class: "tb-rows", role: "group", "aria-label": label });
  const btns = items.map((r) => {
    const num = h("span", { class: "tb-num", "aria-hidden": "true" });
    const b = h(
      "button",
      { class: "tb-row fx", type: "button", "aria-pressed": "false" },
      h("span", { class: "tb-row-ico", "aria-hidden": "true" }, icon(r.icon)),
      h("span", { class: "tb-row-text" }, h("b", { text: r.label }), h("small", { text: r.desc })),
      num
    );
    b.addEventListener("click", () => {
      const i = rows.indexOf(r.value);
      if (i >= 0) {
        if (rows.length <= min) return toast(minText, { icon: toastIcon });
        rows.splice(i, 1);
      } else {
        if (rows.length >= max) return toast(maxText, { icon: toastIcon });
        rows.push(r.value);
      }
      haptic(6);
      paint();
      onChange([...rows]);
    });
    el.append(b);
    return { b, num, r };
  });
  function paint() {
    for (const { b, num, r } of btns) {
      const i = rows.indexOf(r.value);
      b.setAttribute("aria-pressed", String(i >= 0));
      num.textContent = i >= 0 ? String(i + 1) : "";
    }
  }
  paint();
  return { el, set(v) { rows = [...v]; paint(); } };
}

const nbsp = (t) => String(t).replace(/ /g, "\u00a0");

const rowPicker = (values, onChange) =>
  orderPicker({
    items: TB_ROWS,
    values,
    onChange,
    min: 1,
    max: 4,
    label: "Parametry na pasku zadań",
    minText: "Zostaw co najmniej jeden parametr",
    maxText: "Na pasku zmieszczą się najwyżej 4 parametry",
    toastIcon: "chart-line",
  });

let tbCache = null;
let admCache = null;
const tbSig = (st) => JSON.stringify([st.taskbar, Boolean(st.gpu), Boolean(st.app), (st.disks || []).map((d) => d.id)]);

export function prefetchComputer() {
  if (isGuest()) return;
  api("/taskbar").then((st) => (tbCache = st), () => {});
  api("/fans", { signal: AbortSignal.timeout(4000) }).then((st) => (admCache = st), () => {});
}

function taskbarSection() {
  const box = h("div", { class: "form-stack" });
  let shown = "";
  let touched = false;
  const fresh = api("/taskbar").then((st) => { if (!touched) tbCache = st; return st; });
  if (tbCache) draw(tbCache);
  else box.append(h("p", { class: "field-hint", text: "Sprawdzam…" }));
  fresh.then(
    (st) => !touched && tbSig(st) !== shown && draw(st),
    () => !shown && box.replaceChildren(h("p", { class: "field-hint", text: "Nie udało się odczytać ustawień paska zadań." }))
  );
  return box;

  function draw(st) {
    shown = tbSig(st);
    let tb = st.taskbar;
    const save = async (patch, undo) => {
      touched = true;
      try {
        const res = await api("/taskbar", { method: "POST", body: patch });
        tb = res.taskbar;
        tbCache = { ...st, taskbar: tb };
        shown = tbSig(tbCache);
      } catch (err) {
        toast("Nie udało się zapisać", { type: "err", detail: err.message });
        undo?.();
      }
    };
    const opts = h("div", { class: "form-stack tb-opts" });
    const onRow = toggleRow({
      title: "Parametry na pasku zadań",
      desc: "Wykresy obok zegara Windows. Kliknięcie otwiera monitor komputera.",
      iconName: "chart-line",
      checked: tb.on,
      onChange: (v) => {
        opts.hidden = !v;
        save({ on: v }, () => {
          onRow.set(!v, false);
          opts.hidden = v;
        });
      },
    });
    opts.hidden = !tb.on;
    const rows = rowPicker(tb.rows, (v) => save({ rows: v }, () => rows.set(tb.rows)));
    const chart = createSegmented({
      full: true,
      label: "Wykres",
      value: tb.chart,
      options: [
        { value: "area", label: "Wypełniony", icon: "chart-area" },
        { value: "line", label: "Linia", icon: "chart-line" },
        { value: "bars", label: "Słupki", icon: "audio-lines" },
        { value: "bar", label: "Pasek", icon: "minus" },
      ],
      onChange: (v) => save({ chart: v }),
    });
    const motion = createSegmented({
      full: true,
      label: "Zmiana liczb",
      value: tb.motion,
      options: [
        { value: "roll", label: "Przewijane cyfry" },
        { value: "fade", label: "Przenikanie" },
        { value: "off", label: "Bez animacji" },
      ],
      onChange: (v) => save({ motion: v }),
    });
    let colorTimer = 0;
    const saveColor = (v) => {
      clearTimeout(colorTimer);
      colorTimer = setTimeout(() => save({ color: v }), v.startsWith("#") ? 300 : 0);
    };
    const prev = tbPreview();
    const colors = createSwatches({
      colors: TB_COLORS,
      value: tb.color,
      gradient: true,
      label: "Kolory wykresów",
      custom: { label: "Własny kolor", title: "Własny kolor wykresów", previewEl: prev.el, preview: prev.set },
      onChange: saveColor,
    });
    const temp = toggleRow({ title: "Temperatura obok obciążenia", desc: "Procesor z HWiNFO albo trybu administratora, karta graficzna z NVIDIA", iconName: "thermometer", checked: tb.temp, onChange: (v) => save({ temp: v }, () => temp.set(!v, false)) });
    const claudeRow = toggleRow({ title: "Claude po lewej", desc: "Limit Claude w procentach i sesje: czeka na Ciebie, w toku, gotowe. Kliknięcie otwiera okno Claude.", iconName: "bot", checked: Boolean(tb.claude), onChange: (v) => save({ claude: v }, () => claudeRow.set(!v, false)) });
    const peekRow = toggleRow({
      title: "Szczegóły po najechaniu",
      desc: "Okienko nad paskiem ze wszystkimi odczytami, a nad Claude limity, tokeny i model",
      iconName: "eye",
      checked: tb.peek !== false,
      onChange: (v) => {
        diskField.hidden = !v;
        save({ peek: v }, () => {
          peekRow.set(!v, false);
          diskField.hidden = v;
        });
      },
    });
    const wanted = tb.disks || [];
    const diskItems = [
      ...(st.disks || []).map((d) => ({
        value: d.id[0],
        label: `${d.label || "Dysk lokalny"} (${d.id})`,
        desc: `${nbsp(fmtBytes(d.free))} wolne z ${nbsp(fmtBytes(d.size))}`,
        icon: "hard-drive",
      })),
      ...wanted.filter((l) => !(st.disks || []).some((d) => d.id[0] === l)).map((l) => ({ value: l, label: `Dysk ${l}:`, desc: "Nie widzę go teraz, więc go pomijam", icon: "hard-drive" })),
    ];
    const diskPick = orderPicker({
      items: diskItems,
      values: wanted,
      max: 3,
      label: "Dyski w okienku",
      maxText: "Po kliknięciu kafelka mieszczą się 3 dyski",
      toastIcon: "hard-drive",
      onChange: (v) => {
        const was = tb.disks || [];
        save({ disks: v }, () => diskPick.set(was));
      },
    });
    const diskField = h(
      "div",
      { class: "field" },
      h("span", { class: "field-label", text: "Dyski w okienku (kolejność jak numery)" }),
      diskItems.length ? diskPick.el : h("p", { class: "field-hint", text: "Sprawdzam dyski…" }),
      h("p", { class: "field-hint", text: "Pierwszy jest na kafelku DYSKI, kolejne po kliknięciu, potem reszta. Bez wyboru najpierw dysk, na którym kończy się miejsce." })
    );
    diskField.hidden = tb.peek === false;
    const field = (label, ...kids) => h("div", { class: "field" }, h("span", { class: "field-label", text: label }), ...kids);
    opts.append(
      ...[
        field("Co pokazać (kolejność jak numery, najwyżej 4)", rows.el),
        !st.gpu ? h("p", { class: "field-hint", text: "Nie widzę karty NVIDIA, więc zamiast karty graficznej pasek pokaże pamięć RAM." }) : null,
        field("Wykres", chart.el),
        field("Zmiana liczb", motion.el),
        field("Kolory", colors.el),
        temp.el,
        peekRow.el,
        diskField,
        claudeRow.el,
      ].filter(Boolean)
    );
    box.replaceChildren(
      ...[
        onRow.el,
        opts,
        !st.app ? h("div", { class: "note" }, icon("info"), h("span", { text: "Parametry rysuje program Deckly z ikoną w zasobniku. Teraz Deckly działa w oknie konsoli, więc zmiany zobaczysz po uruchomieniu programu." })) : null,
      ].filter(Boolean)
    );
  }
}

const TASK_TEXT = {
  ready: "Zgoda Windows zapamiętana. Tryb administratora włącza się sam, bez okna.",
  missing: "Przy pierwszym włączeniu Windows zapyta o zgodę. To jednorazowe.",
  outdated: "Deckly ma nowszego pomocnika, więc Windows zapyta o zgodę jeszcze raz.",
  failed: "Nie udało się zapamiętać zgody. Windows zapyta przy każdym włączeniu.",
  unknown: "",
};

function adminSection(afterSettings) {
  const box = h("div", { class: "form-stack" });
  let st = null;
  let timer = 0;
  let toggle = null;
  let confirmRow = null;
  let removeBox = null;
  const status = h("span", { class: "adm-status" });
  const taskHint = h("p", { class: "field-hint" });
  const confirmHint = h("p", { class: "field-hint" });
  const errNote = h("div", { class: "note danger", hidden: true }, icon("circle-alert"), h("span"));
  const paint = () => {
    if (!st) return;
    const on = st.status === "on";
    const starting = st.status === "starting";
    toggle?.set(on || starting || st.wanted, false);
    status.dataset.state = on ? "on" : starting ? "wait" : st.wanted ? "wait" : "off";
    status.textContent = on ? "Włączony" : starting ? (st.mode === "uac" ? "Czeka na zgodę na komputerze" : "Włączam…") : st.wanted ? "Włączy się za chwilę" : "Wyłączony";
    taskHint.textContent = TASK_TEXT[st.task] || "";
    errNote.hidden = !st.error;
    if (st.error) errNote.lastChild.textContent = st.error;
    if (removeBox) removeBox.hidden = st.task !== "ready" && st.task !== "outdated";
    if (confirmRow) {
      const known = on && typeof st.confirm === "boolean";
      confirmRow.set(known && st.confirm, false);
      confirmRow.el.disabled = !known;
      confirmHint.textContent = !on
        ? "Działa przy włączonym trybie administratora."
        : st.confirm === null || st.confirm === undefined
          ? "Potrzebny nowszy pomocnik: wyłącz i włącz tryb administratora, Windows zapyta o zgodę."
          : st.confirm
            ? "Wyłączenie też trzeba potwierdzić w oknie na komputerze."
            : "";
      confirmHint.hidden = !confirmHint.textContent;
    }
  };
  const failNote = h("p", { class: "field-hint", text: "Nie udało się odczytać trybu administratora." });
  let seen = false;
  const poll = async () => {
    clearTimeout(timer);
    if (box.isConnected) seen = true;
    else if (seen) return;
    if (!document.hidden) {
      try {
        st = await api("/fans", { signal: AbortSignal.timeout(4000) });
        admCache = st;
        if (toggle) paint();
        else build();
      } catch {
        if (!toggle && failNote.parentNode !== box) box.replaceChildren(failNote);
      }
    }
    timer = setTimeout(poll, 2000);
  };
  const build = () => {
    toggle = toggleRow({
      title: "Tryb administratora",
      desc: "Zostaje włączony po restarcie Deckly i komputera, aż go wyłączysz",
      iconName: "shield-check",
      checked: st.status !== "off" || st.wanted,
      onChange: async (v) => {
        try {
          st = await api("/fans", { method: "POST", body: { op: v ? "start" : "stop" } });
          toast(v ? (st.status === "on" ? "Tryb administratora włączony" : "Potwierdź na komputerze w oknie Windows") : "Tryb administratora wyłączony", { type: "ok", icon: "shield-check" });
        } catch (err) {
          toast("Nie udało się", { type: "err", detail: err.message });
        }
        paint();
      },
    });
    const fansBtn = h("button", { class: "btn btn-soft btn-sm", type: "button", onClick: async () => {
      const { openSysMonitor } = await import("./sysmon.js");
      afterSettings(() => openSysMonitor("fans"));
    } }, icon("fan"), "Wentylatory");
    confirmRow = toggleRow({
      title: "Potwierdzaj usługi na komputerze",
      desc: "Dla najostrożniejszych. Restart Dockera, WSL i dźwięku oraz PostgreSQL czeka na kliknięcie w oknie na tym komputerze. Z telefonu te akcje nie zadziałają, jeśli nikt nie potwierdzi przy komputerze.",
      iconName: "shield-alert",
      checked: st.confirm === true,
      onChange: async (v) => {
        try {
          const r = await api("/fans", { method: "POST", body: { op: "confirm", on: v } });
          st = r;
          admCache = r;
          toast(r.asked ? "Potwierdź wyłączenie w oknie na komputerze" : v ? "Usługi czekają teraz na potwierdzenie na komputerze" : "Potwierdzanie wyłączone", { type: "ok", icon: "shield-alert" });
        } catch (err) {
          toast("Nie udało się", { type: "err", detail: err.message });
        }
        paint();
      },
    });
    const removeBtn = h("button", { class: "btn btn-ghost btn-sm danger", type: "button", onClick: async () => {
      const ok = await confirmDialog({
        title: "Usunąć tryb administratora z komputera?",
        message: "Deckly usunie zadanie z Harmonogramu Windows i pomocnika z Program Files. Wentylatory wrócą do ustawień BIOS. Żeby znów włączyć ten tryb, Windows jeszcze raz zapyta o zgodę.",
        confirmText: "Usuń",
        danger: true,
        iconName: "trash",
      });
      if (!ok) return;
      removeBtn.disabled = true;
      toast(st?.confirm ? "Potwierdź usunięcie w oknie na komputerze" : "Usuwam tryb administratora…", { icon: "shield" });
      try {
        st = await api("/fans", { method: "POST", body: { op: "remove" } });
        admCache = st;
        toast(st.removed ? "Tryb administratora usunięty z komputera" : "Tryb administratora nie był zapisany na komputerze", { type: "ok", icon: "check" });
      } catch (err) {
        toast("Nie udało się usunąć", { type: "err", detail: err.message });
      }
      removeBtn.disabled = false;
      paint();
    } }, icon("trash"), "Usuń z komputera");
    removeBox = h("div", { class: "adm-remove" }, h("p", { class: "field-hint", text: "Zgoda Windows zostaje na komputerze także po wyłączeniu. Odinstalowanie Deckly usuwa ją samo." }), removeBtn);
    const what = [
      ["fan", "Wentylatory", "profile, własna krzywa obrotów, nazwy złączy"],
      ["thermometer", "Temperatura procesora i karty", "także bez HWiNFO, bezpiecznik czyta kartę sam"],
      ["audio-lines", "Naprawa dźwięku", "ponowne uruchomienie usługi Audio systemu Windows"],
      ["terminal", "Docker i WSL", "ponowne uruchomienie ich usług jednym kafelkiem"],
    ];
    box.replaceChildren(
      toggle.el,
      h("div", { class: "adm-line" }, status, fansBtn),
      taskHint,
      errNote,
      confirmRow.el,
      confirmHint,
      h("ul", { class: "adm-list" }, what.map(([ic, t, d]) => h("li", {}, icon(ic), h("span", {}, h("b", { text: t }), ` ${d}`)))),
      h("div", { class: "note" }, icon("shield"), h("span", { text: "Uprawnienia administratora ma tylko mały pomocnik na komputerze, który wykonuje wąską listę poleceń. Panel i telefon ich nie dostają. Po wyłączeniu wentylatory wracają do ustawień BIOS." })),
      removeBox
    );
    paint();
  };
  if (admCache) {
    st = admCache;
    build();
    timer = setTimeout(poll, 0);
  } else {
    box.append(h("p", { class: "field-hint", text: "Sprawdzam…" }));
    poll();
  }
  return box;
}

export function computerTab({ section, afterSettings }) {
  return [
    h("div", { "data-sec": "taskbar" }, section("Pasek zadań", "Co i jak pokazuje Deckly obok zegara Windows.", taskbarSection())),
    h("div", { "data-sec": "admin" }, section("Tryb administratora", "Rzeczy, których Windows nie pozwala zrobić zwykłemu programowi.", adminSection(afterSettings))),
  ];
}
