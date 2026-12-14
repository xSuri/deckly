import { reduceMotion } from "../utils.js";

const SPEED = 34;
const HOLD = 1700;
const FIRST = 500;
const FADE = 14;

export function marquee(el) {
  const a = document.createElement("span");
  a.className = "mq-a";
  a.textContent = el.textContent;
  const b = document.createElement("span");
  b.className = "mq-b";
  b.setAttribute("aria-hidden", "true");
  const track = document.createElement("span");
  track.className = "mq-track";
  track.append(a);
  const clip = document.createElement("span");
  clip.className = "mq";
  clip.append(track);
  el.replaceChildren(clip);

  let move = null;
  let fade = null;
  let dist = 0;
  let lag = 0;

  const stop = () => {
    move?.cancel();
    fade?.cancel();
    move = fade = null;
    dist = 0;
    clip.classList.remove("is-moving");
    b.remove();
  };

  const fit = (restart = false) => {
    const room = clip.clientWidth;
    const need = a.getBoundingClientRect().width;
    if (reduceMotion() || room <= 0 || need <= room + 1) return stop();
    b.textContent = a.textContent;
    if (!b.isConnected) track.append(b);
    clip.classList.add("is-moving");
    const d = Math.round(b.getBoundingClientRect().left - a.getBoundingClientRect().left);
    if (move && !restart && Math.abs(d - dist) < 2) return;
    const duration = HOLD + (d / SPEED) * 1000;
    const hold = HOLD / duration;
    const edge = Math.min(0.2, (FADE / SPEED) * 1000 / duration);
    const at = move && !restart ? Math.max(0, (Number(move.currentTime) || 0) - lag) : null;
    move?.cancel();
    fade?.cancel();
    dist = d;
    lag = at == null ? FIRST : 0;
    const timing = { duration, iterations: Infinity, easing: "linear", delay: lag };
    move = track.animate(
      [
        { transform: "translateX(0)", offset: 0 },
        { transform: "translateX(0)", offset: hold },
        { transform: `translateX(${-d}px)`, offset: 1 },
      ],
      timing
    );
    fade = clip.animate(
      [
        { "--mq-l": "0px", offset: 0 },
        { "--mq-l": "0px", offset: hold },
        { "--mq-l": `${FADE}px`, offset: hold + edge },
        { "--mq-l": `${FADE}px`, offset: 1 - edge },
        { "--mq-l": "0px", offset: 1 },
      ],
      timing
    );
    if (at != null) move.currentTime = fade.currentTime = at % duration;
  };

  const ro = new ResizeObserver(() => fit(false));
  ro.observe(clip);
  document.fonts?.ready.then(() => fit(false));

  return {
    get text() {
      return a.textContent;
    },
    set(text, { restart = true } = {}) {
      const t = String(text ?? "");
      if (t === a.textContent && !restart) return;
      a.textContent = t;
      if (restart) stop();
      fit(restart);
    },
    destroy() {
      ro.disconnect();
      stop();
    },
  };
}
