"use strict";

const clean = (v) => String(v || "").replace(/[|\r\n\t]+/g, " ").trim();

function parseWmctrl(text) {
  const out = [];
  for (const line of String(text || "").split("\n")) {
    const m = /^(0x[0-9a-f]+)\s+(-?\d+)\s+(\d+)\s+(.+?)\s{2,}(\S+)\s(.*)$/i.exec(line) || /^(0x[0-9a-f]+)\s+(-?\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s(.*)$/i.exec(line);
    if (!m) continue;
    const cls = m[4].trim();
    const dot = cls.indexOf(".");
    out.push({ id: m[1], pid: Number(m[3]), names: [...new Set([dot > 0 ? cls.slice(0, dot) : cls, dot > 0 ? cls.slice(dot + 1) : ""].map((n) => n.toLowerCase()).filter((n) => n && n !== "n/a"))], title: m[6].trim() });
  }
  return out;
}

const windowId = (text) => {
  const m = /0x[0-9a-f]+/i.exec(String(text || ""));
  return m && parseInt(m[0], 16) ? parseInt(m[0], 16) : 0;
};

function x11({ wmctrl, xprop, xdotool }) {
  const list = async () => (wmctrl ? parseWmctrl(await wmctrl(["-l", "-p", "-x"])) : []);
  return {
    list,
    active: async () => {
      const id = xprop ? windowId(await xprop(["-root", "_NET_ACTIVE_WINDOW"])) : xdotool ? Number((await xdotool(["getactivewindow"])).trim()) || 0 : 0;
      return (id && (await list()).find((w) => parseInt(w.id, 16) === id)) || null;
    },
    focus: (w) => wmctrl(["-i", "-a", w.id]),
    close: (w) => wmctrl(["-i", "-c", w.id]),
  };
}

function swayWindows(tree) {
  const out = [];
  const visit = (n) => {
    if (n.pid && (n.app_id || n.window_properties)) {
      const p = n.window_properties || {};
      out.push({ id: String(n.id), pid: n.pid, names: [...new Set([n.app_id, p.instance, p.class].filter(Boolean).map((x) => String(x).toLowerCase()))], title: n.name || "", active: Boolean(n.focused) });
    }
    for (const c of [...(n.nodes || []), ...(n.floating_nodes || [])]) visit(c);
  };
  visit(tree || {});
  return out;
}

function sway({ swaymsg }) {
  const list = async () => swayWindows(JSON.parse(await swaymsg(["-r", "-t", "get_tree"])));
  return {
    list,
    active: async () => (await list()).find((w) => w.active) || null,
    focus: (w) => swaymsg([`[con_id=${Number(w.id)}]`, "focus"]),
    close: (w) => swaymsg([`[con_id=${Number(w.id)}]`, "kill"]),
  };
}

const hyprWindow = (c) => ({ id: String(c.address), pid: c.pid, names: [...new Set([c.class, c.initialClass].filter(Boolean).map((x) => String(x).toLowerCase()))], title: c.title || "" });

function hyprland({ hyprctl }) {
  return {
    list: async () => JSON.parse(await hyprctl(["-j", "clients"])).map(hyprWindow),
    active: async () => {
      const w = JSON.parse(await hyprctl(["-j", "activewindow"]));
      return w?.address ? hyprWindow(w) : null;
    },
    focus: (w) => hyprctl(["dispatch", "focuswindow", `address:${w.id}`]),
    close: (w) => hyprctl(["dispatch", "closewindow", `address:${w.id}`]),
  };
}

function chooseWm({ env = process.env, tool }) {
  if (env.SWAYSOCK && tool("swaymsg")) return { id: "sway", ...sway({ swaymsg: tool("swaymsg") }) };
  if (env.HYPRLAND_INSTANCE_SIGNATURE && tool("hyprctl")) return { id: "hyprland", ...hyprland({ hyprctl: tool("hyprctl") }) };
  if (env.DISPLAY && tool("wmctrl")) return { id: "x11", ...x11({ wmctrl: tool("wmctrl"), xprop: tool("xprop"), xdotool: tool("xdotool") }) };
  return null;
}

module.exports = { chooseWm, parseWmctrl, swayWindows, hyprWindow, windowId, clean };
