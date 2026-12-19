import { h, icon, haptic, animate, copyText } from "./utils.js";
import { api } from "./api.js";
import { toast } from "./ui/toast.js";
import { openDialog } from "./ui/dialog.js";
import { CLIENT_ID, DEVICE } from "./state.js";
import { tr } from "./i18n.js";

const MAX = 20000;
const isUrl = (s) => /^https?:\/\/[^\s]{3,}$/i.test(String(s || "").trim());

const runOnPc = (action, label, iconName) =>
  api("/action", { method: "POST", body: { action, label, icon: iconName, client: CLIENT_ID, device: DEVICE } });

export function openClipboard() {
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
        await api("/clipboard", { method: "POST", body: { text: ta.value } });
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
  ];
  loadPc();
  return openDialog({ title: tr("Schowek"), subtitle: tr("Tekst i linki między telefonem a komputerem"), icon: "clipboard", size: "md", body, initialFocus: matchMedia("(pointer: fine)").matches ? ta : null });
}
