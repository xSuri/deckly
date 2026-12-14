"use strict";

const clampInt = (v, min, max) => Math.min(max, Math.max(min, Math.round(Number(v) || 0)));

function createTouchpad({ input, execute }) {
  const mouse = { q: [], busy: false };

  function pushMouse(op) {
    const last = mouse.q[mouse.q.length - 1];
    if (last && last.k === op.k && (op.k === "move" || op.k === "wheel")) {
      last.dx = clampInt(last.dx + op.dx, -4000, 4000);
      last.dy = clampInt(last.dy + op.dy, -4000, 4000);
    } else {
      mouse.q.push(op);
      if (mouse.q.length > 100) mouse.q.splice(0, mouse.q.length - 100);
    }
    flushMouse();
  }

  async function flushMouse() {
    if (mouse.busy || !mouse.q.length) return;
    mouse.busy = true;
    const ops = mouse.q.splice(0);
    const script = ops
      .map((o) => {
        if (o.k === "move") return `[Deck.Mouse]::Move(${o.dx},${o.dy})`;
        if (o.k === "wheel") return `[Deck.Mouse]::Wheel(${o.dy},${o.dx})`;
        if (o.k === "click") return `[Deck.Mouse]::Click(${o.b},${o.n})`;
        return `[Deck.Mouse]::Button(${o.b},$${o.down ? "true" : "false"})`;
      })
      .join(";");
    try {
      await input.run(script, 3000);
    } catch {
    } finally {
      mouse.busy = false;
      if (mouse.q.length) setImmediate(flushMouse);
    }
  }

  return function handleInput(ws, msg) {
    if (!ws.inputLimiter.take("ws")) return;
    const b = [0, 1, 2].includes(msg.b) ? msg.b : 0;
    switch (msg.k) {
      case "warm":
        input.run("'ok'", 20000).catch(() => {});
        return;
      case "move":
        return pushMouse({ k: "move", dx: clampInt(msg.dx, -1500, 1500), dy: clampInt(msg.dy, -1500, 1500) });
      case "scroll":
        return pushMouse({ k: "wheel", dx: clampInt(msg.dx, -2400, 2400), dy: clampInt(msg.dy, -2400, 2400) });
      case "click":
        return pushMouse({ k: "click", b, n: msg.n === 2 ? 2 : 1 });
      case "down":
      case "up":
        return pushMouse({ k: "btn", b, down: msg.k === "down" });
      case "key": {
        const combo = Array.isArray(msg.combo) ? msg.combo.slice(0, 5).map(String) : [String(msg.key || "")];
        execute({ type: "hotkey", combo }).catch(() => {});
        return;
      }
      case "text":
        if (typeof msg.text === "string" && msg.text.length > 0 && msg.text.length <= 500) execute({ type: "text", text: msg.text }).catch(() => {});
        return;
      default:
    }
  };
}

module.exports = { createTouchpad };
