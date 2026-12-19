import { h, icon, haptic } from "./utils.js";
import { state, on, isGuest } from "./state.js";
import { api } from "./api.js";
import { toast } from "./ui/toast.js";
import { confirmDialog } from "./ui/dialog.js";
import { createSegmented, createSwatches, toggleRow } from "./ui/controls.js";
import { fmtBytes } from "./charts.js";
import { onWindows } from "./platform.js";
import { systemSection } from "./settings-system.js";
import { tr } from "./i18n.js";

const TB_ROWS = [
  { value: "cpu", label: tr("Procesor"), desc: tr("obciążenie i temperatura"), icon: "cpu" },
  { value: "gpu", label: tr("Karta graficzna"), desc: tr("obciążenie i temperatura"), icon: "gpu" },
  { value: "ram", label: tr("Pamięć RAM"), desc: tr("procent i zajęte GB"), icon: "memory-stick" },
  { value: "vram", label: tr("Pamięć karty"), desc: tr("zajęte GB grafiki"), icon: "layers" },
  { value: "net", label: tr("Sieć"), desc: tr("pobieranie i wysyłanie"), icon: "arrow-down-up" },
];
const TB_COLORS = [
  { value: "multi", label: tr("Każdy inny"), c1: "var(--cyan)", c2: "var(--violet)" },
  { value: "cyan", label: tr("Turkus"), c1: "var(--cyan)", c2: "var(--cyan)" },
  { value: "violet", label: tr("Fiolet"), c1: "var(--violet)", c2: "var(--violet)" },
  { value: "green", label: tr("Zieleń"), c1: "var(--green)", c2: "var(--green)" },
  { value: "amber", label: tr("Bursztyn"), c1: "var(--gold)", c2: "var(--gold)" },
  { value: "rose", label: tr("Róż"), c1: "var(--pink)", c2: "var(--pink)" },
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
    label: tr("Parametry na pasku zadań"),
    minText: tr("Zostaw co najmniej jeden parametr"),
    maxText: tr("Na pasku zmieszczą się najwyżej 4 parametry"),
    toastIcon: "chart-line",
  });

let tbCache = null;
let admCache = null;
const tbSig = (st) => JSON.stringify([st.taskbar, Boolean(st.gpu), Boolean(st.app), (st.disks || []).map((d) => d.id), Boolean(state.live.codex?.installed), Boolean(state.live.codex?.on)]);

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
  else box.append(h("p", { class: "field-hint", text: tr("Sprawdzam…") }));
  fresh.then(
    (st) => !touched && tbSig(st) !== shown && draw(st),
    () => !shown && box.replaceChildren(h("p", { class: "field-hint", text: tr("Nie udało się odczytać ustawień paska zadań.") }))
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
        toast(tr("Nie udało się zapisać"), { type: "err", detail: err.message });
        undo?.();
      }
    };
    const opts = h("div", { class: "form-stack tb-opts" });
    const onRow = toggleRow({
      title: tr("Parametry na pasku zadań"),
      desc: tr("Wykresy obok zegara Windows. Kliknięcie otwiera monitor komputera."),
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
      label: tr("Wykres"),
      value: tb.chart,
      options: [
        { value: "area", label: tr("Wypełniony"), icon: "chart-area" },
        { value: "line", label: tr("Linia"), icon: "chart-line" },
        { value: "bars", label: tr("Słupki"), icon: "audio-lines" },
        { value: "bar", label: tr("Pasek"), icon: "minus" },
      ],
      onChange: (v) => save({ chart: v }),
    });
    const motion = createSegmented({
      full: true,
      label: tr("Zmiana liczb"),
      value: tb.motion,
      options: [
        { value: "roll", label: tr("Przewijane cyfry") },
        { value: "fade", label: tr("Przenikanie") },
        { value: "off", label: tr("Bez animacji") },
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
      label: tr("Kolory wykresów"),
      custom: { label: tr("Własny kolor"), title: tr("Własny kolor wykresów"), previewEl: prev.el, preview: prev.set },
      onChange: saveColor,
    });
    const temp = toggleRow({ title: tr("Temperatura obok obciążenia"), desc: tr("Procesor z HWiNFO albo trybu administratora, karta graficzna z NVIDIA"), iconName: "thermometer", checked: tb.temp, onChange: (v) => save({ temp: v }, () => temp.set(!v, false)) });
    const claudeRow = toggleRow({ title: tr("Claude po lewej"), desc: tr("Limit Claude w procentach i sesje: czeka na Ciebie, w toku, gotowe. Kliknięcie otwiera okno Claude."), iconName: "bot", checked: Boolean(tb.claude), onChange: (v) => saveAgents({ claude: v }, () => claudeRow.set(!v, false)) });
    const codexRow = toggleRow({ title: tr("Codex po lewej"), desc: tr("Limit ChatGPT w procentach i sesje Codexa. Deckly czyta je z plików Codexa na tym komputerze, bez logowania."), iconName: "bot", checked: Boolean(tb.codex && state.live.codex?.on), onChange: (v) => saveAgents({ codex: v }, () => codexRow.set(!v, false)) });
    const agentSeg = createSegmented({
      full: true,
      label: tr("Teraz na pasku"),
      value: tb.agent || "claude",
      options: [
        { value: "claude", label: "Claude" },
        { value: "codex", label: "Codex" },
      ],
      onChange: (v) => save({ agent: v }),
    });
    const agentField = h("div", { class: "field" }, h("span", { class: "field-label", text: tr("Teraz na pasku") }), agentSeg.el, h("p", { class: "field-hint", text: tr("Na samym pasku przełącza dwuklik albo 5 sekund z myszą na wskaźniku. Okienko pokazuje to, co widać na pasku.") }));
    const offAgent = on("ws:bar-agent", ({ id }) => {
      if (!agentField.isConnected) return offAgent();
      agentSeg.set(id, false);
      tb = { ...tb, agent: id };
      tbCache = { ...tbCache, taskbar: { ...tbCache.taskbar, agent: id } };
      shown = tbSig(tbCache);
    });
    const paintAgents = () => (agentField.hidden = !(claudeRow.checked && codexRow.checked && state.live.claude?.installed));
    const saveAgents = (patch, undo) => {
      paintAgents();
      return save(patch, () => {
        undo();
        paintAgents();
      });
    };
    codexRow.el.hidden = !state.live.codex?.installed;
    paintAgents();
    const peekRow = toggleRow({
      title: tr("Szczegóły po najechaniu"),
      desc: tr("Okienko nad paskiem ze wszystkimi odczytami, a nad Claude limity, tokeny i model"),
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
        label: `${d.label || tr("Dysk lokalny")} (${d.id})`,
        desc: tr`${nbsp(fmtBytes(d.free))} wolne z ${nbsp(fmtBytes(d.size))}`,
        icon: "hard-drive",
      })),
      ...wanted.filter((l) => !(st.disks || []).some((d) => d.id[0] === l)).map((l) => ({ value: l, label: tr`Dysk ${l}:`, desc: tr("Nie widzę go teraz, więc go pomijam"), icon: "hard-drive" })),
    ];
    const diskPick = orderPicker({
      items: diskItems,
      values: wanted,
      max: 3,
      label: tr("Dyski w okienku"),
      maxText: tr("Po kliknięciu kafelka mieszczą się 3 dyski"),
      toastIcon: "hard-drive",
      onChange: (v) => {
        const was = tb.disks || [];
        save({ disks: v }, () => diskPick.set(was));
      },
    });
    const diskField = h(
      "div",
      { class: "field" },
      h("span", { class: "field-label", text: tr("Dyski w okienku (kolejność jak numery)") }),
      diskItems.length ? diskPick.el : h("p", { class: "field-hint", text: tr("Sprawdzam dyski…") }),
      h("p", { class: "field-hint", text: tr("Pierwszy jest na kafelku DYSKI, kolejne po kliknięciu, potem reszta. Bez wyboru najpierw dysk, na którym kończy się miejsce.") })
    );
    diskField.hidden = tb.peek === false;
    const field = (label, ...kids) => h("div", { class: "field" }, h("span", { class: "field-label", text: label }), ...kids);
    opts.append(
      ...[
        field(tr("Co pokazać (kolejność jak numery, najwyżej 4)"), rows.el),
        !st.gpu ? h("p", { class: "field-hint", text: tr("Nie widzę karty NVIDIA, więc zamiast karty graficznej pasek pokaże pamięć RAM.") }) : null,
        field(tr("Wykres"), chart.el),
        field(tr("Zmiana liczb"), motion.el),
        field(tr("Kolory"), colors.el),
        temp.el,
        peekRow.el,
        diskField,
        claudeRow.el,
        codexRow.el,
        agentField,
      ].filter(Boolean)
    );
    box.replaceChildren(
      ...[
        onRow.el,
        opts,
        !st.app ? h("div", { class: "note" }, icon("info"), h("span", { text: tr("Parametry rysuje program Deckly z ikoną w zasobniku. Teraz Deckly działa w oknie konsoli, więc zmiany zobaczysz po uruchomieniu programu.") })) : null,
      ].filter(Boolean)
    );
  }
}

const TASK_TEXT = {
  ready: tr("Zgoda Windows zapamiętana. Tryb administratora włącza się sam, bez okna."),
  missing: tr("Przy pierwszym włączeniu Windows zapyta o zgodę. To jednorazowe."),
  outdated: tr("Deckly ma nowszego pomocnika, więc Windows zapyta o zgodę jeszcze raz."),
  failed: tr("Nie udało się zapamiętać zgody. Windows zapyta przy każdym włączeniu."),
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
    status.textContent = on ? tr("Włączony") : starting ? (st.mode === "uac" ? tr("Czeka na zgodę na komputerze") : tr("Włączam…")) : st.wanted ? tr("Włączy się za chwilę") : tr("Wyłączony");
    taskHint.textContent = TASK_TEXT[st.task] || "";
    errNote.hidden = !st.error;
    if (st.error) errNote.lastChild.textContent = st.error;
    if (removeBox) removeBox.hidden = st.task !== "ready" && st.task !== "outdated";
    if (confirmRow) {
      const known = on && typeof st.confirm === "boolean";
      confirmRow.set(known && st.confirm, false);
      confirmRow.el.disabled = !known;
      confirmHint.textContent = !on
        ? tr("Działa przy włączonym trybie administratora.")
        : st.confirm === null || st.confirm === undefined
          ? tr("Potrzebny nowszy pomocnik: wyłącz i włącz tryb administratora, Windows zapyta o zgodę.")
          : st.confirm
            ? tr("Wyłączenie też trzeba potwierdzić w oknie na komputerze.")
            : "";
      confirmHint.hidden = !confirmHint.textContent;
    }
  };
  const failNote = h("p", { class: "field-hint", text: tr("Nie udało się odczytać trybu administratora.") });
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
      title: tr("Tryb administratora"),
      desc: tr("Zostaje włączony po restarcie Deckly i komputera, aż go wyłączysz"),
      iconName: "shield-check",
      checked: st.status !== "off" || st.wanted,
      onChange: async (v) => {
        try {
          st = await api("/fans", { method: "POST", body: { op: v ? "start" : "stop" } });
          toast(v ? (st.status === "on" ? tr("Tryb administratora włączony") : tr("Potwierdź na komputerze w oknie Windows")) : tr("Tryb administratora wyłączony"), { type: "ok", icon: "shield-check" });
        } catch (err) {
          toast(tr("Nie udało się"), { type: "err", detail: err.message });
        }
        paint();
      },
    });
    const fansBtn = h("button", { class: "btn btn-soft btn-sm", type: "button", onClick: async () => {
      const { openSysMonitor } = await import("./sysmon.js");
      afterSettings(() => openSysMonitor("fans"));
    } }, icon("fan"), tr("Wentylatory"));
    confirmRow = toggleRow({
      title: tr("Potwierdzaj usługi na komputerze"),
      desc: tr("Dla najostrożniejszych. Restart Dockera, WSL i dźwięku oraz PostgreSQL czeka na kliknięcie w oknie na tym komputerze. Z telefonu te akcje nie zadziałają, jeśli nikt nie potwierdzi przy komputerze."),
      iconName: "shield-alert",
      checked: st.confirm === true,
      onChange: async (v) => {
        try {
          const r = await api("/fans", { method: "POST", body: { op: "confirm", on: v } });
          st = r;
          admCache = r;
          toast(r.asked ? tr("Potwierdź wyłączenie w oknie na komputerze") : v ? tr("Usługi czekają teraz na potwierdzenie na komputerze") : tr("Potwierdzanie wyłączone"), { type: "ok", icon: "shield-alert" });
        } catch (err) {
          toast(tr("Nie udało się"), { type: "err", detail: err.message });
        }
        paint();
      },
    });
    const removeBtn = h("button", { class: "btn btn-ghost btn-sm danger", type: "button", onClick: async () => {
      const ok = await confirmDialog({
        title: tr("Usunąć tryb administratora z komputera?"),
        message: tr("Deckly usunie zadanie z Harmonogramu Windows i pomocnika z Program Files. Wentylatory wrócą do ustawień BIOS. Żeby znów włączyć ten tryb, Windows jeszcze raz zapyta o zgodę."),
        confirmText: tr("Usuń"),
        danger: true,
        iconName: "trash",
      });
      if (!ok) return;
      removeBtn.disabled = true;
      toast(st?.confirm ? tr("Potwierdź usunięcie w oknie na komputerze") : tr("Usuwam tryb administratora…"), { icon: "shield" });
      try {
        st = await api("/fans", { method: "POST", body: { op: "remove" } });
        admCache = st;
        toast(st.removed ? tr("Tryb administratora usunięty z komputera") : tr("Tryb administratora nie był zapisany na komputerze"), { type: "ok", icon: "check" });
      } catch (err) {
        toast(tr("Nie udało się usunąć"), { type: "err", detail: err.message });
      }
      removeBtn.disabled = false;
      paint();
    } }, icon("trash"), tr("Usuń z komputera"));
    removeBox = h("div", { class: "adm-remove" }, h("p", { class: "field-hint", text: tr("Zgoda Windows zostaje na komputerze także po wyłączeniu. Odinstalowanie Deckly usuwa ją samo.") }), removeBtn);
    const what = [
      ["fan", tr("Wentylatory"), tr("profile, własna krzywa obrotów, nazwy złączy")],
      ["thermometer", tr("Temperatura procesora i karty"), tr("także bez HWiNFO, bezpiecznik czyta kartę sam")],
      ["audio-lines", tr("Naprawa dźwięku"), tr("ponowne uruchomienie usługi Audio systemu Windows")],
      ["terminal", tr("Docker i WSL"), tr("ponowne uruchomienie ich usług jednym kafelkiem")],
    ];
    box.replaceChildren(
      toggle.el,
      h("div", { class: "adm-line" }, status, fansBtn),
      taskHint,
      errNote,
      confirmRow.el,
      confirmHint,
      h("ul", { class: "adm-list" }, what.map(([ic, t, d]) => h("li", {}, icon(ic), h("span", {}, h("b", { text: t }), ` ${d}`)))),
      h("div", { class: "note" }, icon("shield"), h("span", { text: tr("Uprawnienia administratora ma tylko mały pomocnik na komputerze, który wykonuje wąską listę poleceń. Panel i telefon ich nie dostają. Po wyłączeniu wentylatory wracają do ustawień BIOS.") })),
      removeBox
    );
    paint();
  };
  if (admCache) {
    st = admCache;
    build();
    timer = setTimeout(poll, 0);
  } else {
    box.append(h("p", { class: "field-hint", text: tr("Sprawdzam…") }));
    poll();
  }
  return box;
}

export function computerTab({ section, afterSettings }) {
  if (!onWindows) return [section(tr("Co działa na tym komputerze"), tr("Deckly używa programów z Twojego systemu. Tu zobaczysz, czego brakuje."), systemSection())];
  return [
    h("div", { "data-sec": "taskbar" }, section(tr("Pasek zadań"), tr("Co i jak pokazuje Deckly obok zegara Windows."), taskbarSection())),
    h("div", { "data-sec": "admin" }, section(tr("Tryb administratora"), tr("Rzeczy, których Windows nie pozwala zrobić zwykłemu programowi."), adminSection(afterSettings))),
  ];
}
