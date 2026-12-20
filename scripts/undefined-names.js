"use strict";

const vm = require("vm");
const acorn = require("internal/deps/acorn/acorn/dist/acorn");

const LANGUAGE = vm.runInNewContext("Object.getOwnPropertyNames(globalThis)");
const NODE = [...Object.getOwnPropertyNames(globalThis), "exports", "require", "module", "__filename", "__dirname"];
const BROWSER = `
  AbortController AbortSignal Blob CSS Element Event FileReader FormData Headers Image IntersectionObserver MutationObserver Node Notification Path2D Request
  ResizeObserver Response TextDecoder TextEncoder URL URLSearchParams WebSocket WheelEvent addEventListener atob btoa caches
  cancelAnimationFrame clearInterval clearTimeout clients console crypto devicePixelRatio document fetch getComputedStyle getSelection
  history innerHeight innerWidth localStorage location matchMedia navigator performance queueMicrotask removeEventListener
  requestAnimationFrame screen self sessionStorage setInterval setTimeout structuredClone window
`.trim().split(/\s+/);

const FUNCTIONS = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);

function children(node) {
  const list = [];
  for (const [key, value] of Object.entries(node)) {
    if (key === "type") continue;
    for (const item of Array.isArray(value) ? value : [value]) if (item && typeof item.type === "string") list.push([key, item]);
  }
  return list;
}

function patternNames(pattern, names) {
  if (!pattern) return;
  if (pattern.type === "Identifier") names.add(pattern.name);
  else if (pattern.type === "ObjectPattern") pattern.properties.forEach((p) => patternNames(p.type === "RestElement" ? p.argument : p.value, names));
  else if (pattern.type === "ArrayPattern") pattern.elements.forEach((p) => patternNames(p, names));
  else if (pattern.type === "AssignmentPattern") patternNames(pattern.left, names);
  else if (pattern.type === "RestElement") patternNames(pattern.argument, names);
}

function hoistVars(node, names) {
  if (node.type === "VariableDeclaration" && node.kind === "var") node.declarations.forEach((d) => patternNames(d.id, names));
  for (const [, child] of children(node)) if (!FUNCTIONS.has(child.type)) hoistVars(child, names);
}

function blockNames(statements, names) {
  for (const statement of statements) {
    const node = statement.type.startsWith("Export") && statement.declaration ? statement.declaration : statement;
    if (node.type === "VariableDeclaration") node.declarations.forEach((d) => patternNames(d.id, names));
    else if ((node.type === "FunctionDeclaration" || node.type === "ClassDeclaration") && node.id) names.add(node.id.name);
    else if (node.type === "ImportDeclaration") node.specifiers.forEach((s) => names.add(s.local.name));
  }
}

const plainName = (node, key) =>
  (node.type === "MemberExpression" && key === "property" && !node.computed) ||
  (["Property", "MethodDefinition", "PropertyDefinition"].includes(node.type) && key === "key" && !node.computed) ||
  (["LabeledStatement", "BreakStatement", "ContinueStatement"].includes(node.type) && key === "label") ||
  (node.type === "ExportSpecifier" && key === "exported") ||
  node.type === "MetaProperty";

function scopeFor(node) {
  const names = new Set();
  if (FUNCTIONS.has(node.type)) {
    node.params.forEach((p) => patternNames(p, names));
    if (node.type === "FunctionExpression" && node.id) names.add(node.id.name);
    if (node.type !== "ArrowFunctionExpression") names.add("arguments");
    hoistVars(node.body, names);
  } else if (node.type === "Program") {
    hoistVars(node, names);
    blockNames(node.body, names);
  } else if (node.type === "BlockStatement" || node.type === "StaticBlock") blockNames(node.body, names);
  else if (node.type === "ForStatement") blockNames([node.init].filter(Boolean), names);
  else if (node.type === "ForInStatement" || node.type === "ForOfStatement") blockNames([node.left], names);
  else if (node.type === "SwitchStatement") node.cases.forEach((c) => blockNames(c.consequent, names));
  else if (node.type === "CatchClause") patternNames(node.param, names);
  else if (node.type === "ClassExpression" && node.id) names.add(node.id.name);
  else return null;
  return names;
}

function undefinedNames(source, { panel = false, known = [] } = {}) {
  const globals = new Set([...LANGUAGE, ...(panel ? BROWSER : NODE), ...known]);
  const ast = acorn.parse(source, { ecmaVersion: "latest", sourceType: panel ? "module" : "script", locations: true, allowHashBang: true, allowReturnOutsideFunction: !panel });
  const found = new Map();
  const visit = (node, scopes) => {
    const own = scopeFor(node);
    const inside = own ? [own, ...scopes] : scopes;
    if (node.type === "Identifier") {
      if (!globals.has(node.name) && !scopes.some((names) => names.has(node.name)) && !found.has(node.name)) found.set(node.name, node.loc.start.line);
      return;
    }
    if (node.type === "ImportDeclaration" || (node.type === "ExportNamedDeclaration" && node.source) || node.type === "ExportAllDeclaration") return;
    if (node.type === "UnaryExpression" && node.operator === "typeof" && node.argument.type === "Identifier") return;
    for (const [key, child] of children(node)) if (!plainName(node, key)) visit(child, inside);
  };
  visit(ast, []);
  return [...found].map(([name, line]) => ({ name, line }));
}

module.exports = { undefinedNames };
