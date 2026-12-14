const webview = globalThis.chrome?.webview;

export const inAppWindow = Boolean(webview?.postMessage);

function hex(color) {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(color || "");
  if (!m) return null;
  return `#${m.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, "0")).join("")}`;
}

let sent = "";
function sendChrome() {
  const root = document.documentElement;
  const bg = hex(getComputedStyle(root).backgroundColor) || hex(getComputedStyle(document.body).backgroundColor);
  if (!bg) return;
  const msg = { type: "chrome", bg, dark: root.dataset.theme !== "light" };
  const sig = JSON.stringify(msg);
  if (sig === sent) return;
  sent = sig;
  try {
    webview.postMessage(msg);
  } catch {
  }
}

export function initAppWindow() {
  if (!inAppWindow) return;
  document.documentElement.classList.add("in-app-window");
  sendChrome();
  new MutationObserver(() => requestAnimationFrame(sendChrome)).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-accent", "class", "style"] });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => requestAnimationFrame(sendChrome));
}
