"use strict";

const { tr } = require("./i18n");

const HOLE = /(\$?)\{([\p{L}\d][\p{L}\d _-]{0,29})\}/gu;
const MAX_HOLES = 4;
const MAX_VALUE = 500;
const UNSAFE = /[\u0000-\u001f`$;|&<>"'‘’‚‛“”„(){}%^]/;
const FIELD = { ps: "command", terminal: "command", task: "command", text: "text" };

const askNames = (text) => [...new Set([...String(text || "").matchAll(HOLE)].filter((m) => !m[1]).map((m) => m[2]))].slice(0, MAX_HOLES);
const wants = (action) => Boolean(action?.ask && FIELD[action.type]);

const refuse = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};

function fillAction(action, values) {
  if (!wants(action)) return action;
  const field = FIELD[action.type];
  const names = askNames(action[field]);
  if (!names.length) return action;
  if (!values || typeof values !== "object") refuse(tr("Ten przycisk pyta o wartość, więc uruchomisz go tylko w panelu"), 409);
  const given = new Map();
  for (const name of names) {
    const value = Object.hasOwn(values, name) ? String(values[name] ?? "").trim() : "";
    if (!value) refuse(tr`Wpisz wartość: ${name}`);
    if (value.length > MAX_VALUE) refuse(tr`Wartość „${name}” jest za długa (maks. ${MAX_VALUE} znaków)`);
    if (action.type !== "text" && UNSAFE.test(value)) refuse(tr`Wartość „${name}” ma znaki, które zmieniłyby polecenie. Pomiń cudzysłowy, nawiasy i znaki ; & $ %`);
    given.set(name, value);
  }
  return { ...action, [field]: action[field].replace(HOLE, (all, code, name) => (code ? all : given.get(name) ?? all)) };
}

module.exports = { askNames, fillAction, wants };
