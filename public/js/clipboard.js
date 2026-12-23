import { h, icon, haptic, animate, copyText, timeAgo } from "./utils.js";
import { toggleRow } from "./ui/controls.js";
import { can } from "./platform.js";
import { runButton } from "./run.js";
import { api } from "./api.js";
import { toast } from "./ui/toast.js";
import { openDialog } from "./ui/dialog.js";
import { CLIENT_ID, DEVICE, allButtons } from "./state.js";
import { tr } from "./i18n.js";

const MAX = 20000;
const isUrl = (s) => /^https?:\/\/[^\s]{3,}$/i.test(String(s || "").trim());

const runOnPc = (action, label, iconName) =>
  api("/action", { method: "POST", body: { action, label, icon: iconName, client: CLIENT_ID, device: DEVICE } });

const sendToPc = (text) => api("/clipboard", { method: "POST", body: { text } });

function itemRow({ text, note, tip, onPick, tools }) {
  return h(
    "div",
    { class: "clip-row fx-card", role: "listitem" },
    h("button", { class: "clip-main", type: "button", "data-tip": tip, onClick: onPick }, h("b", { text }), h("small", { text: note })),
    tools.map(([name, label, onClick]) => h("button", { class: "icon-btn plain", type: "button", "aria-label": `${label}: ${text.slice(0, 40)}`, "data-tip": label, onClick }, icon(name)))
  );
}

function snippets() {
  const list = allButtons().map(({ button }) => button).filter((b) => b.action?.type === "text" && b.action.text);
  const rows = list.map((b) =>
    itemRow({
      text: b.label || b.action.text.replace(/\s+/g, " ").trim(),
      note: b.label ? b.action.text.replace(/\s+/g, " ").trim().slice(0, 80) : tr("Gotowy tekst"),
      tip: tr("Wpisz na komputerze"),
      onPick: () => runButton(b, { source: "clipboard" }),
      tools: b.action.ask ? [] : [["clipboard", tr("Do schowka komputera"), () => putBack(() => sendToPc(b.action.text))]],
    })
  );
  return h(
    "div",
    { class: "field" },
    h("div", { class: "clip-head" }, h("span", { class: "section-title", text: tr("Gotowe teksty") })),
    rows.length ? h("div", { class: "clip-log", role: "list" }, rows) : h("p", { class: "field-hint", text: tr("Dodaj przycisk „Wpisz tekst”, a jego treść będzie też tutaj.") })
  );
}

async function putBack(send) {
  try {
    await send();
    haptic([8, 30, 8]);
    toast(tr("W schowku komputera"), { type: "ok", icon: "clipboard", duration: 1800 });
    return true;
  } catch (err) {
    if (!err.pin) toast(tr("Nie udało się"), { type: "err", detail: err.message });
    return false;
  }
}

function clipHistory({ onChange }) {
  if (!can("cliplog")) return { el: null, load() {} };
  const list = h("div", { class: "clip-log", role: "list" });
  const hint = h("p", { class: "field-hint" });
  const clear = h("button", { class: "btn btn-ghost btn-sm", type: "button", hidden: true }, icon("trash-2"), tr("Wyczyść"));
  const full = async (id) => (await api(`/clipboard/history/${encodeURIComponent(id)}`)).text;
  const change = async (url, method, body) => {
    try {
      paint(await api(url, { method, ...(body ? { body } : {}) }));
    } catch (err) {
      if (!err.pin) toast(tr("Nie udało się"), { type: "err", detail: err.message });
      load();
    }
  };
  const sw = toggleRow({
    title: tr("Historia schowka"),
    desc: tr("Ostatnie 25 tekstów, tylko w pamięci komputera. Znikają po wyłączeniu Deckly"),
    iconName: "history",
    checked: false,
    onChange: (v) => change("/clipboard/history", "POST", { on: v }),
  });
  clear.addEventListener("click", () => change("/clipboard/history", "DELETE"));

  function paint({ on: active, items }) {
    sw.set(active, false);
    clear.hidden = !items.length;
    hint.hidden = items.length > 0;
    hint.textContent = active
      ? tr("Skopiuj coś na komputerze, a pojawi się tutaj.")
      : tr("Hasła kopiowane z menedżera haseł pomijam. Hasło zaznaczone i skopiowane ręcznie trafi jednak na listę.");
    list.replaceChildren(
      ...items.map((it) =>
        itemRow({
          text: it.preview,
          note: `${timeAgo(it.at)} · ${it.size} ${tr("zn.")}`,
          tip: tr("Do schowka komputera"),
          onPick: async () => (await putBack(async () => sendToPc(await full(it.id)))) && onChange(),
          tools: [
            ["copy", tr("Kopiuj tutaj"), async () => {
              try {
                if (await copyText(await full(it.id))) toast(tr("Skopiowano na tym urządzeniu"), { type: "ok", icon: "copy", duration: 1800 });
                else toast(tr("Nie udało się skopiować"), { type: "err" });
              } catch (err) {
                if (!err.pin) toast(tr("Nie udało się skopiować"), { type: "err", detail: err.message });
              }
            }],
            ["x", tr("Usuń z historii"), () => change(`/clipboard/history/${encodeURIComponent(it.id)}`, "DELETE")],
          ],
        })
      )
    );
  }
  async function load() {
    try {
      paint(await api("/clipboard/history"));
    } catch (err) {
      hint.hidden = false;
      hint.textContent = err.message;
    }
  }
  return { el: h("div", { class: "field" }, sw.el, h("div", { class: "clip-head" }, hint, clear), list), load };
}

export function openClipboard({ instant = false } = {}) {
  const ta = h("textarea", { class: "textarea clip-in", rows: "4", maxlength: String(MAX), placeholder: tr("Wklej albo wpisz tekst, link, kod…"), spellcheck: "false", autocapitalize: "none" });
  const count = h("span", { class: "field-count", text: `0 / ${MAX}` });
  const linkBtn = h("button", { class: "btn btn-soft", type: "button", hidden: true }, icon("external-link"), tr("Otwórz link"));
  const typeBtn = h("button", { class: "btn btn-soft", type: "button" }, icon("keyboard"), tr("Wpisz"));
  const sendBtn = h("button", { class: "btn btn-primary", type: "button" }, icon("send"), tr("Do schowka"));
  const pasteBtn = navigator.clipboard?.readText && window.isSecureContext
    ? h("button", { class: "btn btn-ghost btn-sm", type: "button", onClick: async () => {
        try {
          ta.value = (await navigator.clipboard.readText()).slice(0, MAX);
          sync();
          ta.focus();
        } catch {
          toast(tr("Przeglądarka nie pozwoliła odczytać schowka"), { type: "err" });
        }
      } }, icon("clipboard-paste"), tr("Wklej z telefonu"))
    : null;
  const sync = () => {
    count.textContent = `${ta.value.length} / ${MAX}`;
    const empty = !ta.value.trim();
    sendBtn.disabled = typeBtn.disabled = empty;
    linkBtn.hidden = !isUrl(ta.value);
  };
  ta.addEventListener("input", sync);
  sync();

  const busy = async (btn, fn) => {
    btn.disabled = true;
    try {
      await fn();
    } finally {
      btn.disabled = false;
      sync();
    }
  };
  sendBtn.addEventListener("click", () =>
    busy(sendBtn, async () => {
      try {
        await sendToPc(ta.value);
        haptic([8, 30, 8]);
        toast(tr("W schowku komputera"), { type: "ok", icon: "clipboard", detail: tr("Wklej na komputerze przez Ctrl + V."), duration: 2400 });
      } catch (err) {
        if (!err.pin) toast(tr("Nie udało się"), { type: "err", detail: err.message });
      }
    })
  );
  typeBtn.addEventListener("click", () =>
    busy(typeBtn, async () => {
      const text = ta.value.slice(0, 4000);
      try {
        await runOnPc({ type: "text", text }, tr("Tekst z telefonu"), "keyboard");
        haptic(10);
        toast(tr("Wpisano na komputerze"), { type: "ok", icon: "keyboard", duration: 2000 });
      } catch (err) {
        if (!err.pin) toast(tr("Nie udało się wpisać"), { type: "err", detail: err.message });
      }
    })
  );
  linkBtn.addEventListener("click", () =>
    busy(linkBtn, async () => {
      try {
        await runOnPc({ type: "open", target: ta.value.trim(), focus: false }, tr("Link z telefonu"), "external-link");
        haptic(10);
        toast(tr("Otwarto na komputerze"), { type: "ok", icon: "external-link", duration: 2000 });
      } catch (err) {
        if (!err.pin) toast(tr("Nie udało się otworzyć"), { type: "err", detail: err.message });
      }
    })
  );

  const log = clipHistory({ onChange: () => loadPc() });
  const pcText = h("pre", { class: "clip-pc", tabindex: "0", hidden: true });
  const pcEmpty = h("p", { class: "field-hint", text: tr("Pobieram schowek komputera…") });
  const copyBtn = h("button", { class: "btn btn-soft clip-copy", type: "button", disabled: true }, icon("copy"), tr("Kopiuj"));
  const openBtn = h("button", { class: "btn btn-soft", type: "button", hidden: true }, icon("external-link"), tr("Otwórz tutaj"));
  const shareBtn = navigator.share ? h("button", { class: "btn btn-soft", type: "button", hidden: true }, icon("share-2"), tr("Udostępnij")) : null;
  const reloadBtn = h("button", { class: "icon-btn", type: "button", "aria-label": tr("Odśwież schowek komputera"), "data-tip": tr("Odśwież") }, icon("refresh-cw"));
  let pc = "";

  async function loadPc() {
    reloadBtn.disabled = true;
    try {
      const res = await api("/clipboard");
      pc = res.text || "";
      pcText.textContent = pc;
      pcText.hidden = !pc;
      pcEmpty.hidden = Boolean(pc);
      pcEmpty.textContent = pc ? "" : tr("Schowek komputera jest pusty (albo jest w nim obraz lub plik).");
      if (res.truncated) pcEmpty.textContent = tr("Tekst jest bardzo długi, pokazuję tylko początek.");
      if (res.truncated) pcEmpty.hidden = false;
      copyBtn.disabled = !pc;
      openBtn.hidden = !isUrl(pc);
      if (shareBtn) shareBtn.hidden = !pc;
      if (pc) animate(pcText, [{ opacity: 0.4 }, { opacity: 1 }], { duration: 220 });
      log.load();
    } catch (err) {
      pcText.hidden = true;
      pcEmpty.hidden = false;
      pcEmpty.textContent = err.message;
    } finally {
      reloadBtn.disabled = false;
    }
  }
  reloadBtn.addEventListener("click", () => {
    haptic(6);
    loadPc();
  });
  copyBtn.addEventListener("click", async () => {
    if (await copyText(pc)) {
      haptic([8, 30, 8]);
      toast(tr("Skopiowano na tym urządzeniu"), { type: "ok", icon: "copy", duration: 1800 });
    } else {
      const sel = getSelection();
      sel.removeAllRanges();
      const r = document.createRange();
      r.selectNodeContents(pcText);
      sel.addRange(r);
      toast(tr("Tekst zaznaczony. Przytrzymaj go, aby skopiować"), { type: "info", icon: "copy" });
    }
  });
  openBtn.addEventListener("click", () => window.open(pc.trim(), "_blank", "noopener"));
  shareBtn?.addEventListener("click", () => navigator.share({ text: pc }).catch(() => {}));

  const body = [
    h(
      "div",
      { class: "field" },
      h("div", { class: "clip-head" }, h("span", { class: "section-title", text: tr("Na komputer") }), pasteBtn),
      ta,
      h("div", { class: "clip-actions" }, count, h("span", { class: "spacer" }), linkBtn, typeBtn, sendBtn)
    ),
    h(
      "div",
      { class: "field" },
      h("div", { class: "clip-head" }, h("span", { class: "section-title", text: tr("Schowek komputera") }), reloadBtn),
      pcEmpty,
      pcText,
      h("div", { class: "clip-actions" }, h("span", { class: "spacer" }), shareBtn, openBtn, copyBtn)
    ),
    log.el,
    snippets(),
  ];
  loadPc();
  return openDialog({ title: tr("Schowek"), subtitle: tr("Tekst i linki między telefonem a komputerem"), icon: "clipboard", size: "md", instant, body, initialFocus: matchMedia("(pointer: fine)").matches ? ta : null });
}
