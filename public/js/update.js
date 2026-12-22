import { h, icon, animate, EASE } from "./utils.js";
import { state, on, isGuest } from "./state.js";
import { api } from "./api.js";
import { toast } from "./ui/toast.js";
import { confirmDialog } from "./ui/dialog.js";
import { projectLinks } from "./support.js";
import { timerList } from "./timers.js";
import { tr } from "./i18n.js";

const WANTED = "deckly-updating";
let btn = null;
let label = null;

const remember = (version) => {
  try {
    if (version) sessionStorage.setItem(WANTED, version);
    else sessionStorage.removeItem(WANTED);
  } catch {
  }
};
const wanted = () => {
  try {
    return sessionStorage.getItem(WANTED) || "";
  } catch {
    return "";
  }
};

export function takeUpdated() {
  const version = wanted();
  remember("");
  return version;
}

function paint() {
  if (!btn) return;
  const item = isGuest() ? null : state.live.update;
  const busy = item?.state === "installing";
  const appears = btn.hidden && item;
  btn.hidden = !item;
  if (!item) return;
  btn.classList.toggle("is-busy", busy);
  btn.setAttribute("aria-busy", String(busy));
  const text = busy ? tr`Instaluję wersję ${item.version}` : tr`Zainstaluj wersję ${item.version}`;
  btn.setAttribute("aria-label", text);
  btn.dataset.tip = text;
  btn.firstElementChild.replaceWith(icon(busy ? "loader-circle" : "download"));
  label.textContent = busy ? tr("Instaluję…") : tr("Aktualizacja");
  if (appears) animate(btn, [{ opacity: 0, transform: "scale(0.9)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: EASE.out });
}

function whatsNew(version) {
  const { repo } = projectLinks();
  return repo ? h("a", { class: "btn btn-soft fx", href: `${repo}/releases/tag/v${encodeURIComponent(version)}`, target: "_blank", rel: "noopener noreferrer" }, icon("external-link"), tr("Co nowego")) : null;
}

export async function openUpdate() {
  const item = state.live.update;
  if (!item || item.state === "installing") return;
  const timers = timerList().length ? ` ${tr("Trwające minutniki się skasują.")}` : "";
  const failed = item.state === "failed" ? `${tr`Ostatnia próba się nie udała. ${item.error || ""}`} ` : "";
  const yes = await confirmDialog({
    title: tr`Deckly ${item.version} jest gotowy`,
    message: `${failed}${tr("Deckly zainstaluje nową wersję i uruchomi się ponownie. Panel wróci sam za chwilę. Strony i ustawienia zostają.")}${timers}`,
    confirmText: tr("Zainstaluj teraz"),
    cancelText: tr("Później"),
    iconName: "download",
    extra: whatsNew(item.version),
  });
  if (!yes) return;
  try {
    const res = await api("/app/update", { method: "POST" });
    remember(item.version);
    setUpdate(res.update);
  } catch (err) {
    toast(err.message, { type: "err" });
  }
}

export function setUpdate(item) {
  const before = state.live.update;
  state.live.update = item?.version ? item : null;
  if (item?.state === "failed" && before?.state === "installing") {
    remember("");
    toast(tr("Aktualizacja się nie udała"), { type: "err", detail: item.error || "" });
  }
  paint();
}

function onHello(msg) {
  setUpdate(msg.update);
  const version = wanted();
  if (!version || version === msg.version || msg.update?.state === "installing") return;
  remember("");
  toast(tr`Wersja ${version} nie wystartowała. Działa dalej ${msg.version}.`, { type: "err" });
}

export function updateButton() {
  label = h("span", { class: "btn-text" });
  btn = h("button", { class: "icon-btn update-btn fx", type: "button", hidden: true, onClick: openUpdate }, icon("download"), label);
  paint();
  return btn;
}

on("ws:hello", onHello);
on("ws:update", (msg) => setUpdate(msg.update));
