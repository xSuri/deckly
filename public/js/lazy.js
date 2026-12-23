import { toast } from "./ui/toast.js";
import { tr } from "./i18n.js";

const LOADERS = {
  editor: () => import("./editor.js"),
  apps: () => import("./apps.js"),
  settings: () => import("./settings.js"),
  history: () => import("./history.js"),
  onboarding: () => import("./onboarding.js"),
  tour: () => import("./tour.js"),
  clipboard: () => import("./clipboard.js"),
  touchpad: () => import("./touchpad.js"),
  scenes: () => import("./scenes.js"),
  push: () => import("./push.js"),
  tasks: () => import("./task-window.js"),
  ask: () => import("./ask-values.js"),
  github: () => import("./github.js"),
  focus: () => import("./focus.js"),
  sites: () => import("./sites.js"),
  calendar: () => import("./calendar.js"),
  worktime: () => import("./worktime.js"),
};

export async function loadWindow(part, name) {
  try {
    return (await LOADERS[part]())[name];
  } catch {
    toast(tr("Nie udało się otworzyć okna"), {
      type: "err",
      detail: tr("Sprawdź połączenie z komputerem i odśwież panel."),
      action: { label: tr("Odśwież"), onClick: () => location.reload() },
    });
    return undefined;
  }
}

const call = (part, name) => async (...args) => (await loadWindow(part, name))?.(...args);

export const openButtonEditor = call("editor", "openButtonEditor");
export const openNewPageDialog = call("editor", "openNewPageDialog");
export const openPageDialog = call("editor", "openPageDialog");
export const askDeletePage = call("editor", "askDeletePage");
export const openAppPicker = call("apps", "openAppPicker");
export const openSettings = call("settings", "openSettings");
export const openHistory = call("history", "openHistory");
export const openOnboarding = call("onboarding", "openOnboarding");
export const openTour = call("tour", "openTour");
export const maybeTour = call("tour", "maybeTour");
export const openClipboard = call("clipboard", "openClipboard");
export const openTouchpad = call("touchpad", "openTouchpad");
export const openSceneDialog = call("scenes", "openSceneDialog");
export const openTaskWindow = call("tasks", "openTaskWindow");
export const askValues = call("ask", "askValues");
export const openGithub = call("github", "openGithub");
export const openSites = call("sites", "openSites");
export const openCalendar = call("calendar", "openCalendar");
export const joinMeeting = call("calendar", "joinMeeting");
export const openWorktime = call("worktime", "openWorktime");
export const openFocus = call("focus", "openFocus");
export const askEndFocus = call("focus", "askEndFocus");
export const initPushBadge = call("push", "initPushBadge");

export function warmUp(parts) {
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 200));
  const next = ([part, ...rest]) => {
    if (part) idle(() => LOADERS[part]().then(() => next(rest), () => {}));
  };
  setTimeout(() => next(parts), 1500);
}
