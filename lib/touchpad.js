"use strict";

const clampInt = (v, min, max) => Math.min(max, Math.max(min, Math.round(Number(v) || 0)));

function createTouchpad({ mouse: device, execute }) {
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
    try {
      await device.run(ops);
    } catch {
    } finally {
      mouse.busy = false;
      if (mouse.q.length) setImmediate(flushMouse);
    }
  }

  function handleInput(ws, msg) {
    const b = [0, 1, 2].includes(msg.b) ? msg.b : 0;
    const releasing = msg.k === "up" && ws.heldButtons?.has(b);
    if (!releasing && !ws.inputLimiter.take("ws")) return;
    switch (msg.k) {
      case "warm":
        device.warm().catch(() => {});
        return;
      case "move":
        return pushMouse({ k: "move", dx: clampInt(msg.dx, -1500, 1500), dy: clampInt(msg.dy, -1500, 1500) });
      case "scroll":
        return pushMouse({ k: "wheel", dx: clampInt(msg.dx, -2400, 2400), dy: clampInt(msg.dy, -2400, 2400) });
      case "click":
        return pushMouse({ k: "click", b, n: msg.n === 2 ? 2 : 1 });
      case "down":
      case "up": {
        const down = msg.k === "down";
        ws.heldButtons ??= new Set();
        if (down) ws.heldButtons.add(b);
        else ws.heldButtons.delete(b);
        return pushMouse({ k: "btn", b, down });
      }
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
  }

  handleInput.release = (ws) => {
    for (const b of ws.heldButtons || []) pushMouse({ k: "btn", b, down: false });
    ws.heldButtons?.clear();
  };

  return handleInput;
}

module.exports = { createTouchpad };
