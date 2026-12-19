const fs = require("fs");
const os = require("os");
const path = require("path");
const { N } = require("./i18n");

const USAGE_URL = "https://api.anthropic.com/api/oauth/usage";
const EVERY_MS = 5 * 60_000;
const SOON_MS = 90_000;
const RETRY_MS = 5 * 60_000;
const BACKOFF_MS = 15 * 60_000;
const PLAN = { max: "Max", pro: "Pro", team: "Team", enterprise: "Enterprise", free: "Free" };
const SHARE_NAMES = { claude_code: "Claude Code", chat: N("Czaty"), cowork: "Cowork", other: N("Inne") };

const credFile = () => path.join(process.env.USERPROFILE || os.homedir(), ".claude", ".credentials.json");
const clamp = (v) => Math.max(0, Math.min(100, Math.round(Number(v))));
const clean = (s, max) =>
  String(s ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, max);

function readToken(file = credFile(), now = Date.now()) {
  let j;
  try {
    j = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return { error: "missing" };
  }
  const oa = j && typeof j === "object" ? j.claudeAiOauth : null;
  if (!oa || typeof oa.accessToken !== "string" || !/^[\w.-]{20,4096}$/.test(oa.accessToken)) return { error: "missing" };
  if (Number(oa.expiresAt) > 0 && Number(oa.expiresAt) < now + 30_000) return { error: "expired" };
  return { token: oa.accessToken, plan: PLAN[String(oa.subscriptionType || "").toLowerCase()] || "" };
}

function parseAccount(j, now = Date.now()) {
  if (!j || typeof j !== "object") return null;
  const time = (s) => {
    const t = Date.parse(String(s || ""));
    return Number.isFinite(t) ? t : 0;
  };
  const win = (w) => {
    if (!w || typeof w !== "object" || !Number.isFinite(Number(w.utilization))) return null;
    const resets = time(w.resets_at);
    if (resets && resets < now) return { pct: 0, resets: 0, renewed: true };
    return { pct: clamp(w.utilization), resets };
  };
  const scoped = [];
  for (const l of Array.isArray(j.limits) ? j.limits : []) {
    const name = clean(l?.scope?.model?.display_name, 24);
    if (l && l.kind === "weekly_scoped" && name && Number.isFinite(Number(l.percent))) scoped.push({ name, pct: clamp(l.percent), resets: time(l.resets_at) });
  }
  for (const [k, name] of [["seven_day_opus", "Opus"], ["seven_day_sonnet", "Sonnet"]]) {
    const w = win(j[k]);
    if (w && !scoped.some((s) => s.name === name)) scoped.push({ name, ...w });
  }
  const rows = Array.isArray(j.seven_day_breakdown?.rows) ? j.seven_day_breakdown.rows : [];
  const shares = rows
    .filter((r) => r && Number.isFinite(Number(r.percent_of_limit)))
    .map((r) => ({ key: clean(r.key, 24), name: SHARE_NAMES[r.key] || clean(r.display_name, 24), pct: clamp(r.percent_of_limit) }))
    .filter((r) => r.name)
    .slice(0, 6);
  const m = j.meter || {};
  const warning = Number.isFinite(Number(m.warning)) ? clamp(m.warning) : 75;
  const critical = Number.isFinite(Number(m.critical)) ? clamp(m.critical) : 90;
  return { five: win(j.five_hour), week: win(j.seven_day), scoped: scoped.slice(0, 4), shares, meter: { warning, critical } };
}

class AccountUsage {
  constructor({ fetchImpl = (...a) => globalThis.fetch(...a), file = credFile, now = () => Date.now() } = {}) {
    this.fetch = fetchImpl;
    this.file = file;
    this.now = now;
    this.data = null;
    this.state = "idle";
    this.at = 0;
    this.nextAt = 0;
    this.busy = false;
  }

  async refresh({ soon = false } = {}) {
    const now = this.now();
    if (this.busy || now < this.nextAt) return false;
    if (this.at && now - this.at < (soon ? SOON_MS : EVERY_MS)) return false;
    this.busy = true;
    const before = JSON.stringify([this.state, this.data]);
    try {
      const t = readToken(typeof this.file === "function" ? this.file() : this.file, now);
      if (t.error) {
        this.state = t.error;
        this.nextAt = now + RETRY_MS;
        return JSON.stringify([this.state, this.data]) !== before;
      }
      let res;
      try {
        res = await this.fetch(USAGE_URL, {
          headers: { Authorization: `Bearer ${t.token}`, "anthropic-beta": "oauth-2025-04-20", "User-Agent": "deckly" },
          signal: AbortSignal.timeout(8000),
        });
      } catch {
        this.state = "error";
        this.nextAt = now + RETRY_MS;
        return JSON.stringify([this.state, this.data]) !== before;
      }
      if (res.status === 401 || res.status === 403) {
        this.state = "denied";
        this.nextAt = now + RETRY_MS;
      } else if (!res.ok) {
        this.state = "error";
        this.nextAt = now + (res.status === 429 ? BACKOFF_MS : RETRY_MS);
      } else {
        const parsed = parseAccount(await res.json().catch(() => null), now);
        if (parsed) {
          this.data = { ...parsed, plan: t.plan, at: now };
          this.state = "ok";
          this.at = now;
          this.nextAt = now + 30_000;
        } else {
          this.state = "error";
          this.nextAt = now + RETRY_MS;
        }
      }
      return JSON.stringify([this.state, this.data]) !== before;
    } finally {
      this.busy = false;
    }
  }

  view(now = this.now()) {
    const d = this.data;
    if (!d) return null;
    const fix = (w) => (w && w.resets && w.resets < now ? { ...w, pct: 0, resets: 0, renewed: true } : w);
    return { ...d, five: fix(d.five), week: fix(d.week), scoped: (d.scoped || []).map(fix) };
  }
}

module.exports = { AccountUsage, parseAccount, readToken, USAGE_URL };
