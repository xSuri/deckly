"use strict";

const OFF_MS = 10000;
const IDLE_MS = 30000;
const OK_MS = 1800;
const RETRY_MS = 2000;
const MAX_RETRIES = 4;
const FRESH_MS = 15000;

const SCRIPT = `
$p = Get-Process -Name 'HWiNFO64','HWiNFO32','HWiNFO' -ErrorAction SilentlyContinue
if (-not $p) { 'off' } else {
  $k = $null
  foreach ($root in 'HKCU:','HKLM:') {
    $k = Get-Item -LiteralPath "$root\\Software\\HWiNFO64\\VSB" -ErrorAction SilentlyContinue
    if ($k) { break }
  }
  if (-not $k) { 'none' } else {
    $c = { param($v) ([string]$v) -replace '[\\t\\r\\n]', ' ' }
    $o = foreach ($n in $k.GetValueNames()) {
      if ($n -match '^Label(\\d+)$') {
        $i = $Matches[1]
        (& $c $k.GetValue("Sensor$i")) + [char]9 + (& $c $k.GetValue($n)) + [char]9 + (& $c $k.GetValue("Value$i")) + [char]9 + (& $c $k.GetValue("ValueRaw$i"))
      }
    }
    if ($o) { $o -join [char]10 } else { 'none' }
  }
}`;

function parseVsb(out) {
  return String(out || "")
    .split(/\r?\n/)
    .map((line) => line.split("\t"))
    .filter((p) => p.length >= 4)
    .map(([sensor, label, value, raw]) => ({ sensor: sensor.trim(), label: label.trim(), value: value.trim(), raw: raw.trim() }));
}

function celsius(e) {
  const unit = /°\s*F|\bF$/i.test(e.value) ? "F" : /°|\bC$/i.test(e.value) ? "C" : "";
  if (!unit) return null;
  let n = Number.parseFloat(String(e.raw).replace(",", "."));
  if (!Number.isFinite(n)) {
    const m = /-?\d+(?:[.,]\d+)?/.exec(e.value);
    n = m ? Number.parseFloat(m[0].replace(",", ".")) : NaN;
  }
  if (!Number.isFinite(n)) return null;
  if (unit === "F") n = ((n - 32) * 5) / 9;
  return n > 0 && n < 130 ? n : null;
}

const PREFER = [
  /^CPU \(Tctl\/Tdie\)$/i,
  /Tctl\/Tdie/i,
  /^CPU Package$/i,
  /^CPU \(Tdie\)$/i,
  /^CPU Die/i,
  /Tdie/i,
  /^CPU \(Tctl\)$/i,
  /Tctl/i,
  /^Core Max$/i,
  /^CPU$/i,
  /\bCPU\b.*(Temp|°)/i,
];

function pickCpuTemp(entries) {
  const temps = (entries || []).map((e) => ({ ...e, c: celsius(e) })).filter((e) => e.c !== null);
  if (!temps.length) return null;
  for (const re of PREFER) {
    const hit = temps.find((e) => re.test(e.label));
    if (hit) return Math.round(hit.c * 10) / 10;
  }
  const cpu = temps.find((e) => /^CPU \[#\d+\]/i.test(e.sensor));
  return cpu ? Math.round(cpu.c * 10) / 10 : null;
}

class CpuTemp {
  constructor({ run, ready = () => true, now = Date.now }) {
    this.run = run;
    this.ready = ready;
    this.now = now;
    this.value = null;
    this.at = 0;
    this.nextAt = 0;
    this.busy = false;
    this.fails = 0;
    this.state = "unknown";
  }

  poll() {
    if (this.busy || !this.ready() || this.now() < this.nextAt) return;
    this.busy = true;
    Promise.resolve()
      .then(() => this.run(SCRIPT, 4000))
      .then((out) => {
        const text = String(out || "").trim();
        if (text === "off") {
          this.state = "off";
          this.value = null;
          this.fails = 0;
          this.nextAt = this.now() + OFF_MS;
          return;
        }
        const v = text === "none" ? null : pickCpuTemp(parseVsb(text));
        if (v === null) return this.miss("none");
        this.state = "ok";
        this.value = v;
        this.at = this.now();
        this.fails = 0;
        this.nextAt = this.now() + OK_MS;
      })
      .catch(() => this.miss(this.state))
      .finally(() => {
        this.busy = false;
      });
  }

  miss(state) {
    this.fails += 1;
    if (this.fails <= MAX_RETRIES) {
      this.nextAt = this.now() + RETRY_MS;
      return;
    }
    this.state = state;
    this.value = null;
    this.nextAt = this.now() + IDLE_MS;
  }

  read(maxAge = FRESH_MS) {
    return this.value !== null && this.now() - this.at <= maxAge ? this.value : null;
  }
}

module.exports = { CpuTemp, parseVsb, pickCpuTemp };
