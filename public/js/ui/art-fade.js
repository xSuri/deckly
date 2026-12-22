import { h, animate, icon, reduceMotion } from "../utils.js";

const turns = new WeakMap();

export function swapArt(host, art) {
  const turn = (turns.get(host) || 0) + 1;
  turns.set(host, turn);
  const old = host.querySelector("img");
  const show = (node) => {
    host.classList.toggle("is-logo", Boolean(art?.logo));
    host.replaceChildren(node);
  };
  if (!art) return show(icon("music"));
  const img = h("img", { alt: "", src: art.data, decoding: "async" });
  if (!old || art.logo || host.classList.contains("is-logo") || reduceMotion()) return show(img);
  img.classList.add("is-swap");
  img
    .decode()
    .catch(() => {})
    .then(() => {
      if (turns.get(host) !== turn) return;
      host.append(img);
      const fade = animate(img, [{ opacity: 0 }, { opacity: 1 }], { duration: 240 });
      Promise.resolve(fade.finished)
        .catch(() => {})
        .then(() => turns.get(host) === turn && host.replaceChildren(img));
    });
}
