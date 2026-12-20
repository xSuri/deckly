import { h, icon, haptic, sound } from "./utils.js";
import { api } from "./api.js";
import { state, setPin } from "./state.js";
import { tr } from "./i18n.js";

let current = null;

function logo() {
  return h("div", { class: "logo", "aria-hidden": "true" }, h("i"), h("i"), h("i"), h("i"));
}

function openScreen(label, box, onKey) {
  const screen = h("dialog", { class: "pin-screen", "aria-label": label }, h("div", { class: "pin-box", tabindex: "-1", autofocus: true }, logo(), box));
  let open = true;
  const keydown = (e) => {
    if (e.key === "Escape") e.preventDefault();
    else onKey?.(e);
  };
  screen.addEventListener("cancel", (e) => e.preventDefault());
  screen.addEventListener("close", () => open && screen.isConnected && screen.showModal());
  document.body.append(screen);
  screen.showModal();
  document.documentElement.classList.add("locked");
  document.addEventListener("keydown", keydown, true);
  return () => {
    open = false;
    document.removeEventListener("keydown", keydown, true);
    document.documentElement.classList.remove("locked");
    const gone = () => {
      screen.close();
      screen.remove();
    };
    screen.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: "ease-in" }).finished.then(gone, gone);
  };
}

const CHECK_MS = 3000;

export function waitForPin() {
  if (current) return current.promise;
  const step = (name, text) => h("li", {}, h("span", { class: "cn-step-ico", "aria-hidden": "true" }, icon(name)), h("span", { text }));
  const close = openScreen(tr("Najpierw ustaw PIN na komputerze"), [
    h("h1", { text: tr("Najpierw ustaw PIN na komputerze") }),
    h("p", { text: tr("Bez PIN-u Deckly działa tylko na samym komputerze, żeby nikt inny w Twojej sieci nim nie sterował.") }),
    h("ol", { class: "cn-steps pin-steps" }, step("monitor", tr("Otwórz Deckly na komputerze")), step("shield", tr("Wejdź w Ustawienia, Bezpieczeństwo i ustaw PIN")), step("smartphone", tr("Wróć tutaj, panel sam zapyta o PIN"))),
    h("div", { class: "cn-empty", role: "status" }, h("span", { class: "cn-pulse", "aria-hidden": "true" }), h("span", { text: tr("Czekam na PIN") })),
  ]);
  const promise = new Promise((resolve) => {
    const check = async () => {
      const info = await api("/info").catch(() => null);
      if (!info || info.locked) return setTimeout(check, CHECK_MS);
      state.info = info;
      current = null;
      close();
      resolve();
    };
    setTimeout(check, CHECK_MS);
  });
  current = { promise };
  return promise;
}

export function askPin({ message = "" } = {}) {
  if (current) return current.promise;
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  let pin = "";
  let busy = false;
  let lockTimer = null;

  const dots = h("div", { class: "pin-dots", "aria-hidden": "true" });
  const msg = h("div", { class: "pin-msg", role: "alert", text: message });
  const live = h("div", { class: "sr-only", "aria-live": "polite" });
  const keys = [];

  function paintDots(err = false) {
    const n = Math.max(4, pin.length);
    dots.replaceChildren(...Array.from({ length: Math.min(12, n) }, (_, i) => h("span", { class: `pin-dot${i < pin.length ? " on" : ""}` })));
    dots.classList.toggle("err", err);
    live.textContent = tr`Wpisano ${pin.length} cyfr`;
  }

  const press = (k) => {
    if (busy) return;
    haptic(8);
    if (k === "back") pin = pin.slice(0, -1);
    else if (k === "go") return submit();
    else if (pin.length < 12) pin += k;
    msg.textContent = "";
    paintDots();
  };

  function key(label, k, cls = "", sub = "") {
    const b = h("button", { class: `key ${cls}`, type: "button", "aria-label": k === "back" ? tr("Usuń cyfrę") : k === "go" ? tr("Zatwierdź") : label, onClick: () => press(k) }, typeof label === "string" ? h("span", { text: label }) : label, sub ? h("small", { text: sub }) : null);
    keys.push(b);
    return b;
  }

  const SUB = { 2: "ABC", 3: "DEF", 4: "GHI", 5: "JKL", 6: "MNO", 7: "PQRS", 8: "TUV", 9: "WXYZ" };
  const pad = h(
    "div",
    { class: "keypad" },
    ["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => key(d, d, "", SUB[d] || "")),
    key(icon("delete"), "back", "ghost"),
    key("0", "0"),
    key(icon("arrow-right"), "go", "go")
  );

  async function submit() {
    if (pin.length < 4) {
      msg.textContent = tr("PIN ma co najmniej 4 cyfry");
      paintDots(true);
      haptic([20, 40, 20]);
      return;
    }
    busy = true;
    keys.forEach((k) => (k.disabled = true));
    try {
      await api("/auth", { method: "POST", body: { pin } });
      setPin(pin);
      sound.ok();
      haptic([10, 30, 10]);
      close();
      resolve(pin);
    } catch (err) {
      sound.err();
      haptic([30, 50, 30]);
      pin = "";
      paintDots(true);
      if (err.retryAfter) lockout(err.retryAfter, err.status === 429);
      else {
        msg.textContent = err.status === 0 ? tr("Brak połączenia z komputerem") : err.message || tr("Nieprawidłowy PIN");
        busy = false;
        keys.forEach((k) => (k.disabled = false));
      }
    }
  }

  function lockout(sec, many) {
    busy = true;
    keys.forEach((k) => (k.disabled = true));
    let left = sec;
    const tick = () => {
      msg.textContent = left > 0 ? `${many ? tr("Zbyt wiele prób.") : tr("Nieprawidłowy PIN.")} ${tr`Spróbuj za ${left} s`}` : "";
      if (left-- <= 0) {
        clearInterval(lockTimer);
        busy = false;
        keys.forEach((k) => (k.disabled = false));
      }
    };
    tick();
    lockTimer = setInterval(tick, 1000);
  }

  function onKey(e) {
    if (/^\d$/.test(e.key)) press(e.key);
    else if (e.key === "Backspace") press("back");
    else if (e.key === "Enter") press("go");
    else return;
    e.preventDefault();
    const btn = keys.find((b) => b.textContent.startsWith(e.key));
    btn?.classList.add("is-press");
    setTimeout(() => btn?.classList.remove("is-press"), 120);
  }

  paintDots();
  const closeScreen = openScreen(tr("Podaj PIN"), [h("h1", { text: tr("Podaj PIN") }), h("p", { text: tr("Panel jest zabezpieczony. PIN ustawisz lub zmienisz w ustawieniach.") }), dots, msg, pad, live], onKey);

  function close() {
    clearInterval(lockTimer);
    current = null;
    closeScreen();
  }

  current = { promise };
  return promise;
}

export const pinOpen = () => Boolean(current);
