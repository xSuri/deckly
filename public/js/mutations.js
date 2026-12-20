import { state, emit, pages, viewPages, currentPage, findButton } from "./state.js";
import { saveConfig } from "./api.js";
import { uid } from "./utils.js";
import { tr } from "./i18n.js";

function commit(detail = {}) {
  saveConfig();
  emit("config", { source: "local", ...detail });
}

const stillUseful = (schedule) => schedule.buttons.length > 0 || Boolean(schedule.notify);

const insertAt = (list, index, item) => list.splice(Math.min(index, list.length), 0, item);

function forgetButtons(ids) {
  const all = state.config.schedules || [];
  const before = all.flatMap((s, index) => (s.buttons.some((id) => ids.has(id)) ? [{ index, schedule: structuredClone(s) }] : []));
  state.config.schedules = all.map((s) => ({ ...s, buttons: s.buttons.filter((id) => !ids.has(id)) })).filter(stillUseful);
  return () => {
    const now = (state.config.schedules ||= []);
    for (const { index, schedule } of before) {
      const left = now.find((x) => x.id === schedule.id);
      if (left) left.buttons = schedule.buttons;
      else insertAt(now, index, schedule);
    }
  };
}

const pageById = (id) => pages().find((p) => p.id === id);

export function addButton(pageId, button, index) {
  const page = pageById(pageId);
  if (!page) return null;
  const b = { ...structuredClone(button), id: uid("b") };
  if (index === undefined || index < 0 || index > page.buttons.length) page.buttons.push(b);
  else page.buttons.splice(index, 0, b);
  commit({ added: b.id });
  return b;
}

export function addButtons(pageId, buttons) {
  const page = pageById(pageId);
  if (!page || !buttons.length) return 0;
  for (const b of buttons) page.buttons.push({ ...structuredClone(b), id: uid("b") });
  commit({ added: page.buttons[page.buttons.length - 1].id });
  return buttons.length;
}

export function resizeButton(id, size, { skipRender = true } = {}) {
  const hit = findButton(id);
  if (!hit || hit.button.size === size) return null;
  const before = hit.button.size || "1x1";
  hit.button.size = size;
  commit({ resized: id, skipRender });
  return () => {
    const again = findButton(id);
    if (!again) return;
    again.button.size = before;
    commit({ resized: id });
  };
}

export function setAppIcons(list) {
  const before = [];
  for (const { id, appIcon } of list) {
    const hit = findButton(id);
    if (!hit) continue;
    before.push({ id, appIcon: hit.button.appIcon });
    hit.button.appIcon = appIcon;
  }
  commit({ appIcons: true });
  return () => {
    for (const { id, appIcon } of before) {
      const hit = findButton(id);
      if (!hit) continue;
      if (appIcon) hit.button.appIcon = appIcon;
      else delete hit.button.appIcon;
    }
    commit({ appIcons: true });
  };
}

export function updateButton(id, next) {
  const hit = findButton(id);
  if (!hit) return null;
  const out = { ...structuredClone(next), id };
  if (!out.at && hit.button.at) out.at = [...hit.button.at];
  hit.page.buttons[hit.index] = out;
  commit({ updated: id });
  return hit.page.buttons[hit.index];
}

export function deleteButton(id) {
  const hit = findButton(id);
  if (!hit) return () => {};
  const [removed] = hit.page.buttons.splice(hit.index, 1);
  const remember = forgetButtons(new Set([id]));
  commit({ deleted: id });
  return () => {
    const page = pageById(hit.page.id);
    if (!page || findButton(id)) return;
    insertAt(page.buttons, hit.index, removed);
    remember();
    commit({ restored: id });
  };
}

export function duplicateButton(id) {
  const hit = findButton(id);
  if (!hit) return null;
  const copy = structuredClone(hit.button);
  copy.label = copy.label ? tr`${copy.label} (kopia)`.slice(0, 40) : "";
  return addButton(hit.page.id, copy, hit.index + 1);
}

export function moveButtonToPage(id, toPageId) {
  const hit = findButton(id);
  const to = pageById(toPageId);
  if (!hit || !to || hit.page.id === toPageId) return () => {};
  const [b] = hit.page.buttons.splice(hit.index, 1);
  const at = b.at;
  delete b.at;
  to.buttons.push(b);
  commit({ moved: id });
  return () => {
    const now = findButton(id);
    const from = pageById(hit.page.id);
    if (!now || !from) return;
    now.page.buttons.splice(now.index, 1);
    if (at) now.button.at = at;
    insertAt(from.buttons, hit.index, now.button);
    commit({ moved: id });
  };
}

export function reorderButtons(pageId, ids, { skipRender = true } = {}) {
  const page = pageById(pageId);
  if (!page) return;
  const map = new Map(page.buttons.map((b) => [b.id, b]));
  const next = ids.map((i) => map.get(i)).filter(Boolean);
  for (const b of page.buttons) if (!next.includes(b)) next.push(b);
  page.buttons = next;
  commit({ reordered: pageId, skipRender });
}

export function placeButtons(pageId, positions, { resize = null, skipRender = true } = {}) {
  const page = pageById(pageId);
  if (!page) return null;
  const before = page.buttons.map((b) => ({ id: b.id, at: b.at ? [...b.at] : null, size: b.size }));
  let changed = false;
  for (const b of page.buttons) {
    const p = positions.get(b.id);
    if (!p) continue;
    if (!b.at || b.at[0] !== p[0] || b.at[1] !== p[1]) {
      b.at = [p[0], p[1]];
      changed = true;
    }
  }
  const sized = resize && page.buttons.find((b) => b.id === resize.id);
  if (sized && sized.size !== resize.size) {
    sized.size = resize.size;
    changed = true;
  }
  const key = (b) => (b.at ? b.at[1] * 100 + b.at[0] : Infinity);
  const sorted = page.buttons.map((b, i) => [b, i]).sort(([a, i], [b, j]) => key(a) - key(b) || i - j).map(([b]) => b);
  if (sorted.some((b, i) => b !== page.buttons[i])) changed = true;
  if (!changed) return null;
  page.buttons = sorted;
  commit({ placed: pageId, skipRender });
  return () => {
    const now = pageById(pageId);
    if (!now) return;
    const back = [];
    for (const { id, at, size } of before) {
      const b = now.buttons.find((x) => x.id === id);
      if (!b) continue;
      if (at) b.at = at;
      else delete b.at;
      b.size = size;
      back.push(b);
    }
    now.buttons = [...back, ...now.buttons.filter((b) => !back.includes(b))];
    commit({ placed: pageId });
  };
}

export function addPage({ name, icon = "", color = "", buttons = [] }) {
  const page = { id: uid("p"), name: name.slice(0, 24), buttons: buttons.map((b) => ({ ...structuredClone(b), id: uid("b") })) };
  if (icon) page.icon = icon;
  if (color) page.color = color;
  state.config.pages.push(page);
  commit({ pageAdded: page.id });
  return page;
}

export function updatePage(id, patch) {
  const page = pageById(id);
  if (!page) return;
  Object.assign(page, patch);
  if (patch.icon) delete page.emoji;
  if (!page.icon) delete page.icon;
  if (!page.emoji) delete page.emoji;
  if (!page.color) delete page.color;
  if (!page.apps?.length) delete page.apps;
  commit({ pageUpdated: id });
}

export function deletePage(id) {
  const list = state.config.pages;
  const index = list.findIndex((p) => p.id === id);
  if (index < 0 || list.length <= 1) return null;
  const [removed] = list.splice(index, 1);
  const remember = forgetButtons(new Set(removed.buttons.map((b) => b.id)));
  const shown = viewPages().length;
  if (state.pageIndex >= shown) state.pageIndex = Math.max(0, shown - 1);
  commit({ pageDeleted: id });
  return () => {
    if (pageById(id)) return;
    insertAt(state.config.pages, index, removed);
    remember();
    commit({ pageRestored: id });
  };
}

export function movePage(from, to) {
  const list = state.config.pages;
  if (to < 0 || to >= list.length || from === to) return;
  const current = currentPage()?.id;
  const [p] = list.splice(from, 1);
  list.splice(to, 0, p);
  state.pageIndex = Math.max(0, viewPages().findIndex((x) => x.id === current));
  commit({ pagesMoved: true });
}

export function upsertSchedule(s) {
  const list = (state.config.schedules ||= []);
  const i = list.findIndex((x) => x.id === s.id);
  if (i > -1) list[i] = { ...list[i], ...s };
  else list.push({ ...s, id: s.id || uid("s") });
  commit({ schedules: true });
}

export function deleteSchedule(id) {
  const list = state.config.schedules || [];
  const i = list.findIndex((x) => x.id === id);
  if (i < 0) return () => {};
  const [removed] = list.splice(i, 1);
  commit({ schedules: true });
  return () => {
    const now = (state.config.schedules ||= []);
    if (now.some((x) => x.id === id)) return;
    insertAt(now, i, removed);
    commit({ schedules: true });
  };
}

export function setScheduleEnabled(id, enabled) {
  const s = (state.config.schedules || []).find((x) => x.id === id);
  if (!s) return;
  s.enabled = enabled;
  commit({ schedules: true, skipRender: true });
}

export function setSetting(key, value) {
  state.config.settings[key] = value;
  commit({ settings: key, skipRender: true });
}
