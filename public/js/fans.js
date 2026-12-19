import { h, icon, setText, haptic, reduceMotion } from "./utils.js";
import { rollText } from "./ui/roll.js";
import { api } from "./api.js";
import { createSlider } from "./ui/controls.js";
import { confirmDialog } from "./ui/dialog.js";
import { toast } from "./ui/toast.js";
import { state, setPref } from "./state.js";
import { tr } from "./i18n.js";

const PROFILES = [
  { value: "auto", label: tr("Ustawienia BIOS"), desc: tr("Płyta główna sama dobiera obroty"), icon: "cpu", color: "slate" },
  { value: "quiet", label: tr("Cichy"), desc: tr("Wolno do 50°C, pełne obroty od 85°C"), icon: "leaf", color: "green" },
  { value: "balanced", label: tr("Zrównoważony"), desc: tr("Od 40%, pełne obroty od 80°C"), icon: "gauge", color: "cyan" },
  { value: "full", label: tr("Pełne obroty"), desc: tr("Wszystkie wentylatory na 100%"), icon: "zap", color: "orange" },
  { value: "custom", label: tr("Własna krzywa"), desc: tr("Twoje punkty: temperatura i obroty"), icon: "chart-line", color: "violet" },
];

const CURVE_DEFAULT = [[30, 30], [50, 40], [70, 70], [85, 100]];
const T_MIN = 20;
const T_MAX = 95;
const NS = "http://www.w3.org/2000/svg";
const svgEl = (tag, attrs = {}) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};

const boardName = (f) => {
  const m = /^Fan #(\d+)$/.exec(f.name || "");
  return m ? tr`Złącze ${m[1]}` : f.name || tr("Wentylator");
};
const fanName = (f) => f.label || boardName(f);

function curveEditor({ onSave }) {
  const narrow = matchMedia("(max-width: 640px)").matches;
  const W = narrow ? 340 : 560;
  const H = narrow ? 210 : 230;
  const P = { l: 36, r: 12, t: 12, b: 26 };
  const x = (t) => P.l + ((t - T_MIN) / (T_MAX - T_MIN)) * (W - P.l - P.r);
  const y = (p) => P.t + (1 - p / 100) * (H - P.t - P.b);
  let pts = CURVE_DEFAULT.map((p) => [...p]);
  let sel = 1;
  let dirty = false;
  let saveTimer = 0;

  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, class: "curve-svg", role: "group", "aria-label": tr("Krzywa wentylatorów") });
  const grid = svgEl("g", { class: "curve-grid" });
  for (let p = 0; p <= 100; p += 25) {
    grid.append(svgEl("line", { x1: P.l, x2: W - P.r, y1: y(p), y2: y(p) }));
    const lb = svgEl("text", { x: P.l - 6, y: y(p) + 4, "text-anchor": "end" });
    lb.textContent = `${p}%`;
    grid.append(lb);
  }
  for (let t = 30; t <= 90; t += 10) {
    grid.append(svgEl("line", { x1: x(t), x2: x(t), y1: P.t, y2: H - P.b }));
    const lb = svgEl("text", { x: x(t), y: H - 8, "text-anchor": "middle" });
    lb.textContent = `${t}°`;
    grid.append(lb);
  }
  const floor = svgEl("rect", { class: "curve-floor", x: P.l, y: y(30), width: W - P.l - P.r, height: y(0) - y(30) });
  const area = svgEl("path", { class: "curve-area" });
  const line = svgEl("path", { class: "curve-line" });
  const tail = svgEl("path", { class: "curve-tail" });
  const now = svgEl("g", { class: "curve-now", visibility: "hidden" });
  const nowLine = svgEl("line", { y1: P.t, y2: H - P.b });
  const nowText = svgEl("text", { y: P.t + 10, "text-anchor": "middle" });
  now.append(nowLine, nowText);
  const dots = svgEl("g", { class: "curve-dots" });
  svg.append(grid, floor, area, tail, line, now, dots);

  const readout = h("span", { class: "curve-readout" });
  const addBtn = h("button", { class: "btn btn-soft btn-sm", type: "button" }, icon("plus"), tr("Dodaj punkt"));
  const delBtn = h("button", { class: "btn btn-ghost btn-sm", type: "button" }, icon("minus"), tr("Usuń punkt"));
  const resetBtn = h("button", { class: "btn btn-ghost btn-sm", type: "button" }, icon("rotate-ccw"), tr("Domyślna"));
  const el = h(
    "div",
    { class: "curve-edit" },
    h("div", { class: "curve-head" }, h("b", { text: tr("Własna krzywa") }), readout),
    svg,
    h("div", { class: "curve-tools" }, addBtn, delBtn, resetBtn),
    h("p", { class: "field-hint", text: tr("Przeciągnij punkty. Krzywa liczy się z cieplejszego: procesora albo karty. Poniżej minimum wentylatora (pasek na dole) Deckly i tak nie zejdzie, a od 85°C zawsze daje pełne obroty.") })
  );

  function draw() {
    const d = pts.map((p, i) => `${i ? "L" : "M"}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join("");
    const first = pts[0];
    const last = pts[pts.length - 1];
    const lead = `M${x(T_MIN)},${y(first[1])}L${x(first[0])},${y(first[1])}`;
    line.setAttribute("d", lead + d.replace(/^M/, "L"));
    const tailD = last[0] < 85 ? `M${x(last[0])},${y(last[1])}L${x(85)},${y(100)}L${x(T_MAX)},${y(100)}` : `M${x(last[0])},${y(last[1])}L${x(T_MAX)},${y(last[1] < 100 && last[0] >= 85 ? 100 : last[1])}`;
    tail.setAttribute("d", tailD);
    area.setAttribute("d", `${lead}${d.replace(/^M/, "L")}L${x(last[0])},${y(0)}L${x(T_MIN)},${y(0)}Z`);
    while (dots.children.length > pts.length) dots.lastChild.remove();
    while (dots.children.length < pts.length) dots.append(dot(dots.children.length));
    pts.forEach((p, i) => {
      const g = dots.children[i];
      g.setAttribute("transform", `translate(${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)})`);
      g.classList.toggle("is-sel", i === sel);
      g.setAttribute("aria-label", tr`Punkt ${i + 1}: ${p[0]}°C, ${p[1]}%`);
    });
    const s = pts[sel];
    setText(readout, s ? `${s[0]}°C · ${s[1]}%` : "");
    addBtn.disabled = pts.length >= 6;
    delBtn.disabled = pts.length <= 2;
  }

  function dot(i) {
    const g = svgEl("g", { class: "curve-dot", tabindex: "0", role: "slider", "aria-valuemin": "0", "aria-valuemax": "100" });
    g.append(svgEl("circle", { class: "curve-hit", r: 18 }), svgEl("circle", { class: "curve-knob", r: 7 }));
    g.addEventListener("pointerdown", (e) => startDrag(e, [...dots.children].indexOf(g)));
    g.addEventListener("keydown", (e) => {
      const k = [...dots.children].indexOf(g);
      const step = e.shiftKey ? 5 : 1;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
      if (!d) return;
      e.preventDefault();
      sel = k;
      move(k, pts[k][0] + d[0], pts[k][1] + d[1]);
      changed();
    });
    g.addEventListener("focus", () => {
      sel = [...dots.children].indexOf(g);
      draw();
    });
    return g;
  }

  function move(i, t, p) {
    const lo = T_MIN + i;
    const hi = T_MAX - (pts.length - 1 - i);
    pts[i] = [Math.round(Math.max(lo, Math.min(hi, t))), Math.round(Math.max(0, Math.min(100, p)))];
    for (let k = i + 1; k < pts.length; k++) pts[k] = [Math.max(pts[k][0], pts[k - 1][0] + 1), Math.max(pts[k][1], pts[k - 1][1])];
    for (let k = i - 1; k >= 0; k--) pts[k] = [Math.min(pts[k][0], pts[k + 1][0] - 1), Math.min(pts[k][1], pts[k + 1][1])];
    draw();
  }

  function startDrag(e, i) {
    e.preventDefault();
    sel = i;
    dirty = true;
    clearTimeout(saveTimer);
    svg.setPointerCapture(e.pointerId);
    svg.classList.add("is-drag");
    const r = svg.getBoundingClientRect();
    const sx = W / r.width;
    const sy = H / r.height;
    const onMove = (ev) => {
      const px = (ev.clientX - r.left) * sx;
      const py = (ev.clientY - r.top) * sy;
      move(i, T_MIN + ((px - P.l) / (W - P.l - P.r)) * (T_MAX - T_MIN), (1 - (py - P.t) / (H - P.t - P.b)) * 100);
    };
    const end = () => {
      svg.removeEventListener("pointermove", onMove);
      svg.removeEventListener("pointerup", end);
      svg.removeEventListener("pointercancel", end);
      svg.classList.remove("is-drag");
      haptic(6);
      changed();
    };
    svg.addEventListener("pointermove", onMove);
    svg.addEventListener("pointerup", end);
    svg.addEventListener("pointercancel", end);
    draw();
  }

  function changed() {
    dirty = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      await onSave(pts.map((p) => [...p]));
      dirty = false;
    }, 450);
  }

  addBtn.addEventListener("click", () => {
    if (pts.length >= 6) return;
    let best = 0;
    for (let i = 1; i < pts.length; i++) if (pts[i][0] - pts[i - 1][0] > pts[best + 1][0] - pts[best][0]) best = i - 1;
    const a = pts[best];
    const b = pts[best + 1];
    if (b[0] - a[0] < 2) return toast(tr("Rozsuń punkty, żeby zrobić miejsce na nowy"), { icon: "chart-line" });
    pts.splice(best + 1, 0, [Math.round((a[0] + b[0]) / 2), Math.round((a[1] + b[1]) / 2)]);
    sel = best + 1;
    draw();
    changed();
  });
  delBtn.addEventListener("click", () => {
    if (pts.length <= 2) return;
    pts.splice(sel, 1);
    sel = Math.min(sel, pts.length - 1);
    draw();
    changed();
  });
  resetBtn.addEventListener("click", () => {
    pts = CURVE_DEFAULT.map((p) => [...p]);
    sel = 1;
    draw();
    changed();
  });

  draw();
  return {
    el,
    update(curve, temp) {
      if (!dirty && Array.isArray(curve) && curve.length >= 2) {
        const next = curve.map((p) => [Math.round(p[0]), Math.round(p[1])]);
        if (JSON.stringify(next) !== JSON.stringify(pts)) {
          pts = next;
          sel = Math.min(sel, pts.length - 1);
          draw();
        }
      }
      const ok = Number.isFinite(temp);
      now.setAttribute("visibility", ok ? "visible" : "hidden");
      if (ok) {
        const t = Math.max(T_MIN, Math.min(T_MAX, temp));
        nowLine.setAttribute("x1", x(t));
        nowLine.setAttribute("x2", x(t));
        nowText.setAttribute("x", Math.min(W - P.r - 14, Math.max(P.l + 14, x(t))));
        nowText.textContent = `${Math.round(temp)}°`;
      }
    },
    destroy: () => clearTimeout(saveTimer),
  };
}
const connected = (f) => (f.rpm ?? 0) > 0 || f.manual != null;
const tempTone = (v, warm, hot) => (v >= hot ? "is-hot" : v >= warm ? "is-warm" : "");

function head(sub) {
  const subEl = h("p", { class: "sm-sub", text: sub || "" });
  const el = h(
    "header",
    { class: "sm-card-head" },
    h("span", { class: "sm-card-icon", "aria-hidden": "true" }, icon("fan")),
    h("div", { class: "sm-card-titles" }, h("h3", { text: tr("Wentylatory") }), subEl)
  );
  return { el, subEl };
}

export function fansTab() {
  let data = null;
  let timer = 0;
  let alive = true;
  let view = "";
  let onView = null;
  const body = h("div", { class: "fan-body" });
  const el = h("div", { class: "form-stack fan-tab" }, body);

  const post = async (payload, { quiet = false } = {}) => {
    try {
      data = await api("/fans", { method: "POST", body: payload });
      paint();
      return data;
    } catch (err) {
      if (!quiet) toast(err.message || tr("Nie udało się"), { type: "err", icon: "fan" });
      return null;
    }
  };

  const load = async () => {
    clearTimeout(timer);
    if (!alive) return;
    if (!document.hidden) {
      try {
        data = await api("/fans", { signal: AbortSignal.timeout(4000) });
        if (alive) paint();
      } catch {
      }
    }
    if (alive) timer = setTimeout(load, 1000);
  };

  function buildOff() {
    const start = h("button", { class: "btn btn-primary", type: "button" }, icon("shield-check"), tr("Włącz tryb administratora"));
    start.addEventListener("click", async () => {
      start.disabled = true;
      haptic(10);
      await post({ op: "start" });
      start.disabled = false;
    });
    const missing = data && data.available === false;
    if (missing) start.disabled = true;
    return h(
      "section",
      { class: "sm-card fan-card" },
      head(tr("Sterowanie obrotami wymaga trybu administratora")).el,
      h("p", { class: "fan-lead", text: data?.task === "ready" ? tr("Zgoda Windows jest już zapamiętana, więc tryb włączy się od razu, bez pytania. Telefon i panel nie dostają przy tym żadnych uprawnień administratora, tylko wybierają obroty.") : tr("Za pierwszym razem Windows zapyta na komputerze o zgodę. Potem tryb włącza się sam, także po restarcie komputera. Telefon i panel nie dostają przy tym żadnych uprawnień administratora, tylko wybierają obroty.") }),
      h("div", { class: "note warn" }, icon("triangle-alert"), h("span", { text: tr("Zbyt wolne wentylatory mogą przegrzać komputer. Deckly nie zejdzie poniżej bezpiecznego minimum, przy 85°C procesora sam włącza pełne obroty, a po wyłączeniu trybu oddaje wentylatory ustawieniom BIOS.") })),
      data?.error ? h("div", { class: "note danger" }, icon("circle-alert"), h("span", { text: data.error })) : null,
      missing ? h("div", { class: "note danger" }, icon("circle-alert"), h("span", { text: tr("Brakuje pomocnika administratora. Zbuduj go na komputerze poleceniem npm run build:admin.") })) : null,
      h("div", { class: "fan-actions" }, start)
    );
  }

  function buildStarting() {
    const cancel = h("button", { class: "btn btn-ghost", type: "button" }, tr("Anuluj"));
    cancel.addEventListener("click", () => post({ op: "stop" }));
    const silent = data?.mode === "task";
    return h(
      "section",
      { class: "sm-card fan-card" },
      head(tr("Włączam tryb administratora")).el,
      h(
        "div",
        { class: "fan-wait", role: "status" },
        icon("loader-circle"),
        silent
          ? h("div", {}, h("b", { text: tr("Chwilę") }), h("span", { text: tr("Zgoda jest zapamiętana, tryb administratora startuje bez pytania.") }))
          : h("div", {}, h("b", { text: tr("Potwierdź na komputerze") }), h("span", { text: tr("Windows pokazuje okno „Kontrola konta użytkownika”. Kliknij w nim Tak. To jednorazowe, potem tryb włącza się sam.") }))
      ),
      h("div", { class: "fan-actions" }, cancel)
    );
  }

  function buildOn() {
    const { el: headEl, subEl } = head("");
    const cpuVal = h("b");
    const gpuVal = h("b");
    const cpuChip = h("span", { class: "fan-temp" }, tr("Procesor"), cpuVal);
    const gpuChip = h("span", { class: "fan-temp" }, tr("Karta"), gpuVal);
    const hotNote = h("div", { class: "note danger", hidden: true }, icon("flame"), h("span"));
    const infoNote = h("div", { class: "note warn", hidden: true }, icon("triangle-alert"), h("span"));
    const manualTag = h("span", { class: "tag brand", text: tr("Ręcznie"), hidden: true });

    const cards = PROFILES.map((p) => {
      const b = h(
        "button",
        { class: "tcard fan-prof", type: "button", role: "radio", "aria-checked": "false", style: { "--accent": `var(--${p.color})` } },
        h("span", { class: "tcard-icon", "aria-hidden": "true" }, icon(p.icon)),
        h("span", { class: "tcard-title", text: p.label }),
        h("span", { class: "tcard-desc", text: p.desc }),
        h("span", { class: "tcard-check", "aria-hidden": "true" }, icon("check"))
      );
      b.addEventListener("click", () => {
        if (data?.profile === p.value) return;
        haptic(8);
        cards.forEach((c, i) => c.setAttribute("aria-checked", String(PROFILES[i] === p)));
        post({ op: "profile", profile: p.value });
      });
      return b;
    });

    const curve = curveEditor({
      onSave: async (pts) => {
        const r = await post({ op: "curve", points: pts }, { quiet: true });
        if (!r) toast(tr("Nie udało się zapisać krzywej"), { type: "err", icon: "fan" });
      },
    });
    const curveWrap = h("div", { class: "fan-curve", hidden: true }, curve.el);
    const list = h("div", { class: "fan-list" });
    const empty = h("details", { class: "fan-empty", hidden: true }, h("summary"), h("div", { class: "fan-list" }));
    const rows = new Map();
    let sig = "";

    const stop = h("button", { class: "btn btn-ghost", type: "button" }, icon("power"), tr("Wyłącz tryb administratora"));
    stop.addEventListener("click", () => post({ op: "stop" }));

    const el = h(
      "section",
      { class: "sm-card fan-card" },
      headEl,
      h("div", { class: "fan-temps" }, cpuChip, gpuChip, manualTag),
      hotNote,
      infoNote,
      h("div", { class: "tcards fan-profiles", role: "radiogroup", "aria-label": tr("Profil wentylatorów") }, ...cards),
      curveWrap,
      list,
      empty,
      h("div", { class: "fan-actions" }, h("p", { class: "field-hint", text: tr("Po wyłączeniu wentylatory wracają do ustawień BIOS.") }), stop)
    );

    function nameEdit(f) {
      const label = h("b", { class: "fan-name", text: fanName(f) });
      const btn = h("button", { class: "fan-rename fx", type: "button", "aria-label": tr`Zmień nazwę: ${fanName(f)}`, "data-tip": tr("Zmień nazwę") }, label, icon("pencil"));
      let cur = f;
      btn.addEventListener("click", () => {
        const input = h("input", { class: "input fan-name-input", type: "text", maxLength: 40, value: cur.label || "", placeholder: boardName(cur), "aria-label": tr("Nazwa wentylatora") });
        let done = false;
        const finish = async (save) => {
          if (done) return;
          done = true;
          input.replaceWith(btn);
          const v = input.value.trim();
          if (!save || v === (cur.label || "")) return;
          setText(label, v || boardName(cur));
          await post({ op: "name", id: cur.id, name: v });
        };
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter") finish(true);
          if (e.key === "Escape") {
            e.stopPropagation();
            finish(false);
          }
        });
        input.addEventListener("blur", () => finish(true));
        btn.replaceWith(input);
        input.focus();
        input.select();
      });
      return {
        el: btn,
        update(f2) {
          cur = f2;
          if (btn.isConnected) setText(label, fanName(f2));
        },
      };
    }

    function row(f) {
      const name = fanName(f);
      const title = nameEdit(f);
      const rpm = h("span", { class: "fan-rpm" });
      const pct = h("span", { class: "fan-pct" });
      const ico = h("span", { class: "fan-ico", "aria-hidden": "true" }, icon("fan"));
      let last = Math.round(f.manual ?? f.pct ?? f.min);
      const slider = createSlider({
        min: f.min,
        max: 100,
        value: Math.max(f.min, last),
        label: tr`Obroty: ${name}`,
        format: (v) => `${v}%`,
        onInput: (v) => rollText(pct, `${v}%`),
        onChange: (v) => setFan(v),
      });
      async function setFan(v) {
        if (!state.prefs.fanManualOk) {
          const ok = await confirmDialog({
            title: tr("Ręczne obroty"),
            message: tr("Wentylator będzie kręcił się stale z wybraną prędkością, także pod obciążeniem. Przy 85°C procesora Deckly i tak włączy pełne obroty."),
            confirmText: tr("Ustaw obroty"),
            iconName: "fan",
          });
          if (!ok) {
            slider.set(last);
            return;
          }
          setPref("fanManualOk", true);
        }
        last = v;
        post({ op: "set", id: f.id, pct: v });
      }
      const hint = f.pump ? tr("BIOS trzyma to złącze na pełnych obrotach (zwykle pompa), więc profile go nie zmieniają. Ręcznie najmniej 60%.") : tr`Najmniej ${f.min}%`;
      const rowEl = h(
        "div",
        { class: "fan-row" },
        ico,
        h("div", { class: "fan-main" }, h("div", { class: "fan-top" }, title.el, rpm, pct), slider.el, h("small", { class: "fan-hint", text: hint }))
      );
      const spin = reduceMotion() ? null : ico.firstChild.animate([{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }], { duration: 1000, iterations: Infinity });
      spin?.pause();
      return {
        el: rowEl,
        update(f2, profile) {
          title.update(f2);
          rollText(rpm, f2.rpm != null ? tr`${Math.round(f2.rpm)} obr/min` : "");
          const v = profile === "manual" && f2.manual != null ? f2.manual : f2.pct != null ? Math.round(f2.pct) : null;
          if (v != null && !slider.dragging) {
            rollText(pct, `${v}%`);
            slider.set(Math.max(f2.min, v));
          }
          rowEl.classList.toggle("is-bios", f2.mode !== "set");
          if (spin) {
            const rate = Math.min(1.6, (f2.rpm ?? 0) / 1400);
            if (rate < 0.05) spin.pause();
            else {
              spin.updatePlaybackRate(rate);
              if (spin.playState !== "running") spin.play();
            }
          }
        },
        destroy: () => spin?.cancel(),
      };
    }

    function update(d) {
      setText(subEl, [d.board, d.chip].filter(Boolean).join(" · "));
      rollText(cpuVal, Number.isFinite(d.cpu) ? `${Math.round(d.cpu)}°C` : "");
      rollText(gpuVal, Number.isFinite(d.gpu) ? `${Math.round(d.gpu)}°C` : "");
      cpuChip.className = `fan-temp ${Number.isFinite(d.cpu) ? tempTone(d.cpu, 80, 85) : ""}`;
      gpuChip.className = `fan-temp ${Number.isFinite(d.gpu) ? tempTone(d.gpu, 75, 87) : ""}`;
      gpuChip.hidden = !Number.isFinite(d.gpu);
      manualTag.hidden = d.profile !== "manual";
      hotNote.hidden = !d.hot;
      if (d.hot) setText(hotNote.lastChild, tr("Jest za gorąco. Wentylatory pracują na pełnych obrotach, dopóki procesor nie zejdzie poniżej 75°C."));
      const info = !d.driver ? tr("Brak sterownika PawnIO. Bez niego Deckly nie widzi wentylatorów płyty. Zainstaluj go ze strony pawnio.eu.") : d.note || (!d.fans.length ? tr("Nie znaleziono wentylatorów, którymi da się sterować.") : "");
      infoNote.hidden = !info;
      if (info) setText(infoNote.lastChild, info);
      cards.forEach((c, i) => c.setAttribute("aria-checked", String(PROFILES[i].value === d.profile)));
      curveWrap.hidden = d.profile !== "custom";
      if (!curveWrap.hidden) {
        const temps = [d.cpu, d.gpu].filter(Number.isFinite);
        curve.update(d.curve, temps.length ? Math.max(...temps) : NaN);
      }

      const on = d.fans.filter(connected);
      const off = d.fans.filter((f) => !connected(f));
      const nextSig = d.fans.map((f) => `${f.id}:${connected(f)}`).join("|");
      if (nextSig !== sig) {
        sig = nextSig;
        for (const r of rows.values()) r.destroy();
        rows.clear();
        for (const f of d.fans) rows.set(f.id, row(f));
        list.replaceChildren(...on.map((f) => rows.get(f.id).el));
        empty.lastChild.replaceChildren(...off.map((f) => rows.get(f.id).el));
        setText(empty.firstChild, off.length === 1 ? tr("Puste złącze (bez odczytu obrotów)") : tr`Puste złącza bez odczytu obrotów: ${off.length}`);
        empty.hidden = !off.length;
      }
      for (const f of d.fans) rows.get(f.id)?.update(f, d.profile);
    }

    return {
      el,
      update,
      destroy: () => {
        rows.forEach((r) => r.destroy());
        curve.destroy();
      },
    };
  }

  function paint() {
    if (!alive || !data) return;
    const status = data.status || "off";
    const key = `${status}:${status === "starting" ? data.mode : ""}`;
    if (key !== view) {
      view = key;
      onView?.destroy();
      onView = status === "on" ? buildOn() : null;
      body.replaceChildren(onView ? onView.el : status === "starting" ? buildStarting() : buildOff());
    }
    onView?.update(data);
  }

  load();
  return {
    el,
    destroy() {
      alive = false;
      clearTimeout(timer);
      onView?.destroy();
    },
  };
}
