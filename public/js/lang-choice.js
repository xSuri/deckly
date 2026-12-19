import { state } from "./state.js";
import { api, flushPendingSave, hasPendingSave } from "./api.js";
import { createSegmented } from "./ui/controls.js";
import { toast } from "./ui/toast.js";
import { tr, lang, LANG_NAMES } from "./i18n.js";

const RELOAD_KEY = "deckly-lang-reload";
const langSetting = () => (LANG_NAMES[state.config?.settings?.lang] ? state.config.settings.lang : "auto");

async function saved() {
  flushPendingSave();
  for (let i = 0; i < 30 && hasPendingSave(); i++) await new Promise((r) => setTimeout(r, 100));
}

async function changeLang(value) {
  await saved();
  const res = await api("/lang", { method: "POST", body: { lang: value } });
  if (state.config?.settings) state.config.settings.lang = res.setting;
  if (res.lang !== lang()) location.reload();
}

export function langChoice() {
  let last = langSetting();
  const seg = createSegmented({
    full: true,
    label: tr("Język"),
    value: last,
    options: [{ value: "auto", label: tr("Auto") }, ...Object.entries(LANG_NAMES).map(([value, label]) => ({ value, label }))],
    onChange: async (v) => {
      try {
        await changeLang(v);
        last = v;
      } catch (err) {
        seg.set(last, false);
        toast(tr("Nie udało się zmienić języka"), { type: "err", detail: err.message });
      }
    },
  });
  seg.el.classList.add("lang-seg");
  return seg.el;
}

export function staleLang(next) {
  if (!LANG_NAMES[next]) return false;
  try {
    if (next === lang()) {
      sessionStorage.removeItem(RELOAD_KEY);
      return false;
    }
    const [code, at] = (sessionStorage.getItem(RELOAD_KEY) || "").split(":");
    if (code === next && Date.now() - Number(at) < 60000) return false;
    sessionStorage.setItem(RELOAD_KEY, `${next}:${Date.now()}`);
    return true;
  } catch {
    return false;
  }
}
