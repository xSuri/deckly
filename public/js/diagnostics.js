import { h, icon, copyText } from "./utils.js";
import { api } from "./api.js";
import { openDialog } from "./ui/dialog.js";
import { toast } from "./ui/toast.js";
import { projectLinks } from "./support.js";
import { tr } from "./i18n.js";

const openedIn = () => `Opened in: ${navigator.userAgent}, ${innerWidth}x${innerHeight}`;

export function openDiagnostics() {
  const box = h("textarea", { class: "textarea input-mono diag-text", readonly: true, rows: "14", spellcheck: "false", "aria-label": tr("Diagnostyka"), placeholder: tr("Zbieram dane…") });
  const status = h("p", { class: "field-hint", role: "status", hidden: true });
  const copy = h("button", { class: "btn btn-primary", type: "button", disabled: true, onClick: async () => {
    if (await copyText(box.value)) toast(tr("Skopiowano diagnostykę"), { type: "ok", icon: "copy" });
    else {
      box.focus();
      box.select();
      toast(tr("Nie udało się skopiować"), { type: "err", detail: tr("Tekst jest zaznaczony, skopiuj go ręcznie.") });
    }
  } }, icon("copy"), tr("Kopiuj diagnostykę"));
  const repo = projectLinks().repo;
  const reportLink = repo ? h("a", { class: "btn btn-ghost", href: `${repo}/issues/new/choose`, target: "_blank", rel: "noopener noreferrer" }, icon("external-link"), tr("Zgłoś na GitHubie")) : null;

  openDialog({
    title: tr("Diagnostyka"),
    subtitle: tr("Do wklejenia w zgłoszeniu problemu"),
    icon: "clipboard",
    size: "md",
    body: [
      h("p", { class: "field-hint", text: tr("Deckly usuwa stąd PIN, klucze, adresy sieciowe, nazwę komputera, nazwę użytkownika i ścieżki folderów. Zgłoszenia są publiczne, więc przejrzyj tekst przed wklejeniem.") }),
      box,
      status,
    ],
    footer: [reportLink, h("span", { class: "spacer" }), copy],
  });

  api("/diagnostics")
    .then(({ text }) => {
      box.value = `${text.replace("\n\n", `\n${openedIn()}\n\n`)}\n`;
      copy.disabled = false;
    })
    .catch((err) => {
      box.hidden = true;
      status.textContent = tr`Nie udało się zebrać danych. ${err.message}`;
      status.hidden = false;
    });
}
