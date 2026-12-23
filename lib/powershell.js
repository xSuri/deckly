"use strict";

const { spawn } = require("child_process");
const { tr, N } = require("./i18n");

const PS_TIMEOUT_MS = 20000;
const WORKER_TIMEOUT_MS = 8000;
const workerDown = (msg) => Object.assign(new Error(msg), { code: "WORKER_DOWN" });

const PS_ARGS = ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden"];

function psq(value) {
  return String(value).replace(/['‘’‚‛]/g, (c) => c + c);
}

const RUNNER = [
  "try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }",
  "$ProgressPreference = 'SilentlyContinue'",
  "$__code = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()))",
  "try { $__out = @(& ([scriptblock]::Create($__code)) 2>&1) } catch { [Console]::Error.Write($_.Exception.Message); exit 1 }",
  "$__isErr = { param($r) $r -is [System.Management.Automation.ErrorRecord] -and ($r.FullyQualifiedErrorId -notlike 'NativeCommandError*' -or $LASTEXITCODE -ne 0) }",
  "$__errs = @($__out | Where-Object { & $__isErr $_ })",
  "[Console]::Out.Write((@($__out | Where-Object { -not (& $__isErr $_) } | ForEach-Object { if ($_ -is [System.Management.Automation.ErrorRecord]) { $_.ToString() } else { $_ } }) | Out-String))",
  "if ($__errs.Count -gt 0) { [Console]::Error.Write((($__errs | ForEach-Object { $_.Exception.Message }) -join [Environment]::NewLine)); exit 1 }",
].join("\n");
const RUNNER_ENCODED = Buffer.from(RUNNER, "utf16le").toString("base64");

function runPS(script, { timeoutMs = PS_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn("powershell.exe", [...PS_ARGS, "-EncodedCommand", RUNNER_ENCODED], { windowsHide: true });
    child.stdin.on("error", () => {});
    child.stdin.end(Buffer.from(script, "utf8").toString("base64"));

    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(tr`Przekroczono limit czasu polecenia (${Math.round(timeoutMs / 1000)} s)`));
    }, timeoutMs);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stdout.trim());
      else reject(new Error(cleanPsError(stderr) || tr`PowerShell zakończył się kodem ${code}`));
    });
  });
}

const PS_TEXTS = [
  N("Nie ma takiego urządzenia (odłączone?)"),
  N("Jest tylko jedno urządzenie wyjścia"),
  N("Ta aplikacja teraz nie odtwarza dźwięku"),
  N("Nieobsługiwany format ikony"),
  N("Windows Media nie odpowiada"),
];

function cleanPsError(text) {
  const t = String(text || "")
    .replace(/#< CLIXML\r?\n?/g, "")
    .replace(/<Objs[\s\S]*?<\/Objs>/g, "")
    .trim();
  const first = t.split(/\r?\n/).find((l) => l.trim() && !/^\s*(At line|\+|CategoryInfo|FullyQualifiedErrorId)/.test(l));
  const out = (first || t).trim().replace(/^Exception calling "[^"]*" with "\d+" argument\(s\): "([\s\S]*)"$/, "$1");
  return PS_TEXTS.includes(out) ? tr(out) : out.slice(0, 300);
}

const CSHARP = String.raw`
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace Deck {
  public static class Keys {
    [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint mapType);
    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);

    [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
    [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UNION u; }

    public static void Tap(int vk, int times) {
      for (int i = 0; i < times; i++) {
        keybd_event((byte)vk, 0, 0, UIntPtr.Zero);
        keybd_event((byte)vk, 0, 2, UIntPtr.Zero);
        Thread.Sleep(25);
      }
    }

    static void Key(int vk, bool up, bool ext) {
      uint flags = (up ? 2u : 0u) | (ext ? 1u : 0u);
      keybd_event((byte)vk, (byte)MapVirtualKey((uint)vk, 0), flags, UIntPtr.Zero);
    }

    public static void Combo(int[] vks, bool[] ext) {
      for (int i = 0; i < vks.Length; i++) { Key(vks[i], false, ext[i]); Thread.Sleep(10); }
      Thread.Sleep(20);
      for (int i = vks.Length - 1; i >= 0; i--) { Key(vks[i], true, ext[i]); Thread.Sleep(10); }
    }

    static INPUT KeyInput(ushort vk, ushort scan, uint flags) {
      INPUT inp = new INPUT();
      inp.type = 1;
      inp.u.ki.wVk = vk;
      inp.u.ki.wScan = scan;
      inp.u.ki.dwFlags = flags;
      return inp;
    }

    public static int TypeText(string text) {
      List<INPUT> list = new List<INPUT>();
      foreach (char c in text) {
        if (c == '\r') continue;
        if (c == '\n') { list.Add(KeyInput(0x0D, 0, 0)); list.Add(KeyInput(0x0D, 0, 2)); continue; }
        if (c == '\t') { list.Add(KeyInput(0x09, 0, 0)); list.Add(KeyInput(0x09, 0, 2)); continue; }
        list.Add(KeyInput(0, c, 4));
        list.Add(KeyInput(0, c, 6));
      }
      int sent = 0;
      int size = Marshal.SizeOf(typeof(INPUT));
      for (int i = 0; i < list.Count; i += 64) {
        int n = Math.Min(64, list.Count - i);
        sent += (int)SendInput((uint)n, list.GetRange(i, n).ToArray(), size);
        Thread.Sleep(4);
      }
      return sent;
    }
  }

  [Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioEndpointVolume {
    int f(); int g(); int h(); int i();
    int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);
    int j();
    int GetMasterVolumeLevelScalar(out float pfLevel);
    int k(); int l(); int m(); int n();
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext);
    int GetMute(out bool pbMute);
  }
  [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice {
    int Activate(ref Guid id, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
    int OpenPropertyStore(int access, out IPropertyStore store);
    int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
    int GetState(out int state);
  }
  [Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceCollection { int GetCount(out int n); int Item(int i, out IMMDevice dev); }
  [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator {
    int EnumAudioEndpoints(int dataFlow, int stateMask, out IMMDeviceCollection devices);
    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
  }
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorComObject { }

  [StructLayout(LayoutKind.Sequential)] struct PROPERTYKEY { public Guid fmtid; public int pid; }
  [StructLayout(LayoutKind.Sequential)] struct PROPVARIANT { public ushort vt; public ushort r1; public ushort r2; public ushort r3; public IntPtr p; public IntPtr p2; }
  [Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPropertyStore { int GetCount(out int n); int GetAt(int i, out PROPERTYKEY key); int GetValue(ref PROPERTYKEY key, out PROPVARIANT pv); }

  [Guid("F8679F50-850A-41CF-9C72-430F290290C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPolicyConfig {
    int a1(); int a2(); int a3(); int a4(); int a5(); int a6(); int a7(); int a8(); int a9(); int a10();
    int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, int role);
  }
  [ComImport, Guid("870AF99C-171D-4F9E-AF0D-E63DF40C2BC9")] class PolicyConfigClient { }

  [Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionManager2 { int a1(); int a2(); int GetSessionEnumerator(out IAudioSessionEnumerator e); }
  [Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionEnumerator { int GetCount(out int n); int GetSession(int i, out IAudioSessionControl s); }
  [Guid("F4B1A599-7266-4319-A8CA-E70ACB11E8CD"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionControl { int GetState(out int state); }
  [Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionControl2 {
    int GetState(out int state);
    int a2(); int a3(); int a4(); int a5(); int a6(); int a7(); int a8(); int a9(); int a10(); int a11();
    int GetProcessId(out int pid);
    [PreserveSig] int IsSystemSoundsSession();
  }
  [Guid("87CE5498-68D6-44E5-9215-6F4F8AC1A1BC"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISimpleAudioVolume {
    int SetMasterVolume(float level, ref Guid ctx);
    int GetMasterVolume(out float level);
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
    int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
  }
  [Guid("1C158861-B533-4B30-B1CF-E853E51C59B8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IChannelAudioVolume {
    int GetChannelCount(out int n);
    int SetChannelVolume(int index, float level, ref Guid ctx);
    int GetChannelVolume(int index, out float level);
  }

  public static class Audio {
    internal static IMMDeviceEnumerator En() { return (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject()); }
    internal static object Activate(IMMDevice dev, Guid iid) {
      object o = null;
      Marshal.ThrowExceptionForHR(dev.Activate(ref iid, 23, IntPtr.Zero, out o));
      return o;
    }
    static IAudioEndpointVolume Vol() {
      IMMDevice dev = null;
      Marshal.ThrowExceptionForHR(En().GetDefaultAudioEndpoint(0, 1, out dev));
      return (IAudioEndpointVolume)Activate(dev, typeof(IAudioEndpointVolume).GUID);
    }
    public static int GetLevel() { float v = 0; Marshal.ThrowExceptionForHR(Vol().GetMasterVolumeLevelScalar(out v)); return (int)Math.Round(v * 100); }
    public static void SetLevel(int level) {
      if (level < 0) level = 0; if (level > 100) level = 100;
      Marshal.ThrowExceptionForHR(Vol().SetMasterVolumeLevelScalar(level / 100f, Guid.Empty));
    }
    public static bool GetMute() { bool m; Marshal.ThrowExceptionForHR(Vol().GetMute(out m)); return m; }
    public static void SetMute(bool m) { Marshal.ThrowExceptionForHR(Vol().SetMute(m, Guid.Empty)); }
  }

  public static class Mixer {
    [DllImport("ole32.dll")] static extern int PropVariantClear(ref PROPVARIANT pv);

    static string J(string s) {
      StringBuilder b = new StringBuilder("\"");
      foreach (char c in (s ?? "")) {
        if (c == '"' || c == '\\') { b.Append('\\'); b.Append(c); }
        else if (c < ' ') b.Append(' ');
        else b.Append(c);
      }
      return b.Append('"').ToString();
    }

    static string IdOf(IMMDevice d) { string id = ""; d.GetId(out id); return id ?? ""; }

    static string NameOf(IMMDevice d) {
      IPropertyStore ps;
      if (d.OpenPropertyStore(0, out ps) != 0 || ps == null) return "";
      PROPERTYKEY k; k.fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"); k.pid = 14;
      PROPVARIANT v;
      if (ps.GetValue(ref k, out v) != 0) return "";
      string s = v.vt == 31 && v.p != IntPtr.Zero ? Marshal.PtrToStringUni(v.p) : "";
      PropVariantClear(ref v);
      return s ?? "";
    }

    static List<IMMDevice> Outputs() {
      IMMDeviceCollection col;
      Marshal.ThrowExceptionForHR(Audio.En().EnumAudioEndpoints(0, 1, out col));
      int n; col.GetCount(out n);
      List<IMMDevice> list = new List<IMMDevice>();
      for (int i = 0; i < n; i++) { IMMDevice d; if (col.Item(i, out d) == 0 && d != null) list.Add(d); }
      return list;
    }

    static string DefaultId() {
      IMMDevice d;
      return Audio.En().GetDefaultAudioEndpoint(0, 1, out d) == 0 && d != null ? IdOf(d) : "";
    }

    public static string Devices() {
      string def = DefaultId();
      StringBuilder b = new StringBuilder("[");
      foreach (IMMDevice d in Outputs()) {
        string id = IdOf(d);
        if (b.Length > 1) b.Append(',');
        b.Append("{\"id\":").Append(J(id)).Append(",\"name\":").Append(J(NameOf(d))).Append(",\"default\":").Append(id == def ? "true" : "false").Append('}');
      }
      return b.Append(']').ToString();
    }

    public static string SetDefault(string id, string name) {
      string target = null, label = name;
      foreach (IMMDevice d in Outputs()) { if (IdOf(d) == id) { target = id; label = NameOf(d); break; } }
      if (target == null && !String.IsNullOrEmpty(name)) {
        foreach (IMMDevice d in Outputs()) { if (String.Equals(NameOf(d), name, StringComparison.OrdinalIgnoreCase)) { target = IdOf(d); label = name; break; } }
      }
      if (target == null) throw new InvalidOperationException("Nie ma takiego urządzenia (odłączone?)");
      IPolicyConfig pc = (IPolicyConfig)(new PolicyConfigClient());
      for (int role = 0; role < 3; role++) Marshal.ThrowExceptionForHR(pc.SetDefaultEndpoint(target, role));
      return label;
    }

    public static string Cycle() {
      List<IMMDevice> list = Outputs();
      if (list.Count < 2) throw new InvalidOperationException("Jest tylko jedno urządzenie wyjścia");
      string def = DefaultId();
      int i = 0;
      for (int k = 0; k < list.Count; k++) if (IdOf(list[k]) == def) { i = k; break; }
      IMMDevice next = list[(i + 1) % list.Count];
      return SetDefault(IdOf(next), NameOf(next));
    }

    static Dictionary<int, string[]> info = new Dictionary<int, string[]>();
    static DateTime infoAt = DateTime.Now;
    static string[] Info(int pid) {
      if ((DateTime.Now - infoAt).TotalSeconds > 60) { info.Clear(); infoAt = DateTime.Now; }
      string[] r;
      if (info.TryGetValue(pid, out r)) return r;
      r = new string[] { "", "", "" };
      try {
        Process p = Process.GetProcessById(pid);
        r[0] = p.ProcessName;
        try { ProcessModule m = p.MainModule; r[2] = m.FileName ?? ""; r[1] = m.FileVersionInfo.FileDescription ?? ""; } catch { }
      } catch { }
      info[pid] = r;
      return r;
    }

    static List<IAudioSessionControl> Sessions() {
      IMMDevice dev;
      Marshal.ThrowExceptionForHR(Audio.En().GetDefaultAudioEndpoint(0, 1, out dev));
      IAudioSessionManager2 mgr = (IAudioSessionManager2)Audio.Activate(dev, typeof(IAudioSessionManager2).GUID);
      IAudioSessionEnumerator se;
      Marshal.ThrowExceptionForHR(mgr.GetSessionEnumerator(out se));
      int n; se.GetCount(out n);
      List<IAudioSessionControl> list = new List<IAudioSessionControl>();
      for (int i = 0; i < n; i++) {
        IAudioSessionControl c;
        if (se.GetSession(i, out c) != 0 || c == null) continue;
        int st; c.GetState(out st);
        if (st != 2) list.Add(c);
      }
      return list;
    }

    static string KeyOf(IAudioSessionControl c, out int pid) {
      IAudioSessionControl2 c2 = (IAudioSessionControl2)c;
      pid = 0;
      c2.GetProcessId(out pid);
      if (c2.IsSystemSoundsSession() == 0) return "_system";
      string n = Info(pid)[0];
      return n.Length > 0 ? n.ToLowerInvariant() : "";
    }

    static Dictionary<string, float> chanMuted = new Dictionary<string, float>();

    static float ChanGet(IChannelAudioVolume cv) {
      int n; cv.GetChannelCount(out n);
      float max = 0;
      for (int i = 0; i < n; i++) { float x; if (cv.GetChannelVolume(i, out x) == 0 && x > max) max = x; }
      return max;
    }
    static void ChanSet(IChannelAudioVolume cv, float level) {
      Guid g = Guid.Empty; int n; cv.GetChannelCount(out n);
      for (int i = 0; i < n; i++) Marshal.ThrowExceptionForHR(cv.SetChannelVolume(i, level, ref g));
    }

    static float GetVol(IAudioSessionControl c, string key, out bool muted) {
      ISimpleAudioVolume sv = c as ISimpleAudioVolume;
      if (sv != null) { float v; bool m; sv.GetMasterVolume(out v); sv.GetMute(out m); muted = m; return v; }
      float lvl = ChanGet((IChannelAudioVolume)c);
      if (lvl > 0.001f) chanMuted.Remove(key);
      muted = chanMuted.ContainsKey(key);
      return muted ? chanMuted[key] : lvl;
    }

    public static string Apps() {
      List<string> keys = new List<string>();
      Dictionary<string, string> rows = new Dictionary<string, string>();
      Dictionary<string, bool> active = new Dictionary<string, bool>();
      foreach (IAudioSessionControl c in Sessions()) {
        int pid; string key = KeyOf(c, out pid);
        if (key.Length == 0) continue;
        int st; c.GetState(out st);
        bool isActive = st == 1;
        if (rows.ContainsKey(key)) { if (isActive) active[key] = true; continue; }
        bool m;
        float v = GetVol(c, key, out m);
        string[] i = key == "_system" ? new string[] { "", "", "" } : Info(pid);
        string name = key == "_system" ? "Dźwięki systemowe" : (i[1].Length > 0 ? i[1] : i[0]);
        keys.Add(key);
        active[key] = isActive;
        rows[key] = "\"key\":" + J(key) + ",\"name\":" + J(name) + ",\"proc\":" + J(i[0]) + ",\"path\":" + J(i[2]) +
          ",\"level\":" + ((int)Math.Round(v * 100)).ToString() + ",\"muted\":" + (m ? "true" : "false");
      }
      StringBuilder b = new StringBuilder("[");
      foreach (string k in keys) {
        if (b.Length > 1) b.Append(',');
        b.Append('{').Append(rows[k]).Append(",\"active\":").Append(active[k] ? "true" : "false").Append('}');
      }
      return b.Append(']').ToString();
    }

    public static int SetAppLevel(string key, int level) {
      if (level < 0) level = 0; if (level > 100) level = 100;
      Guid g = Guid.Empty; int n = 0; int pid;
      foreach (IAudioSessionControl c in Sessions()) {
        if (KeyOf(c, out pid) != key) continue;
        ISimpleAudioVolume sv = c as ISimpleAudioVolume;
        if (sv != null) {
          Marshal.ThrowExceptionForHR(sv.SetMasterVolume(level / 100f, ref g));
          if (level > 0) sv.SetMute(false, ref g);
        } else {
          ChanSet((IChannelAudioVolume)c, level / 100f);
        }
        n++;
      }
      if (n == 0) throw new InvalidOperationException("Ta aplikacja teraz nie odtwarza dźwięku");
      if (level > 0) chanMuted.Remove(key);
      return level;
    }

    public static bool SetAppMute(string key, int mode) {
      Guid g = Guid.Empty; int pid; bool? target = null; float saved = 1f;
      foreach (IAudioSessionControl c in Sessions()) {
        if (KeyOf(c, out pid) != key) continue;
        ISimpleAudioVolume sv = c as ISimpleAudioVolume;
        if (target == null) {
          bool m; float v = GetVol(c, key, out m);
          target = mode == 2 ? !m : mode == 1;
          saved = m ? v : (v > 0.001f ? v : 1f);
        }
        if (sv != null) Marshal.ThrowExceptionForHR(sv.SetMute(target.Value, ref g));
        else ChanSet((IChannelAudioVolume)c, target.Value ? 0f : saved);
      }
      if (target == null) throw new InvalidOperationException("Ta aplikacja teraz nie odtwarza dźwięku");
      if (target.Value) chanMuted[key] = saved; else chanMuted.Remove(key);
      return target.Value;
    }

    static IAudioEndpointVolume MicVol() {
      IMMDevice dev;
      int hr = Audio.En().GetDefaultAudioEndpoint(1, 0, out dev);
      if (hr != 0 || dev == null) throw new InvalidOperationException("Nie znaleziono mikrofonu");
      return (IAudioEndpointVolume)Audio.Activate(dev, typeof(IAudioEndpointVolume).GUID);
    }
    public static int MicState() {
      try { bool m; Marshal.ThrowExceptionForHR(MicVol().GetMute(out m)); return m ? 1 : 0; } catch { return -1; }
    }
    public static bool SetMic(int mode) {
      IAudioEndpointVolume v = MicVol();
      bool m; Marshal.ThrowExceptionForHR(v.GetMute(out m));
      bool next = mode == 2 ? !m : mode == 1;
      Marshal.ThrowExceptionForHR(v.SetMute(next, Guid.Empty));
      return next;
    }
  }
}
`;

const CSHARP_WIN = String.raw`
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;

namespace Deck {
  public static class Win {
    delegate bool EnumProc(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
    [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int val, int size);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool attach);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int max);
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct PE32 {
      public uint Size; public uint Usage; public uint Pid; public IntPtr Heap; public uint Module; public uint Threads;
      public uint Parent; public int Prio; public uint Flags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string Exe;
    }
    [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32FirstW(IntPtr h, ref PE32 e);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32NextW(IntPtr h, ref PE32 e);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);

    static List<KeyValuePair<IntPtr, uint>> TopWindows() {
      List<KeyValuePair<IntPtr, uint>> list = new List<KeyValuePair<IntPtr, uint>>();
      EnumWindows(delegate (IntPtr h, IntPtr l) {
        if (!IsWindowVisible(h) || GetWindow(h, 4) != IntPtr.Zero || GetWindowTextLength(h) == 0) return true;
        int cloaked = 0;
        if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
        uint pid; GetWindowThreadProcessId(h, out pid);
        list.Add(new KeyValuePair<IntPtr, uint>(h, pid));
        return true;
      }, IntPtr.Zero);
      return list;
    }

    static Dictionary<string, string> descCache = new Dictionary<string, string>();
    [StructLayout(LayoutKind.Sequential)] struct LastInput { public uint Size; public uint Time; }
    [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LastInput li);
    public static long IdleMs() {
      LastInput li = new LastInput();
      li.Size = (uint)Marshal.SizeOf(typeof(LastInput));
      if (!GetLastInputInfo(ref li)) return -1;
      return (long)unchecked((uint)Environment.TickCount - li.Time);
    }

    public static string Foreground() {
      IntPtr h = GetForegroundWindow();
      if (h == IntPtr.Zero) return "";
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (pid == 0) return "";
      try {
        Process p = Process.GetProcessById((int)pid);
        string name = p.ProcessName.ToLowerInvariant();
        string info;
        if (!descCache.TryGetValue(name, out info)) {
          string desc = "", file = "";
          try { file = p.MainModule.FileName ?? ""; desc = p.MainModule.FileVersionInfo.FileDescription ?? ""; } catch { }
          info = desc.Replace("|", " ").Trim() + "|" + file.Replace("|", "");
          if (descCache.Count > 200) descCache.Clear();
          descCache[name] = info;
        }
        return name + "|" + info;
      } catch { return ""; }
    }

    public static string Windowed() {
      Dictionary<int, string> map = new Dictionary<int, string>();
      foreach (Process p in Process.GetProcesses()) { try { map[p.Id] = p.ProcessName; } catch { } }
      HashSet<string> set = new HashSet<string>();
      foreach (KeyValuePair<IntPtr, uint> w in TopWindows()) {
        string n;
        if (map.TryGetValue((int)w.Value, out n)) set.Add(n.ToLowerInvariant());
      }
      return String.Join("|", set);
    }

    public static bool Focus(string name) {
      Dictionary<int, bool> pids = new Dictionary<int, bool>();
      foreach (Process p in Process.GetProcessesByName(name)) pids[p.Id] = true;
      if (pids.Count == 0) return false;
      IntPtr target = IntPtr.Zero;
      foreach (KeyValuePair<IntPtr, uint> w in TopWindows()) { if (pids.ContainsKey((int)w.Value)) { target = w.Key; break; } }
      if (target == IntPtr.Zero) return false;
      return Raise(target);
    }

    public static bool FocusTree(int pid, string hint) {
      Dictionary<int, int> parent = new Dictionary<int, int>();
      Dictionary<int, string> exe = new Dictionary<int, string>();
      IntPtr snap = CreateToolhelp32Snapshot(2, 0);
      if (snap == IntPtr.Zero || snap == new IntPtr(-1)) return false;
      try {
        PE32 e = new PE32();
        e.Size = (uint)Marshal.SizeOf(typeof(PE32));
        for (bool ok = Process32FirstW(snap, ref e); ok; ok = Process32NextW(snap, ref e)) {
          parent[(int)e.Pid] = (int)e.Parent;
          exe[(int)e.Pid] = (e.Exe ?? "").ToLowerInvariant();
        }
      } finally { CloseHandle(snap); }
      if (!exe.ContainsKey(pid)) return false;
      List<KeyValuePair<IntPtr, uint>> wins = TopWindows();
      HashSet<string> stop = new HashSet<string>(new string[] { "explorer.exe", "svchost.exe", "services.exe", "wininit.exe", "winlogon.exe", "sihost.exe", "userinit.exe" });
      int cur = pid;
      for (int depth = 0; depth < 12 && cur > 4; depth++) {
        string name;
        if (!exe.TryGetValue(cur, out name) || stop.Contains(name)) break;
        IntPtr any = IntPtr.Zero, best = IntPtr.Zero;
        foreach (KeyValuePair<IntPtr, uint> w in wins) {
          if ((int)w.Value != cur) continue;
          if (any == IntPtr.Zero) any = w.Key;
          if (hint.Length > 0) {
            System.Text.StringBuilder sb = new System.Text.StringBuilder(512);
            GetWindowText(w.Key, sb, 512);
            if (sb.ToString().IndexOf(hint, StringComparison.OrdinalIgnoreCase) >= 0) { best = w.Key; break; }
          }
        }
        if (best != IntPtr.Zero) return Raise(best);
        if (any != IntPtr.Zero) return Raise(any);
        int up;
        if (!parent.TryGetValue(cur, out up) || up == cur) break;
        cur = up;
      }
      return false;
    }

    [StructLayout(LayoutKind.Sequential)] struct RECT { public int L; public int T; public int R; public int B; }
    [StructLayout(LayoutKind.Sequential)] struct MONITOR { public int Size; public RECT Full; public RECT Work; public uint Flags; }
    delegate bool MonitorProc(IntPtr m, IntPtr dc, IntPtr r, IntPtr l);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONITOR info);
    [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MonitorProc cb, IntPtr l);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetShellWindow();
    [DllImport("user32.dll", SetLastError = true)] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint flags);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out RECT val, int size);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr ctx);

    static IntPtr RealPixels(IntPtr ctx) { try { return SetThreadDpiAwarenessContext(ctx); } catch (EntryPointNotFoundException) { return IntPtr.Zero; } }

    static List<RECT> WorkAreas() {
      List<RECT> list = new List<RECT>();
      EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, delegate (IntPtr m, IntPtr dc, IntPtr r, IntPtr l) {
        MONITOR info = new MONITOR();
        info.Size = Marshal.SizeOf(typeof(MONITOR));
        if (GetMonitorInfo(m, ref info)) list.Add(info.Work);
        return true;
      }, IntPtr.Zero);
      list.Sort(delegate (RECT a, RECT b) { return a.L != b.L ? a.L.CompareTo(b.L) : a.T.CompareTo(b.T); });
      return list;
    }

    static RECT Visible(IntPtr h) {
      RECT r;
      if (DwmGetWindowAttribute(h, 9, out r, 16) == 0 && r.R > r.L) return r;
      GetWindowRect(h, out r);
      return r;
    }

    static bool Fit(IntPtr h, int x, int y, int w, int hh) {
      for (int i = 0; i < 2; i++) {
        RECT outer, seen = Visible(h);
        GetWindowRect(h, out outer);
        int l = seen.L - outer.L, t = seen.T - outer.T, r = outer.R - seen.R, b = outer.B - seen.B;
        if (!SetWindowPos(h, IntPtr.Zero, x - l, y - t, w + l + r, hh + t + b, 0x0014)) return false;
      }
      return true;
    }

    public static string PlaceWindow(IntPtr h, string place) {
      IntPtr before = RealPixels(new IntPtr(-4));
      try {
        if (place == "min") return ShowWindow(h, 6) || IsIconic(h) ? "ok" : "denied";
        MONITOR now = new MONITOR();
        now.Size = Marshal.SizeOf(typeof(MONITOR));
        GetMonitorInfo(MonitorFromWindow(h, 2), ref now);
        RECT a = now.Work;
        bool zoomed = IsZoomed(h);
        if (IsIconic(h) || (zoomed && place != "max")) ShowWindow(h, 9);
        if (place == "max") { ShowWindow(h, 3); return IsZoomed(h) ? "ok" : "denied"; }
        int w = a.R - a.L, hh = a.B - a.T;
        if (place == "next") {
          List<RECT> areas = WorkAreas();
          if (areas.Count < 2) { if (zoomed) ShowWindow(h, 3); return "single"; }
          int at = areas.FindIndex(delegate (RECT r) { return r.L == a.L && r.T == a.T; });
          RECT to = areas[(at + 1) % areas.Count], cur = Visible(h);
          double kx = (double)(to.R - to.L) / w, ky = (double)(to.B - to.T) / hh;
          bool ok = Fit(h, to.L + (int)((cur.L - a.L) * kx), to.T + (int)((cur.T - a.T) * ky), (int)((cur.R - cur.L) * kx), (int)((cur.B - cur.T) * ky));
          if (ok && zoomed) ShowWindow(h, 3);
          return ok ? "ok" : "denied";
        }
        int half = w / 2, mid = hh / 2;
        bool done =
          place == "left" ? Fit(h, a.L, a.T, half, hh) :
          place == "right" ? Fit(h, a.L + half, a.T, w - half, hh) :
          place == "top" ? Fit(h, a.L, a.T, w, mid) :
          place == "bottom" ? Fit(h, a.L, a.T + mid, w, hh - mid) :
          Fit(h, a.L + w / 6, a.T + hh / 10, w - w / 6 * 2, hh - hh / 10 * 2);
        return done ? "ok" : "denied";
      } finally { if (before != IntPtr.Zero) RealPixels(before); }
    }

    static IntPtr FrontWindow() {
      IntPtr fg = GetForegroundWindow(), shell = GetShellWindow(), first = IntPtr.Zero;
      Dictionary<uint, bool> own = new Dictionary<uint, bool>();
      foreach (Process p in Process.GetProcessesByName("Deckly")) own[(uint)p.Id] = true;
      foreach (KeyValuePair<IntPtr, uint> w in TopWindows()) {
        if (w.Key == shell || own.ContainsKey(w.Value) || IsIconic(w.Key)) continue;
        if (w.Key == fg) return fg;
        if (first == IntPtr.Zero) first = w.Key;
      }
      return first;
    }

    public static string Place(string name, string place) {
      IntPtr target = IntPtr.Zero;
      if (name.Length == 0) target = FrontWindow();
      else {
        Dictionary<uint, bool> pids = new Dictionary<uint, bool>();
        foreach (Process p in Process.GetProcessesByName(name)) pids[(uint)p.Id] = true;
        foreach (KeyValuePair<IntPtr, uint> w in TopWindows()) if (pids.ContainsKey(w.Value)) { target = w.Key; break; }
      }
      if (target == IntPtr.Zero) return "none";
      string done = PlaceWindow(target, place);
      if (done == "ok" && name.Length > 0 && place != "min") Raise(target);
      return done;
    }

    static bool Raise(IntPtr target) {
      if (IsIconic(target)) ShowWindow(target, 9);
      keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0xE8, 0, 0, UIntPtr.Zero);
      keybd_event(0xE8, 0, 2, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero);
      if (!SetForegroundWindow(target) || GetForegroundWindow() != target) {
        uint dummy;
        uint fg = GetWindowThreadProcessId(GetForegroundWindow(), out dummy);
        uint me = GetCurrentThreadId();
        AttachThreadInput(me, fg, true);
        BringWindowToTop(target);
        SetForegroundWindow(target);
        AttachThreadInput(me, fg, false);
      }
      return true;
    }
  }

  public static class Clip {
    [DllImport("user32.dll")] static extern uint GetClipboardSequenceNumber();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern uint RegisterClipboardFormatW(string name);
    [DllImport("user32.dll")] static extern bool IsClipboardFormatAvailable(uint format);
    [DllImport("user32.dll")] static extern bool OpenClipboard(IntPtr owner);
    [DllImport("user32.dll")] static extern bool CloseClipboard();
    [DllImport("user32.dll")] static extern IntPtr GetClipboardData(uint format);
    [DllImport("kernel32.dll")] static extern IntPtr GlobalLock(IntPtr h);
    [DllImport("kernel32.dll")] static extern bool GlobalUnlock(IntPtr h);

    public static uint Seq() { return GetClipboardSequenceNumber(); }

    public static bool Secret() {
      if (IsClipboardFormatAvailable(RegisterClipboardFormatW("ExcludeClipboardContentFromMonitorProcessing"))) return true;
      if (IsClipboardFormatAvailable(RegisterClipboardFormatW("Clipboard Viewer Ignore"))) return true;
      uint allowed = RegisterClipboardFormatW("CanIncludeInClipboardHistory");
      if (!IsClipboardFormatAvailable(allowed)) return false;
      if (!OpenClipboard(IntPtr.Zero)) return true;
      try {
        IntPtr h = GetClipboardData(allowed);
        IntPtr p = h == IntPtr.Zero ? IntPtr.Zero : GlobalLock(h);
        if (p == IntPtr.Zero) return true;
        int value = Marshal.ReadInt32(p);
        GlobalUnlock(h);
        return value == 0;
      } finally { CloseClipboard(); }
    }
  }
}
`;

const CSHARP_MOUSE = String.raw`
using System;
using System.Runtime.InteropServices;
using System.Threading;

namespace Deck {
  public static class Mouse {
    [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public int mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
    [StructLayout(LayoutKind.Sequential)] struct MINPUT { public uint type; public UNION u; }
    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, MINPUT[] inputs, int size);

    static void Send(int dx, int dy, int data, uint flags) {
      MINPUT[] a = new MINPUT[1];
      a[0].type = 0;
      a[0].u.mi.dx = dx; a[0].u.mi.dy = dy; a[0].u.mi.mouseData = data; a[0].u.mi.dwFlags = flags;
      SendInput(1, a, Marshal.SizeOf(typeof(MINPUT)));
    }
    public static void Move(int dx, int dy) { Send(dx, dy, 0, 0x0001); }
    public static void Button(int b, bool down) {
      uint f = b == 1 ? (down ? 0x0008u : 0x0010u) : b == 2 ? (down ? 0x0020u : 0x0040u) : (down ? 0x0002u : 0x0004u);
      Send(0, 0, 0, f);
    }
    public static void Click(int b, int times) { for (int i = 0; i < times; i++) { Button(b, true); Button(b, false); if (i + 1 < times) Thread.Sleep(40); } }
    public static void Wheel(int dy, int dx) { if (dy != 0) Send(0, 0, dy, 0x0800); if (dx != 0) Send(0, 0, dx, 0x01000); }
  }
}
`;

const WORKER_INIT = `
Add-Type -TypeDefinition @'
${CSHARP}
'@
Add-Type -TypeDefinition @'
${CSHARP_WIN}
'@
$global:DeckWsh = New-Object -ComObject WScript.Shell
$global:DeckMedia = $false
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $global:DeckAsTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
  [void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime]
  [void][Windows.Storage.Streams.IRandomAccessStreamWithContentType,Windows.Storage.Streams,ContentType=WindowsRuntime]
  function global:DeckAwait($op, [Type]$type) {
    $task = $global:DeckAsTask.MakeGenericMethod($type).Invoke($null, @($op))
    if (-not $task.Wait(2500)) { throw 'Windows Media nie odpowiada' }
    $task.Result
  }
  $global:DeckMgr = DeckAwait ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
  $global:DeckMedia = $true
} catch { }

$global:DeckPrefSrc = ''

function global:DeckSession {
  if ($global:DeckPrefSrc) {
    $m = @($global:DeckMgr.GetSessions()) | Where-Object { $_.SourceAppUserModelId -eq $global:DeckPrefSrc } | Select-Object -First 1
    if ($null -ne $m) { return $m }
  }
  $global:DeckMgr.GetCurrentSession()
}

function global:DeckLive {
  $vol = $null
  try { $vol = @{ level = [Deck.Audio]::GetLevel(); muted = [Deck.Audio]::GetMute() } } catch { }
  $mic = [Deck.Mixer]::MicState()
  $media = @{ available = [bool]$global:DeckMedia; active = $false }
  if ($global:DeckMedia) {
    try {
      $sessions = @($global:DeckMgr.GetSessions() | ForEach-Object { @{ id = [string]$_.SourceAppUserModelId; status = $_.GetPlaybackInfo().PlaybackStatus.ToString().ToLower() } })
      $media.sessions = $sessions
      $s = DeckSession
      if ($null -ne $s) {
        $p = DeckAwait ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
        $info = $s.GetPlaybackInfo()
        $c = $info.Controls
        $tl = $s.GetTimelineProperties()
        $media = @{
          available = $true; active = $true; sessions = $sessions
          app = [string]$s.SourceAppUserModelId
          title = [string]$p.Title; artist = [string]$p.Artist; album = [string]$p.AlbumTitle
          status = $info.PlaybackStatus.ToString().ToLower()
          position = [math]::Round(($tl.Position - $tl.StartTime).TotalSeconds, 1)
          duration = [math]::Round(($tl.EndTime - $tl.StartTime).TotalSeconds, 1)
          updatedAt = $tl.LastUpdatedTime.ToUnixTimeMilliseconds()
          hasArt = ($null -ne $p.Thumbnail)
          shuffle = $info.IsShuffleActive
          repeat = $(if ($null -ne $info.AutoRepeatMode) { $info.AutoRepeatMode.ToString().ToLower() } else { $null })
          canSeek = [bool]$c.IsPlaybackPositionEnabled; canShuffle = [bool]$c.IsShuffleEnabled; canRepeat = [bool]$c.IsRepeatEnabled
          canNext = [bool]$c.IsNextEnabled; canPrev = [bool]$c.IsPreviousEnabled
        }
      }
    } catch { }
  }
  $fg = ''
  try { $fg = [Deck.Win]::Foreground() } catch { }
  @{ volume = $vol; mic = $mic; media = $media; fg = $fg } | ConvertTo-Json -Compress -Depth 5
}

function global:DeckMediaCmd([string]$cmd, [double]$arg) {
  if (-not $global:DeckMedia) { return 'nomedia' }
  $s = DeckSession
  if ($null -eq $s) { return 'nosession' }
  $info = $s.GetPlaybackInfo()
  $op = $null
  switch ($cmd) {
    'playpause' { $op = $s.TryTogglePlayPauseAsync() }
    'pause' {
      if ($info.PlaybackStatus.ToString() -ne 'Playing') { return 'ok' }
      $op = $s.TryPauseAsync()
    }
    'next' { $op = $s.TrySkipNextAsync() }
    'prev' { $op = $s.TrySkipPreviousAsync() }
    'stop' { $op = $s.TryStopAsync() }
    'shuffle' { $op = $s.TryChangeShuffleActiveAsync(-not [bool]$info.IsShuffleActive) }
    'repeat' {
      $cur = 0
      if ($null -ne $info.AutoRepeatMode) { $cur = [int]$info.AutoRepeatMode }
      $next = @{ 0 = 2; 2 = 1; 1 = 0 }[$cur]
      $op = $s.TryChangeAutoRepeatModeAsync([Windows.Media.MediaPlaybackAutoRepeatMode]$next)
    }
    'seek' {
      $tl = $s.GetTimelineProperties()
      $op = $s.TryChangePlaybackPositionAsync([long]($tl.StartTime.Ticks + [math]::Max(0, $arg) * 10000000))
    }
    default { return 'refused' }
  }
  if (DeckAwait $op ([bool])) { 'ok' } else { 'refused' }
}

function global:DeckArt {
  if (-not $global:DeckMedia) { return '' }
  $s = DeckSession
  if ($null -eq $s) { return '' }
  $p = DeckAwait ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
  if ($null -eq $p.Thumbnail) { return '' }
  $stream = DeckAwait ($p.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
  $m = [System.IO.WindowsRuntimeStreamExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsStreamForRead' -and $_.GetParameters().Count -eq 1 } | Select-Object -First 1
  $net = $null; $ms = New-Object System.IO.MemoryStream
  try {
    $net = $m.Invoke($null, @($stream))
    $net.CopyTo($ms)
    $bytes = $ms.ToArray()
  } finally {
    if ($net) { $net.Dispose() }
    $ms.Dispose()
  }
  if ($bytes.Length -lt 8) { return '' }
  $type = 'image/jpeg'
  if ($bytes[0] -eq 0x89 -and $bytes[1] -eq 0x50) { $type = 'image/png' }
  elseif ($bytes[0] -eq 0x52 -and $bytes[1] -eq 0x49) { $type = 'image/webp' }
  elseif ($bytes[0] -eq 0x47 -and $bytes[1] -eq 0x49) { $type = 'image/gif' }
  'data:' + $type + ';base64,' + [Convert]::ToBase64String($bytes)
}
'ok'
`;

const CSHARP_ICONS = String.raw`
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;

namespace Deck {
  public static class AppIcons {
    [StructLayout(LayoutKind.Sequential)] struct SIZE { public int cx; public int cy; }
    [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellItemImageFactory { [PreserveSig] int GetImage(SIZE size, int flags, out IntPtr phbm); }
    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    static extern void SHCreateItemFromParsingName(string path, IntPtr pbc, [MarshalAs(UnmanagedType.LPStruct)] Guid riid, [MarshalAs(UnmanagedType.Interface)] out IShellItemImageFactory item);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);
    [DllImport("gdi32.dll")] static extern int GetObject(IntPtr h, int size, ref BITMAP bmp);
    [StructLayout(LayoutKind.Sequential)] struct BITMAP { public int bmType; public int bmWidth; public int bmHeight; public int bmWidthBytes; public ushort bmPlanes; public ushort bmBitsPixel; public IntPtr bmBits; }

    public static byte[] Png(string parsingName, int px) {
      IShellItemImageFactory f;
      SHCreateItemFromParsingName(parsingName, IntPtr.Zero, typeof(IShellItemImageFactory).GUID, out f);
      SIZE s; s.cx = px; s.cy = px;
      IntPtr hbm;
      int hr = f.GetImage(s, 0x4 | 0x1, out hbm);
      if (hr != 0) hr = f.GetImage(s, 0x1, out hbm);
      if (hr != 0) Marshal.ThrowExceptionForHR(hr);
      try {
        BITMAP bm = new BITMAP();
        GetObject(hbm, Marshal.SizeOf(typeof(BITMAP)), ref bm);
        int w = bm.bmWidth, h = Math.Abs(bm.bmHeight);
        if (bm.bmBits == IntPtr.Zero || w <= 0 || h <= 0 || bm.bmBitsPixel != 32) throw new InvalidOperationException("Nieobsługiwany format ikony");
        byte[] all = new byte[w * 4 * h];
        byte[] row = new byte[w * 4];
        for (int y = 0; y < h; y++) {
          int srcY = bm.bmHeight > 0 ? (h - 1 - y) : y;
          Marshal.Copy(new IntPtr(bm.bmBits.ToInt64() + (long)srcY * bm.bmWidthBytes), row, 0, w * 4);
          Buffer.BlockCopy(row, 0, all, y * w * 4, w * 4);
        }
        bool anyAlpha = false;
        for (int i = 3; i < all.Length; i += 4) if (all[i] != 0) { anyAlpha = true; break; }
        for (int i = 0; i < all.Length; i += 4) {
          byte a = anyAlpha ? all[i + 3] : (byte)255;
          if (anyAlpha && a > 0 && a < 255) {
            all[i] = (byte)Math.Min(255, all[i] * 255 / a);
            all[i + 1] = (byte)Math.Min(255, all[i + 1] * 255 / a);
            all[i + 2] = (byte)Math.Min(255, all[i + 2] * 255 / a);
          }
          all[i + 3] = a;
        }
        using (Bitmap dst = new Bitmap(w, h, PixelFormat.Format32bppArgb)) {
          BitmapData d = dst.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
          for (int y = 0; y < h; y++) Marshal.Copy(all, y * w * 4, new IntPtr(d.Scan0.ToInt64() + (long)y * d.Stride), w * 4);
          dst.UnlockBits(d);
          using (MemoryStream ms = new MemoryStream()) { dst.Save(ms, ImageFormat.Png); return ms.ToArray(); }
        }
      } finally { DeleteObject(hbm); }
    }
  }
}
`;

const AUX_INIT = `
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
${CSHARP_ICONS}
'@
Add-Type -TypeDefinition @'
${CSHARP_WIN}
'@
$global:AuxCounters = @{}
function global:AuxRead([string]$cat, [string]$name, [string]$inst) {
  $k = $cat + '|' + $name + '|' + $inst
  if (-not $global:AuxCounters.ContainsKey($k)) {
    try { $c = New-Object Diagnostics.PerformanceCounter($cat, $name, $inst); [void]$c.NextValue(); $global:AuxCounters[$k] = $c } catch { $global:AuxCounters[$k] = $null }
  }
  $c = $global:AuxCounters[$k]
  if ($null -eq $c) { return $null }
  try { [math]::Round($c.NextValue(), 2) } catch { $null }
}

function global:AuxApps {
  $list = $null
  try { $list = Get-StartApps | ForEach-Object { @{ n = [string]$_.Name; id = [string]$_.AppID } } } catch { }
  if ($null -eq $list) {
    $ns = (New-Object -ComObject Shell.Application).NameSpace('shell:AppsFolder')
    $list = foreach ($i in $ns.Items()) { @{ n = [string]$i.Name; id = [string]$i.Path } }
  }
  ConvertTo-Json -InputObject @($list) -Compress
}

function global:AuxIcon([string]$parsing, [int]$px) { [Convert]::ToBase64String([Deck.AppIcons]::Png($parsing, $px)) }

function global:AuxNet {
  $net = @(foreach ($x in [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
    if ($x.OperationalStatus -ne 'Up' -or $x.NetworkInterfaceType -eq 'Loopback' -or $x.NetworkInterfaceType -eq 'Tunnel') { continue }
    try { $st = $x.GetIPStatistics(); @{ n = [string]$x.Name; d = [string]$x.Description; rx = $st.BytesReceived; tx = $st.BytesSent; sp = $x.Speed } } catch { }
  })
  ConvertTo-Json -InputObject $net -Compress -Depth 3
}

function global:AuxStats {
  $lines = New-Object System.Text.StringBuilder
  foreach ($p in [Diagnostics.Process]::GetProcesses()) {
    $cpu = 0
    try { $cpu = $p.TotalProcessorTime.TotalSeconds } catch { }
    [void]$lines.Append($p.Id).Append('|').Append($p.ProcessName).Append('|').Append([math]::Round($cpu, 3).ToString([Globalization.CultureInfo]::InvariantCulture)).Append('|').Append($p.WorkingSet64).Append("\`n")
  }
  $net = @(foreach ($x in [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
    if ($x.OperationalStatus -ne 'Up' -or $x.NetworkInterfaceType -eq 'Loopback' -or $x.NetworkInterfaceType -eq 'Tunnel') { continue }
    try { $st = $x.GetIPStatistics(); @{ n = [string]$x.Name; d = [string]$x.Description; rx = $st.BytesReceived; tx = $st.BytesSent; sp = $x.Speed } } catch { }
  })
  @{
    procs = $lines.ToString(); net = $net
    diskR = AuxRead 'PhysicalDisk' 'Disk Read Bytes/sec' '_Total'
    diskW = AuxRead 'PhysicalDisk' 'Disk Write Bytes/sec' '_Total'
    diskIdle = AuxRead 'PhysicalDisk' '% Idle Time' '_Total'
    cpuPerf = AuxRead 'Processor Information' '% Processor Performance' '_Total'
  } | ConvertTo-Json -Compress -Depth 4
}

function global:AuxDescribe([string[]]$names) {
  $out = @{}
  foreach ($n in $names) {
    $d = ''; $path = ''
    foreach ($p in [Diagnostics.Process]::GetProcessesByName($n)) {
      try { $m = $p.MainModule; $path = [string]$m.FileName; $d = [string]$m.FileVersionInfo.FileDescription; break } catch { }
    }
    $out[$n] = @{ d = $d; p = $path }
  }
  ConvertTo-Json -InputObject $out -Compress
}

function global:AuxVolumes {
  @(Get-CimInstance Win32_LogicalDisk | Where-Object { $_.DriveType -in 2, 3, 4 -and $_.Size -gt 0 } | ForEach-Object {
    @{ id = [string]$_.DeviceID; label = [string]$_.VolumeName; fs = [string]$_.FileSystem; size = [double]$_.Size; free = [double]$_.FreeSpace; type = [int]$_.DriveType }
  }) | ConvertTo-Json -Compress
}

function global:AuxGpuMem {
  $u = 0
  try { foreach ($g in Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory) { $u += [double]$g.DedicatedUsage } } catch { }
  $u
}
'ok'
`;

const INPUT_INIT = `
Add-Type -TypeDefinition @'
${CSHARP_MOUSE}
'@
'ok'
`;

const WORKER_LOOP = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$in = [Console]::In
$out = [Console]::Out
$out.WriteLine('@@DECK@@READY'); $out.Flush()
while ($null -ne ($line = $in.ReadLine())) {
  $i = $line.IndexOf('|')
  if ($i -lt 1) { continue }
  $id = $line.Substring(0, $i)
  try {
    $code = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line.Substring($i + 1)))
    $r = (& ([scriptblock]::Create($code)) | Out-String).Trim()
    $ok = 1
  } catch {
    $r = $_.Exception.Message
    $ok = 0
  }
  $b = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([string]$r))
  $out.WriteLine('@@DECK@@' + $id + '|' + $ok + '|' + $b); $out.Flush()
}
`;

class PSWorker {
  constructor({ log = () => {}, name = tr("Worker PowerShell"), init = WORKER_INIT, lazy = false, idleMs = 180000, probeMedia = true } = {}) {
    this.log = log;
    this.name = name;
    this.initScript = init;
    this.lazy = lazy;
    this.idleMs = idleMs;
    this.probeMedia = probeMedia;
    this.child = null;
    this.ready = false;
    this.failed = false;
    this.failedAt = 0;
    this.pending = new Map();
    this.queue = [];
    this.seq = 0;
    this.buffer = "";
    this.restarts = 0;
    this.media = false;
    this.lastUsed = 0;
    if (lazy) {
      const t = setInterval(() => {
        if (this.ready && !this.pending.size && Date.now() - this.lastUsed > this.idleMs) {
          this.log(tr`${tr(this.name)}: zamknięty po bezczynności`);
          this.stop();
        }
      }, 30000);
      t.unref?.();
    }
  }

  start() {
    if (this.child) return;
    this.stopping = false;
    const encoded = Buffer.from(WORKER_LOOP, "utf16le").toString("base64");
    const child = spawn("powershell.exe", [...PS_ARGS, "-EncodedCommand", encoded], { windowsHide: true });
    this.child = child;
    this.ready = false;
    this.buffer = "";

    child.stdout.on("data", (d) => this.onData(d.toString("utf8")));
    child.stderr.on("data", () => {});
    child.stdin.on("error", () => {});
    child.on("error", (err) => {
      this.log(`${tr(this.name)}: ${err.message}`);
      this.onExit();
    });
    child.on("exit", () => this.onExit());
  }

  onData(chunk) {
    this.buffer += chunk;
    let nl;
    while ((nl = this.buffer.indexOf("\n")) > -1) {
      const line = this.buffer.slice(0, nl).trim();
      this.buffer = this.buffer.slice(nl + 1);
      if (!line.startsWith("@@DECK@@")) continue;
      const body = line.slice(8);
      if (body === "READY") {
        this.init();
        continue;
      }
      const [id, ok, b64] = body.split("|");
      const job = this.pending.get(id);
      if (!job) continue;
      this.pending.delete(id);
      clearTimeout(job.timer);
      const text = Buffer.from(b64 || "", "base64").toString("utf8");
      if (ok === "1") job.resolve(text);
      else job.reject(new Error(cleanPsError(text) || tr("Błąd PowerShella")));
    }
  }

  async init() {
    try {
      await this.send(this.initScript, 60000);
      if (this.probeMedia) this.media = (await this.send("[bool]$global:DeckMedia", 5000)) === "True";
      this.ready = true;
      this.failed = false;
      this.restarts = 0;
      this.retries = 0;
      this.lastUsed = Date.now();
      this.log(this.media ? tr`${tr(this.name)} gotowy (multimedia: tak)` : tr`${tr(this.name)} gotowy`);
      for (const q of this.queue.splice(0)) this.send(q.script, q.timeout).then(q.resolve, q.reject);
    } catch (err) {
      this.log(tr`${tr(this.name)}: inicjalizacja nieudana: ${err.message}`);
      this.failed = true;
      this.failedAt = Date.now();
      this.stop();
      this.retryLater();
    }
  }

  retryLater() {
    if (this.lazy || this.closed || this.retryTimer) return;
    this.retries = (this.retries || 0) + 1;
    const ms = this.retries === 1 ? 30_000 : this.retries === 2 ? 60_000 : 300_000;
    this.log(tr`${tr(this.name)}: kolejna próba za ${Math.round(ms / 1000)} s`);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.closed || this.child) return;
      this.failed = false;
      this.restarts = 0;
      this.start();
    }, ms);
    this.retryTimer.unref?.();
  }

  onExit() {
    const wasReady = this.ready;
    this.child = null;
    this.ready = false;
    for (const job of this.pending.values()) {
      clearTimeout(job.timer);
      job.reject(new Error(tr("Proces PowerShell został zrestartowany")));
    }
    this.pending.clear();
    for (const q of this.queue.splice(0)) q.reject(workerDown(tr("Proces PowerShell niedostępny")));
    if (this.stopping || this.lazy) return;
    if (wasReady && this.restarts < 5) {
      this.restarts += 1;
      setTimeout(() => this.start(), 1000 * this.restarts);
    } else this.retryLater();
  }

  send(script, timeout = WORKER_TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
      if (!this.child) return reject(workerDown(tr("Proces PowerShell niedostępny")));
      const id = String(++this.seq);
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(tr`Przekroczono limit czasu (${Math.round(timeout / 1000)} s)`));
        if (this.child) this.child.kill();
      }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      const payload = Buffer.from(script, "utf8").toString("base64");
      this.child.stdin.write(`${id}|${payload}\n`);
    });
  }

  run(script, timeout = WORKER_TIMEOUT_MS) {
    this.lastUsed = Date.now();
    if (this.ready) return this.send(script, timeout);
    if (this.lazy && !this.child && (!this.failed || Date.now() - this.failedAt > 60000)) {
      this.failed = false;
      this.start();
    }
    if (this.failed || !this.child) return Promise.reject(workerDown(tr("Proces PowerShell niedostępny")));
    return new Promise((resolve, reject) => this.queue.push({ script, timeout, resolve, reject }));
  }

  get busy() {
    return this.pending.size > 0;
  }

  stop() {
    this.stopping = true;
    if (this.child) this.child.kill();
  }

  close() {
    this.closed = true;
    clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.stop();
  }
}

module.exports = { runPS, psq, PSWorker, CSHARP, AUX_INIT, INPUT_INIT, cleanPsError };
