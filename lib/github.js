"use strict";

const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const { createFinder } = require("./platform/exec");

const TICK_MS = 5000;
const WATCH_MS = 60e3;
const RUNNING_MS = 20e3;
const QUIET_MS = 180e3;
const RETRY_MS = 300e3;
const TIMEOUT_MS = 30e3;
const MAX_FAILED = 3;

const QUERY = `query {
  viewer {
    login
    pullRequests(first: 20, states: OPEN, orderBy: { field: UPDATED_AT, direction: DESC }) { totalCount nodes { ...pr } }
    repositories(first: 6, orderBy: { field: PUSHED_AT, direction: DESC }, ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER], isArchived: false) {
      nodes { id nameWithOwner url defaultBranchRef { name target { ... on Commit { oid statusCheckRollup { ...checks } } } } }
    }
  }
  search(first: 20, type: ISSUE, query: "is:open is:pr review-requested:@me archived:false") { issueCount nodes { ...pr } }
}
fragment pr on PullRequest {
  id number title url isDraft updatedAt mergeable reviewDecision
  author { login }
  repository { nameWithOwner }
  commits(last: 1) { nodes { commit { oid statusCheckRollup { ...checks } } } }
}
fragment checks on StatusCheckRollup {
  state
  contexts(first: 50) {
    totalCount
    nodes {
      __typename
      ... on CheckRun { name status conclusion startedAt completedAt detailsUrl }
      ... on StatusContext { context state targetUrl createdAt }
    }
  }
}`;

const GOOD = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);
const WAITING = new Set(["PENDING", "EXPECTED"]);
const REVIEW = { APPROVED: "ok", CHANGES_REQUESTED: "fix" };

const text = (value, max) => String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
const webUrl = (value) => (/^https:\/\/[\w.-]+(:\d+)?(\/|$)/.test(String(value || "")) ? String(value).slice(0, 500) : "");
const time = (value) => Date.parse(value || "") || 0;

function readChecks(rollup) {
  const nodes = (rollup?.contexts?.nodes || []).filter(Boolean);
  const total = Math.max(rollup?.contexts?.totalCount || 0, nodes.length);
  if (!total) return null;
  const runs = nodes.map((n) =>
    n.__typename === "CheckRun"
      ? { name: n.name, done: n.status === "COMPLETED", good: GOOD.has(n.conclusion), url: n.detailsUrl, from: time(n.startedAt), to: time(n.completedAt), at: time(n.completedAt) }
      : { name: n.context, done: !WAITING.has(n.state), good: n.state === "SUCCESS", url: n.targetUrl, from: 0, to: 0, at: time(n.createdAt) }
  );
  const failed = runs.filter((r) => r.done && !r.good);
  const open = runs.filter((r) => !r.done).length;
  const cut = total > nodes.length && WAITING.has(rollup.state);
  const state = failed.length || rollup.state === "FAILURE" || rollup.state === "ERROR" ? "fail" : open || cut ? "run" : "ok";
  const starts = runs.map((r) => r.from).filter(Boolean);
  const ends = runs.map((r) => r.to).filter(Boolean);
  return {
    state,
    total,
    done: Math.min(total, runs.length - open),
    failed: failed.slice(0, MAX_FAILED).map((r) => text(r.name, 80)),
    ms: state !== "run" && starts.length && ends.length ? Math.max(0, Math.max(...ends) - Math.min(...starts)) : 0,
    at: Math.max(0, ...runs.map((r) => r.at)),
    url: webUrl(failed[0]?.url),
  };
}

function readPull(node) {
  if (!node?.id || !webUrl(node.url)) return null;
  const commit = node.commits?.nodes?.[0]?.commit;
  return {
    id: node.id,
    oid: commit?.oid || "",
    repo: text(node.repository?.nameWithOwner, 140),
    number: Number(node.number) || 0,
    title: text(node.title, 200),
    author: text(node.author?.login, 60),
    url: webUrl(node.url),
    draft: node.isDraft === true,
    conflict: node.mergeable === "CONFLICTING",
    review: REVIEW[node.reviewDecision] || "",
    at: time(node.updatedAt),
    checks: readChecks(commit?.statusCheckRollup),
  };
}

function readRepo(node) {
  const branch = node?.defaultBranchRef;
  if (!node?.id || !branch || !webUrl(node.url)) return null;
  return {
    id: node.id,
    oid: branch.target?.oid || "",
    repo: text(node.nameWithOwner, 140),
    branch: text(branch.name, 120),
    url: webUrl(node.url),
    checks: readChecks(branch.target?.statusCheckRollup),
  };
}

function readAnswer(data) {
  if (!data?.viewer) throw new Error("GitHub: no data");
  const mine = (data.viewer.pullRequests?.nodes || []).map(readPull).filter(Boolean);
  const own = new Set(mine.map((p) => p.id));
  return {
    login: text(data.viewer.login, 60),
    mine,
    review: (data.search?.nodes || []).map(readPull).filter((p) => p && !own.has(p.id)),
    repos: (data.viewer.repositories?.nodes || []).map(readRepo).filter(Boolean),
  };
}

function findGh({ env = process.env, platform = process.platform, has = fs.existsSync, which = null } = {}) {
  if (platform !== "win32") return (which || createFinder({ env }))("gh");
  const places = [
    ...String(env.PATH || env.Path || "").split(";").filter((dir) => path.win32.isAbsolute(dir)),
    env.ProgramFiles && path.win32.join(env.ProgramFiles, "GitHub CLI"),
    env.LOCALAPPDATA && path.win32.join(env.LOCALAPPDATA, "Microsoft", "WinGet", "Links"),
  ];
  return places.filter(Boolean).map((dir) => path.win32.join(dir, "gh.exe")).find((file) => has(file)) || "";
}

function problemOf(err, stderr = "") {
  if (err.code === "ENOENT") return "missing";
  if (err.code === 4 || /HTTP 401|Bad credentials|gh auth login/i.test(stderr)) return "login";
  if (/rate limit/i.test(stderr)) return "limit";
  return "offline";
}

function askGh(args) {
  return new Promise((resolve, reject) => {
    const file = findGh();
    if (!file) return reject(Object.assign(new Error("gh"), { problem: "missing" }));
    const env = { ...process.env, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", GH_NO_EXTENSION_UPDATE_NOTIFIER: "1", NO_COLOR: "1" };
    const child = execFile(file, args, { timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: 8 * 1024 * 1024, env }, (err, stdout, stderr) => {
      if (stdout) {
        try {
          const { data } = JSON.parse(stdout);
          if (data?.viewer) return resolve(data);
        } catch {
        }
      }
      reject(Object.assign(new Error("gh"), { problem: problemOf(err || {}, String(stderr)) }));
    });
    child.stdin?.end();
  });
}

class GitHub {
  constructor({ broadcast = () => {}, enabled = () => false, notify = () => false, wanted = () => true, onEvent = () => {}, ask = () => askGh(["api", "graphql", "-f", `query=${QUERY}`]), now = Date.now } = {}) {
    Object.assign(this, { broadcast, enabled, notify, wanted, onEvent, ask, now });
    this.timer = null;
    this.pending = null;
    this.reset();
  }

  reset() {
    this.data = null;
    this.problem = "";
    this.readAt = 0;
    this.goodAt = 0;
    this.known = null;
    this.unsure = new Map();
    this.sent = "";
  }

  get on() {
    return this.enabled() === true;
  }

  start() {
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.timer.unref?.();
    this.tick();
  }

  stop() {
    clearInterval(this.timer);
  }

  toggled() {
    this.reset();
    this.send();
    return this.on ? this.read() : Promise.resolve();
  }

  every() {
    const watched = this.wanted();
    if (!watched && !this.notify()) return Infinity;
    if (this.problem) return watched && this.problem === "offline" ? WATCH_MS : RETRY_MS;
    if (!this.data) return 0;
    const running = [...this.data.mine, ...(watched ? [...this.data.review, ...this.data.repos] : [])].some((x) => x.checks?.state === "run");
    if (running || this.unsure.size) return RUNNING_MS;
    return watched ? WATCH_MS : QUIET_MS;
  }

  tick() {
    if (!this.on || this.now() - this.readAt < this.every()) return Promise.resolve();
    return this.read();
  }

  read() {
    if (this.pending) return this.pending;
    this.readAt = this.now();
    const mark = this.unsure;
    this.pending = Promise.resolve()
      .then(() => this.ask())
      .then(
        (answer) => {
          if (!this.on || mark !== this.unsure) return;
          this.data = readAnswer(answer);
          this.problem = "";
          this.goodAt = this.now();
          this.compare();
        },
        (err) => {
          if (mark === this.unsure) this.problem = err.problem || "offline";
        }
      )
      .catch(() => (this.problem = "offline"))
      .finally(() => {
        this.pending = null;
        this.send();
      });
    return this.pending;
  }

  compare() {
    const before = this.known;
    const { mine, review } = this.data;
    this.known = { checks: new Map(mine.map((p) => [p.id, { oid: p.oid, state: p.checks?.state || "" }])), review: new Set(review.map((p) => p.id)) };
    if (!before) return;
    for (const id of [...this.unsure.keys()]) if (!this.known.checks.has(id)) this.unsure.delete(id);
    for (const p of mine) {
      const state = p.checks?.state || "";
      const was = before.checks.get(p.id);
      const sign = `${p.oid}:${state}`;
      if (state !== "ok" && state !== "fail") this.unsure.delete(p.id);
      else if (this.unsure.get(p.id) === sign) {
        this.unsure.delete(p.id);
        this.onEvent({ kind: state, pull: p });
      } else if (this.unsure.has(p.id) || (was && (was.oid !== p.oid || was.state === "run" || !was.state))) this.unsure.set(p.id, sign);
    }
    for (const p of review) if (!before.review.has(p.id)) this.onEvent({ kind: "review", pull: p });
  }

  snapshot() {
    const on = this.on;
    const bare = ({ oid, ...rest }) => rest;
    const { login = "", mine = [], review = [], repos = [] } = (on && this.data) || {};
    return { on, ready: on && Boolean(this.data), problem: on ? this.problem : "", at: on ? this.goodAt : 0, login, mine: mine.map(bare), review: review.map(bare), repos: repos.map(bare) };
  }

  send() {
    const snap = this.snapshot();
    const sign = JSON.stringify({ ...snap, at: 0 });
    if (sign === this.sent) return;
    this.sent = sign;
    this.broadcast({ type: "github", ...snap });
  }
}

module.exports = { GitHub, readAnswer, readChecks, findGh, problemOf };
