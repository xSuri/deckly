export const FREE_MIN_COLS = 4;
export const MAX_ROWS = 400;

const validAt = (at) => Array.isArray(at) && at.length === 2 && at.every((n) => Number.isInteger(n) && n >= 0);

export function placeItems(items, cols, { pin = null, swap = null } = {}) {
  cols = Math.max(1, Math.floor(cols) || 1);
  const grid = [];
  const free = (x, y, w, h) => {
    if (x < 0 || y < 0 || x + w > cols || y + h > MAX_ROWS) return false;
    for (let j = y; j < y + h; j++) {
      const row = grid[j];
      if (!row) continue;
      for (let i = x; i < x + w; i++) if (row[i]) return false;
    }
    return true;
  };
  const out = new Map();
  const put = (it, x, y) => {
    for (let j = y; j < y + it.h; j++) {
      const row = (grid[j] ||= new Array(cols).fill(false));
      for (let i = x; i < x + it.w; i++) row[i] = true;
    }
    out.set(it.id, { x, y, w: it.w, h: it.h });
  };
  const scan = (it, x0, y0) => {
    for (let y = Math.max(0, y0); y < MAX_ROWS; y++) {
      for (let x = y === y0 ? Math.max(0, x0) : 0; x + it.w <= cols; x++) {
        if (free(x, y, it.w, it.h)) return put(it, x, y);
      }
    }
  };

  const list = items.map((it, i) => ({
    ...it,
    i,
    w: Math.min(cols, Math.max(1, Math.floor(it.w) || 1)),
    h: Math.max(1, Math.floor(it.h) || 1),
  }));
  let pinned = null;
  if (pin) {
    pinned = list.find((it) => it.id === pin.id) || null;
    if (pinned) {
      const at = validAt(pin.at) ? pin.at : [0, 0];
      put(pinned, Math.min(at[0], cols - pinned.w), Math.min(at[1], MAX_ROWS - pinned.h));
    }
  }
  const byPlace = (a, b) => a.at[1] - b.at[1] || a.at[0] - b.at[0] || a.i - b.i;
  const rest = list.filter((it) => it !== pinned);
  const placed = rest.filter((it) => validAt(it.at)).sort(byPlace);
  const loose = rest.filter((it) => !validAt(it.at));
  const pushed = [];
  const inside = placed.filter((it) => it.at[0] + it.w <= cols);
  const outside = placed.filter((it) => it.at[0] + it.w > cols);
  for (const it of inside) {
    if (free(it.at[0], it.at[1], it.w, it.h)) put(it, it.at[0], it.at[1]);
    else pushed.push(it);
  }
  for (const it of outside) {
    const x = cols - it.w;
    if (free(x, it.at[1], it.w, it.h)) put(it, x, it.at[1]);
    else pushed.push(it);
  }

  const pinAt = pinned && out.get(pinned.id);
  const inSwap = (x, y, it) => swap && x >= swap.x && y >= swap.y && x + it.w <= swap.x + swap.w && y + it.h <= swap.y + swap.h;
  for (const it of pushed.sort(byPlace)) {
    if (swap) {
      if (pinAt) {
        const x = swap.x + (it.at[0] - pinAt.x);
        const y = swap.y + (it.at[1] - pinAt.y);
        if (inSwap(x, y, it) && free(x, y, it.w, it.h)) {
          put(it, x, y);
          continue;
        }
      }
      let done = false;
      for (let y = swap.y; !done && y + it.h <= swap.y + swap.h; y++) {
        for (let x = swap.x; x + it.w <= swap.x + swap.w; x++) {
          if (free(x, y, it.w, it.h)) {
            put(it, x, y);
            done = true;
            break;
          }
        }
      }
      if (done) continue;
    }
    scan(it, Math.min(it.at[0], cols - it.w), it.at[1]);
  }

  let cx = 0;
  let cy = 0;
  for (const p of out.values()) {
    if (p.y > cy || (p.y === cy && p.x + p.w > cx)) {
      cy = p.y;
      cx = p.x + p.w;
    }
  }
  for (const it of loose) {
    scan(it, cx, cy);
    const p = out.get(it.id);
    if (p) {
      cy = p.y;
      cx = p.x + p.w;
    }
  }
  return out;
}

export function rowsOf(layout) {
  let rows = 0;
  for (const p of layout.values()) rows = Math.max(rows, p.y + p.h);
  return rows;
}

export function readingOrder(layout) {
  return [...layout.entries()].sort(([, a], [, b]) => a.y - b.y || a.x - b.x).map(([id]) => id);
}
