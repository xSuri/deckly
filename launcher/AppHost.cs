using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;
using System.IO.Compression;
using System.IO.Pipes;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;
#if WEBVIEW2
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
#endif

[assembly: TargetFramework(".NETFramework,Version=v4.8", FrameworkDisplayName = ".NET Framework 4.8")]

namespace AppHost
{
    static class J
    {
        static readonly JavaScriptSerializer S = new JavaScriptSerializer { MaxJsonLength = 8 * 1024 * 1024 };

        public static Dictionary<string, object> Parse(string text)
        {
            var d = S.DeserializeObject(text ?? "") as Dictionary<string, object>;
            if (d == null) throw new FormatException("Not a JSON object");
            return d;
        }

        public static string Write(object value) { return S.Serialize(value); }

        public static object Get(IDictionary<string, object> d, string key)
        {
            object v;
            return d != null && d.TryGetValue(key, out v) ? v : null;
        }

        public static string Str(IDictionary<string, object> d, string key, string def = null)
        {
            var s = Get(d, key) as string;
            return s ?? def;
        }

        public static bool? Bool(IDictionary<string, object> d, string key)
        {
            var v = Get(d, key);
            if (v is bool) return (bool)v;
            return null;
        }

        public static long Long(IDictionary<string, object> d, string key, long def)
        {
            var v = Get(d, key);
            if (v is int) return (int)v;
            if (v is long) return (long)v;
            if (v is decimal) return (long)(decimal)v;
            if (v is double) return (long)(double)v;
            return def;
        }

        public static double Num(IDictionary<string, object> d, string key, double def)
        {
            var v = Get(d, key);
            if (v is int) return (int)v;
            if (v is long) return (long)v;
            if (v is decimal) return (double)(decimal)v;
            if (v is double) return (double)v;
            return def;
        }

        public static int Int(IDictionary<string, object> d, string key, int def)
        {
            var v = Long(d, key, def);
            return v > int.MaxValue ? int.MaxValue : v < int.MinValue ? int.MinValue : (int)v;
        }

        public static Dictionary<string, object> Obj(IDictionary<string, object> d, string key)
        {
            return Get(d, key) as Dictionary<string, object>;
        }

        public static object[] Arr(IDictionary<string, object> d, string key)
        {
            var a = Get(d, key);
            if (a is object[]) return (object[])a;
            var list = a as System.Collections.ArrayList;
            return list != null ? list.ToArray() : null;
        }

        public static string[] Strs(IDictionary<string, object> d, string key)
        {
            var a = Arr(d, key);
            return a == null ? null : a.OfType<string>().ToArray();
        }

        public static Dictionary<string, object> Msg(params object[] kv)
        {
            var d = new Dictionary<string, object>();
            for (int i = 0; i + 1 < kv.Length; i += 2) d[(string)kv[i]] = kv[i + 1];
            return d;
        }
    }

    static class T
    {
        public static string Clip(string s, int max)
        {
            if (s == null) return "";
            s = s.Replace("\0", "");
            return s.Length > max ? s.Substring(0, max) : s;
        }

        public static string Quote(string arg)
        {
            if (arg.Length > 0 && arg.IndexOfAny(new[] { ' ', '\t', '"' }) < 0) return arg;
            var sb = new StringBuilder("\"");
            int bs = 0;
            foreach (char c in arg)
            {
                if (c == '\\') { bs++; continue; }
                if (c == '"') { sb.Append('\\', bs * 2 + 1); sb.Append('"'); bs = 0; continue; }
                sb.Append('\\', bs);
                bs = 0;
                sb.Append(c);
            }
            sb.Append('\\', bs * 2);
            sb.Append('"');
            return sb.ToString();
        }
    }

    static class Ver
    {
        static readonly Regex Re = new Regex(@"^\d{1,6}(\.\d{1,6}){1,3}$");

        public static bool Valid(string v) { return v != null && Re.IsMatch(v); }

        public static int Compare(string a, string b)
        {
            var x = a.Split('.').Select(int.Parse).ToArray();
            var y = b.Split('.').Select(int.Parse).ToArray();
            for (int i = 0; i < Math.Max(x.Length, y.Length); i++)
            {
                int p = i < x.Length ? x[i] : 0, q = i < y.Length ? y[i] : 0;
                if (p != q) return p.CompareTo(q);
            }
            return 0;
        }
    }

    static class Log
    {
        const long MaxBytes = 2 * 1024 * 1024;
        static readonly object Gate = new object();
        static readonly Encoding Utf8 = new UTF8Encoding(false);
        public static string FilePath = "";
        static long size;

        public static void Init(string file)
        {
            FilePath = file;
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(file));
                var info = new FileInfo(file);
                size = info.Exists ? info.Length : 0;
                if (size > MaxBytes) Rotate();
            }
            catch { }
        }

        static void Rotate()
        {
            var old = Path.ChangeExtension(FilePath, ".1.log");
            if (File.Exists(old)) File.Delete(old);
            File.Move(FilePath, old);
            size = 0;
        }

        public static void Line(string text) { Append(text); }

        public static void Host(string text) { Append("[program] " + text); }

        static void Append(string text)
        {
            if (string.IsNullOrEmpty(FilePath)) return;
            lock (Gate)
            {
                try
                {
                    var line = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss ") + text + "\r\n";
                    if (size > MaxBytes) Rotate();
                    File.AppendAllText(FilePath, line, Utf8);
                    size += Utf8.GetByteCount(line);
                }
                catch { }
            }
        }
    }

    sealed class Manifest
    {
        public string Id, Name, Icon, Profile, Engine = "webview2", Channel = "", KeyN, KeyE, Version;
        public string FlyArt = "";
        public string[] Command, Args, WatchIgnore, Backup;
        public string[] UninstallArgs = new string[0];
        public bool StablePath;
        public string[] FormerIds = new string[0];
        public readonly Dictionary<string, string> Env = new Dictionary<string, string>();
        public int Width = 1280, Height = 860, StartTimeout = 30, UpdateHours = 6;

        static readonly Regex IdRe = new Regex("^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$");
        static readonly Regex FileRe = new Regex("^[A-Za-z0-9_.-]{1,64}$");
        static readonly Regex EnvRe = new Regex("^[A-Za-z_][A-Za-z0-9_]{0,63}$");

        public static Manifest Load(string file)
        {
            var d = J.Parse(File.ReadAllText(file, Encoding.UTF8));
            var m = new Manifest();
            m.Id = J.Str(d, "id", "");
            if (!IdRe.IsMatch(m.Id)) throw new FormatException(Lang.T("app.json: pole \"id\" może mieć tylko litery, cyfry, kropki i kreski (do 40 znaków)."));
            m.Name = T.Clip(J.Str(d, "name", m.Id), 40);
            m.FormerIds = (J.Strs(d, "formerIds") ?? new string[0]).Where(x => x != null && IdRe.IsMatch(x) && x != m.Id).Distinct().Take(8).ToArray();
            m.Icon = J.Str(d, "icon", "");
            m.Version = Ver.Valid(J.Str(d, "version")) ? J.Str(d, "version") : "";
            var run = J.Obj(d, "run") ?? new Dictionary<string, object>();
            m.Command = J.Strs(run, "command") ?? (J.Str(run, "command") != null ? new[] { J.Str(run, "command") } : new[] { "node.exe" });
            m.Args = J.Strs(run, "args") ?? new string[0];
            m.UninstallArgs = J.Strs(run, "uninstall") ?? new string[0];
            m.StablePath = J.Bool(run, "stablePath") == true;
            var env = J.Obj(run, "env");
            if (env != null)
                foreach (var kv in env)
                    if (kv.Value is string && EnvRe.IsMatch(kv.Key)) m.Env[kv.Key] = (string)kv.Value;
            var win = J.Obj(d, "window") ?? new Dictionary<string, object>();
            m.Profile = J.Str(win, "profile", "okno");
            m.Engine = J.Str(win, "engine", "webview2") == "browser" ? "browser" : "webview2";
            if (!FileRe.IsMatch(m.Profile)) m.Profile = "okno";
            m.Width = Clamp(J.Int(win, "width", 1280), 480, 4000);
            m.Height = Clamp(J.Int(win, "height", 860), 360, 3000);
            m.StartTimeout = Clamp(J.Int(d, "startTimeout", 30), 5, 300);
            m.WatchIgnore = J.Strs(d, "watchIgnore") ?? new[] { "node_modules", ".git" };
            var art = (J.Str(d, "flyArt", "") ?? "").Replace('/', '\\');
            if (art.Split('\\').All(s => FileRe.IsMatch(s) && s != "." && s != "..")) m.FlyArt = art;
            var up = J.Obj(d, "update") ?? new Dictionary<string, object>();
            m.Channel = (J.Str(up, "channel", "") ?? "").Trim();
            var key = J.Obj(up, "publicKey");
            m.KeyN = J.Str(key, "n");
            m.KeyE = J.Str(key, "e");
            m.UpdateHours = Clamp(J.Int(up, "intervalHours", 6), 1, 168);
            m.Backup = (J.Strs(up, "backup") ?? new string[0]).Where(f => FileRe.IsMatch(f)).ToArray();
            return m;
        }

        static int Clamp(int v, int lo, int hi) { return v < lo ? lo : v > hi ? hi : v; }

        public string CloseLabel { get { return Lang.T("Zamknij {0}", Name); } }

        public bool CanUpdate
        {
            get { return Channel.Length > 0 && !string.IsNullOrEmpty(KeyN) && !string.IsNullOrEmpty(KeyE); }
        }
    }

    sealed class InstallState
    {
        public string Version, Previous, Trial;
        public readonly List<string> Bad = new List<string>();
        string file;

        public static InstallState Load(string file)
        {
            var d = J.Parse(File.ReadAllText(file, Encoding.UTF8));
            var s = new InstallState { file = file };
            s.Version = J.Str(d, "version");
            s.Previous = J.Str(d, "previous");
            s.Trial = J.Str(d, "trial");
            var bad = J.Strs(d, "bad");
            if (bad != null) s.Bad.AddRange(bad.Where(Ver.Valid));
            if (!Ver.Valid(s.Version)) throw new FormatException(Lang.T("current.json: brak poprawnej wersji."));
            if (!Ver.Valid(s.Previous)) s.Previous = null;
            if (!Ver.Valid(s.Trial)) s.Trial = null;
            return s;
        }

        public void Save()
        {
            var d = J.Msg("version", Version, "previous", Previous, "trial", Trial, "bad", Bad.ToArray());
            var tmp = file + ".tmp";
            File.WriteAllText(tmp, J.Write(d), new UTF8Encoding(false));
            try
            {
                if (File.Exists(file)) File.Replace(tmp, file, null);
                else File.Move(tmp, file);
            }
            catch
            {
                File.Copy(tmp, file, true);
                File.Delete(tmp);
            }
        }
    }

    sealed class Layout
    {
        public string ExePath, ExeDir, DataDir, AppsDir, Root, Version = "", Mode, LogFile, Key;
        public Manifest M;
        public InstallState State;

        public bool Installed { get { return Mode == "installed"; } }
        public string MutexName { get { return @"Local\AppHost." + Key; } }
        public string PipeName { get { return "AppHost." + Key; } }

        public static Layout Detect(string exePath)
        {
            var L = new Layout { ExePath = exePath, ExeDir = Path.GetDirectoryName(exePath) };
            var devManifest = Path.Combine(L.ExeDir, "app.json");
            var current = Path.Combine(L.ExeDir, "current.json");
            if (File.Exists(devManifest))
            {
                L.Mode = "dev";
                L.Root = L.ExeDir;
                L.M = Manifest.Load(devManifest);
                L.Version = L.M.Version;
            }
            else if (File.Exists(current))
            {
                L.Mode = "installed";
                L.AppsDir = Path.Combine(L.ExeDir, "app");
                L.State = InstallState.Load(current);
                try { L.UseVersion(L.State.Version); }
                catch
                {
                    if (L.State.Previous == null) throw;
                    L.UseVersion(L.State.Previous);
                    L.State.Version = L.State.Previous;
                    L.State.Previous = null;
                    L.State.Trial = null;
                    try { L.State.Save(); } catch { }
                }
            }
            else throw new FileNotFoundException(Lang.T("Obok programu nie ma pliku app.json (aplikacja w folderze) ani current.json (instalacja)."));

            var over = Environment.GetEnvironmentVariable("APPHOST_DATA");
            L.DataFixed = !string.IsNullOrEmpty(over) && Path.IsPathRooted(over);
            L.UseDataDir(L.DataFixed ? Path.GetFullPath(over) : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), L.M.Id));
            L.Key = KeyFor(L.M.Id, L.DataDir);
            return L;
        }

        public bool DataFixed;

        public string Expand(string s)
        {
            return (s ?? "").Replace("{root}", Root).Replace("{data}", DataDir).Replace("{exe}", ExePath);
        }

        public string ResolveCommand()
        {
            foreach (var c in M.Command)
            {
                if (string.IsNullOrEmpty(c)) continue;
                var x = Expand(c);
                try
                {
                    if (Path.IsPathRooted(x) || x.Contains("\\") || x.Contains("/"))
                    {
                        var f = Path.GetFullPath(Path.Combine(Root, x));
                        if (File.Exists(f)) return f;
                        continue;
                    }
                    var dirs = (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';').ToList();
                    dirs.Add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs"));
                    foreach (var raw in dirs)
                    {
                        var dir = raw.Trim().Trim('"');
                        if (dir.Length == 0) continue;
                        try
                        {
                            var f = Path.Combine(dir, x);
                            if (File.Exists(f)) return f;
                            if (!x.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) && File.Exists(f + ".exe")) return f + ".exe";
                        }
                        catch { }
                    }
                }
                catch { }
            }
            return null;
        }


        public void UseDataDir(string dir)
        {
            DataDir = dir;
            LogFile = Path.Combine(dir, "logs", "app.log");
        }

        public static string KeyFor(string id, string dataDir)
        {
            using (var sha = SHA1.Create())
            {
                var sid = WindowsIdentity.GetCurrent().User.Value;
                var h = sha.ComputeHash(Encoding.UTF8.GetBytes(sid + "|" + dataDir.ToLowerInvariant()));
                return id + "." + BitConverter.ToString(h, 0, 8).Replace("-", "").ToLowerInvariant();
            }
        }

        public void UseVersion(string v)
        {
            if (!Ver.Valid(v)) throw new InvalidDataException(Lang.T("Nieprawidłowa wersja"));
            var root = Path.Combine(AppsDir, v);
            var m = Manifest.Load(Path.Combine(root, "app.json"));
            if (M != null && m.Id != M.Id && !m.FormerIds.Contains(M.Id)) throw new InvalidDataException(Lang.T("Wersja {0} należy do innej aplikacji.", v));
            Root = root;
            M = m;
            Version = v;
        }
    }

    static class StableProgram
    {
        public static string For(Layout L, string source)
        {
            if (!L.Installed || !L.M.StablePath || !source.StartsWith(L.Root.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase)) return source;
            var dir = Path.Combine(L.ExeDir, "runtime");
            var target = Path.Combine(dir, Path.GetFileName(source));
            try
            {
                if (Same(source, target)) return target;
                Directory.CreateDirectory(dir);
                foreach (var f in Directory.GetFiles(dir, "*.old")) try { File.Delete(f); } catch { }
                var fresh = target + ".new";
                File.Copy(source, fresh, true);
                if (File.Exists(target)) File.Move(target, target + "." + DateTime.UtcNow.Ticks + ".old");
                File.Move(fresh, target);
                foreach (var f in Directory.GetFiles(dir, "*.old")) try { File.Delete(f); } catch { }
                Log.Host("Copied " + Path.GetFileName(source) + " from version " + L.Version + " to " + dir);
                return target;
            }
            catch (Exception e)
            {
                Log.Host("Running " + Path.GetFileName(source) + " from the version folder: " + e.Message);
                return source;
            }
        }

        static bool Same(string a, string b)
        {
            var x = new FileInfo(a);
            var y = new FileInfo(b);
            return y.Exists && x.Length == y.Length && x.LastWriteTimeUtc == y.LastWriteTimeUtc;
        }
    }

    static class Migration
    {
        public static bool FromFormer(Layout L)
        {
            if (L.DataFixed || L.M.FormerIds.Length == 0) return false;
            if (Directory.Exists(L.DataDir) && Directory.GetDirectories(L.DataDir).Length > 0) return false;
            var root = Path.GetDirectoryName(L.DataDir);
            foreach (var id in L.M.FormerIds)
            {
                var old = Path.Combine(root, id);
                if (!Directory.Exists(old)) continue;
                var stopped = StopFormer(Layout.KeyFor(id, old));
                for (int i = 0; i < 24; i++)
                {
                    try
                    {
                        if (Directory.Exists(L.DataDir))
                        {
                            foreach (var f in Directory.GetFiles(L.DataDir))
                            {
                                var to = Path.Combine(old, Path.GetFileName(f));
                                if (File.Exists(to)) File.Delete(f);
                                else File.Move(f, to);
                            }
                            Directory.Delete(L.DataDir);
                        }
                        Directory.Move(old, L.DataDir);
                        return stopped;
                    }
                    catch (IOException) { Thread.Sleep(500); }
                    catch (UnauthorizedAccessException) { Thread.Sleep(500); }
                }
                L.UseDataDir(old);
                return stopped;
            }
            return false;
        }

        static bool StopFormer(string key)
        {
            Mutex m;
            if (!Mutex.TryOpenExisting(@"Local\AppHost." + key, out m)) return false;
            using (m)
            {
                if (!ControlClient.Send("AppHost." + key, "quit", "")) return false;
                try { if (m.WaitOne(20000)) m.ReleaseMutex(); }
                catch (AbandonedMutexException) { try { m.ReleaseMutex(); } catch { } }
                return true;
            }
        }
    }

    static class Win
    {
        delegate bool EnumProc(IntPtr h, IntPtr l);
        [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
        [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
        [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
        [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
        [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr pid);
        [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
        [DllImport("user32.dll")] static extern bool AttachThreadInput(uint from, uint to, bool attach);
        [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
        [DllImport("uxtheme.dll", EntryPoint = "#135")] static extern int SetPreferredAppMode(int mode);
        [DllImport("uxtheme.dll", EntryPoint = "#136")] static extern void FlushMenuThemes();

        public static List<IntPtr> FindAll(string[] titles)
        {
            var found = new List<IntPtr>();
            var wanted = new HashSet<string>(titles ?? new string[0]);
            EnumProc proc = delegate (IntPtr h, IntPtr l)
            {
                if (!IsWindowVisible(h)) return true;
                var text = new StringBuilder(512);
                GetWindowText(h, text, text.Capacity);
                if (!wanted.Contains(text.ToString())) return true;
                var cls = new StringBuilder(128);
                GetClassName(h, cls, cls.Capacity);
                if (cls.ToString().StartsWith("Chrome_WidgetWin")) found.Add(h);
                return true;
            };
            EnumWindows(proc, IntPtr.Zero);
            GC.KeepAlive(proc);
            return found;
        }

        public static bool Focus(string[] titles)
        {
            var all = FindAll(titles);
            if (all.Count == 0) return false;
            FocusHandle(all[0]);
            return true;
        }

        public static void FocusHandle(IntPtr h)
        {
            if (IsIconic(h)) ShowWindow(h, 9);
            if (GetForegroundWindow() == h) return;
            if (!SetForegroundWindow(h) || GetForegroundWindow() != h)
            {
                uint fg = GetWindowThreadProcessId(GetForegroundWindow(), IntPtr.Zero);
                uint me = GetCurrentThreadId();
                bool attached = fg != 0 && fg != me && AttachThreadInput(me, fg, true);
                BringWindowToTop(h);
                SetForegroundWindow(h);
                if (attached) AttachThreadInput(me, fg, false);
            }
        }

        [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int pid);

        public static void AllowAnyForeground() { try { AllowSetForegroundWindow(-1); } catch { } }

        public static bool IsFront(string[] titles) { return FindAll(titles).Contains(GetForegroundWindow()); }

        public static int Close(string[] titles)
        {
            var all = FindAll(titles);
            foreach (var h in all) PostMessage(h, 0x0010, IntPtr.Zero, IntPtr.Zero);
            return all.Count;
        }

        public static void DarkMenus(bool dark)
        {
            try { SetPreferredAppMode(dark ? 2 : 0); FlushMenuThemes(); } catch { }
        }

        public static bool DarkTheme()
        {
            try
            {
                var v = Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "AppsUseLightTheme", 1);
                return v is int && (int)v == 0;
            }
            catch { return false; }
        }
    }

    static class Job
    {
        [StructLayout(LayoutKind.Sequential)]
        struct Basic
        {
            public long PerProcessUserTimeLimit, PerJobUserTimeLimit;
            public uint LimitFlags;
            public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize;
            public uint ActiveProcessLimit;
            public UIntPtr Affinity;
            public uint PriorityClass, SchedulingClass;
        }

        [StructLayout(LayoutKind.Sequential)]
        struct Io { public ulong A, B, C, D, E, F; }

        [StructLayout(LayoutKind.Sequential)]
        struct Extended
        {
            public Basic Basic;
            public Io Io;
            public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr attrs, string name);
        [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetInformationJobObject(IntPtr job, int cls, ref Extended info, int size);
        [DllImport("kernel32.dll", SetLastError = true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

        static IntPtr handle = IntPtr.Zero;

        public static void Assign(Process p)
        {
            try
            {
                if (handle == IntPtr.Zero)
                {
                    handle = CreateJobObject(IntPtr.Zero, null);
                    var info = new Extended();
                    info.Basic.LimitFlags = 0x2000 | 0x1000;
                    if (!SetInformationJobObject(handle, 9, ref info, Marshal.SizeOf(typeof(Extended))))
                        Log.Host("Job object without limits (error " + Marshal.GetLastWin32Error() + "), the app may outlive the launcher");
                }
                if (!AssignProcessToJobObject(handle, p.Handle))
                    Log.Host("App outside the job object (error " + Marshal.GetLastWin32Error() + "), it may outlive the launcher");
            }
            catch (Exception e) { Log.Host("Job object: " + e.Message); }
        }
    }

    static class Sec
    {
        public static PipeSecurity CurrentUserOnly()
        {
            var ps = new PipeSecurity();
            ps.AddAccessRule(new PipeAccessRule(WindowsIdentity.GetCurrent().User, PipeAccessRights.FullControl, AccessControlType.Allow));
            return ps;
        }

        public static string Token()
        {
            var b = new byte[24];
            using (var r = RandomNumberGenerator.Create()) r.GetBytes(b);
            return BitConverter.ToString(b).Replace("-", "").ToLowerInvariant();
        }
    }

    sealed class AppLink : IDisposable
    {
        readonly NamedPipeServerStream pipe;
        readonly object gate = new object();
        StreamWriter writer;
        volatile bool connected;
        public readonly string Name = "AppHost." + Guid.NewGuid().ToString("N");
        public readonly string Token = Sec.Token();
        public Action<Dictionary<string, object>> OnMessage;

        public AppLink()
        {
            pipe = new NamedPipeServerStream(Name, PipeDirection.InOut, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous, 65536, 65536, Sec.CurrentUserOnly());
            new Thread(Run) { IsBackground = true, Name = "app-link" }.Start();
        }

        public string PipePath { get { return @"\\.\pipe\" + Name; } }
        public bool Connected { get { return connected; } }

        void Run()
        {
            try
            {
                pipe.WaitForConnection();
                var utf8 = new UTF8Encoding(false);
                var reader = new StreamReader(pipe, utf8, false, 4096, true);
                lock (gate) writer = new StreamWriter(pipe, utf8, 4096, true) { AutoFlush = true, NewLine = "\n" };
                Dictionary<string, object> hello = null;
                try { hello = J.Parse(reader.ReadLine()); } catch { }
                if (hello == null || J.Str(hello, "t") != "hello" || J.Str(hello, "token") != Token)
                {
                    Log.Host("An unknown program connected to the pipe, disconnecting it");
                    return;
                }
                connected = true;
                string line;
                while ((line = reader.ReadLine()) != null)
                {
                    if (line.Length == 0 || line.Length > 1024 * 1024) continue;
                    Dictionary<string, object> m;
                    try { m = J.Parse(line); } catch { continue; }
                    var cb = OnMessage;
                    if (cb != null) cb(m);
                }
            }
            catch { }
            finally { connected = false; }
        }

        public void Send(Dictionary<string, object> msg)
        {
            if (!connected) return;
            lock (gate)
            {
                try { if (writer != null) writer.WriteLine(J.Write(msg)); } catch { }
            }
        }

        public void Dispose()
        {
            connected = false;
            try { pipe.Dispose(); } catch { }
        }
    }

    sealed class ControlServer
    {
        readonly string name;
        readonly Action<string, string> onCommand;
        volatile bool stopped;
        NamedPipeServerStream current;

        public ControlServer(string name, Action<string, string> onCommand)
        {
            this.name = name;
            this.onCommand = onCommand;
            new Thread(Loop) { IsBackground = true, Name = "control" }.Start();
        }

        void Loop()
        {
            while (!stopped)
            {
                NamedPipeServerStream p = null;
                try
                {
                    p = new NamedPipeServerStream(name, PipeDirection.InOut, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous, 4096, 4096, Sec.CurrentUserOnly());
                    current = p;
                    p.WaitForConnection();
                    var pipe = p;
                    using (new System.Threading.Timer(_ => { try { pipe.Dispose(); } catch { } }, null, 5000, Timeout.Infinite))
                    {
                        var utf8 = new UTF8Encoding(false);
                        var r = new StreamReader(p, utf8, false, 1024, true);
                        var w = new StreamWriter(p, utf8, 1024, true) { AutoFlush = true, NewLine = "\n" };
                        var d = J.Parse(r.ReadLine());
                        string cmd = J.Str(d, "cmd", ""), arg = T.Clip(J.Str(d, "arg", ""), 200);
                        if (Regex.IsMatch(cmd, "^[a-z-]{1,20}$"))
                        {
                            onCommand(cmd, arg);
                            w.WriteLine("ok");
                        }
                        else w.WriteLine("?");
                        try { p.WaitForPipeDrain(); } catch { }
                    }
                }
                catch { if (!stopped) Thread.Sleep(200); }
                finally { if (p != null) try { p.Dispose(); } catch { } }
            }
        }

        public void Stop()
        {
            stopped = true;
            var p = current;
            if (p != null) try { p.Dispose(); } catch { }
        }
    }

    static class ControlClient
    {
        public static bool Send(string name, string cmd, string arg)
        {
            for (int i = 0; i < 6; i++)
            {
                try
                {
                    using (var c = new NamedPipeClientStream(".", name, PipeDirection.InOut))
                    {
                        c.Connect(1500);
                        var utf8 = new UTF8Encoding(false);
                        var w = new StreamWriter(c, utf8, 1024, true) { AutoFlush = true, NewLine = "\n" };
                        w.WriteLine(J.Write(J.Msg("cmd", cmd, "arg", arg ?? "")));
                        var r = new StreamReader(c, utf8, false, 1024, true);
                        return r.ReadLine() == "ok";
                    }
                }
                catch { Thread.Sleep(400); }
            }
            return false;
        }
    }

    static class Browser
    {
        public static string Find()
        {
            var bases = new[] { Environment.GetEnvironmentVariable("ProgramFiles(x86)"), Environment.GetEnvironmentVariable("ProgramFiles"), Environment.GetEnvironmentVariable("LOCALAPPDATA") };
            var parts = new[] { @"Microsoft\Edge\Application\msedge.exe", @"Google\Chrome\Application\chrome.exe", @"BraveSoftware\Brave-Browser\Application\brave.exe" };
            foreach (var p in parts)
                foreach (var b in bases)
                {
                    if (string.IsNullOrEmpty(b)) continue;
                    var f = Path.Combine(b, p);
                    if (File.Exists(f)) return f;
                }
            return null;
        }
    }

    static class UninstallHook
    {
        public static void Run(Layout L)
        {
            if (L.M.UninstallArgs.Length == 0) return;
            var cmd = L.ResolveCommand();
            if (cmd == null) { Log.Host("Uninstall: the app command was not found"); return; }
            var psi = new ProcessStartInfo(cmd, string.Join(" ", L.M.UninstallArgs.Select(a => T.Quote(L.Expand(a)))))
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                WorkingDirectory = L.Root,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = new UTF8Encoding(false),
                StandardErrorEncoding = new UTF8Encoding(false),
            };
            foreach (var kv in L.M.Env) psi.EnvironmentVariables[kv.Key] = L.Expand(kv.Value);
            psi.EnvironmentVariables["APP_HOST_MODE"] = L.Mode;
            psi.EnvironmentVariables["APP_HOST_DATA"] = L.DataDir;
            psi.EnvironmentVariables["APP_HOST_EXE"] = L.ExePath;
            psi.EnvironmentVariables["APP_HOST_VERSION"] = L.Version;
            try
            {
                using (var p = new Process { StartInfo = psi })
                {
                    p.OutputDataReceived += (s, e) => { if (e.Data != null) Log.Line(e.Data); };
                    p.ErrorDataReceived += (s, e) => { if (e.Data != null) Log.Line(e.Data); };
                    p.Start();
                    p.BeginOutputReadLine();
                    p.BeginErrorReadLine();
                    if (!p.WaitForExit(120000))
                    {
                        try { p.Kill(); } catch { }
                        Log.Host("Uninstall: the app cleanup took too long");
                    }
                }
            }
            catch (Exception e) { Log.Host("Uninstall: " + e.Message); }
        }
    }

    static class Shortcuts
    {
        public static void RemoveFor(string exe)
        {
            var dirs = new[]
            {
                Environment.GetFolderPath(Environment.SpecialFolder.Startup),
                Environment.GetFolderPath(Environment.SpecialFolder.Programs),
                Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
            };
            var t = Type.GetTypeFromProgID("WScript.Shell");
            if (t == null) return;
            object sh = null;
            try
            {
                sh = Activator.CreateInstance(t);
                foreach (var d in dirs)
                {
                    if (string.IsNullOrEmpty(d) || !Directory.Exists(d)) continue;
                    foreach (var f in Directory.GetFiles(d, "*.lnk"))
                    {
                        try
                        {
                            var l = t.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, sh, new object[] { f });
                            var target = (string)l.GetType().InvokeMember("TargetPath", BindingFlags.GetProperty, null, l, null);
                            Marshal.ReleaseComObject(l);
                            if (!string.IsNullOrEmpty(target) && string.Equals(Path.GetFullPath(target), Path.GetFullPath(exe), StringComparison.OrdinalIgnoreCase))
                                File.Delete(f);
                        }
                        catch { }
                    }
                }
            }
            catch { }
            finally { if (sh != null) Marshal.ReleaseComObject(sh); }
        }
    }

    sealed class Options
    {
        public bool Background, Quit, Relaunch, Check, Uninstall;
        public int After;
        public string Show = "", Jump = "";

        public static Options Parse(string[] args)
        {
            var o = new Options();
            foreach (var raw in args)
            {
                var a = raw.Trim();
                var x = a.ToLowerInvariant();
                if (x == "--background" || x == "/background") o.Background = true;
                else if (x == "--quit") o.Quit = true;
                else if (x == "--relaunch") o.Relaunch = true;
                else if (x == "--check-updates") o.Check = true;
                else if (x == "--uninstall") o.Uninstall = true;
                else if (x.StartsWith("--after=")) int.TryParse(x.Substring(8), out o.After);
                else if (x.StartsWith("--show=")) o.Show = a.Substring(7);
                else if (x.StartsWith("--jump=")) o.Jump = T.Clip(x.Substring(7), 40);
            }
            return o;
        }
    }

    sealed class Host : ApplicationContext
    {
        enum Phase { Idle, Starting, Running, Stopping, Failed, Exiting }

        static readonly DateTime Never = DateTime.MinValue;

        readonly Layout L;
        readonly Control ui = new Control();
        readonly NotifyIcon icon = new NotifyIcon();
        readonly TrayMenu menu;
        readonly System.Windows.Forms.Timer tick = new System.Windows.Forms.Timer { Interval = 250 };
        readonly ControlServer control;
        readonly List<DateTime> crashes = new List<DateTime>();

        Phase phase = Phase.Idle;
        Process proc;
        AppLink link;
        string intent = "";
        bool appReady, trial, checking, failNotified;
        string fatal, pendingVersion, pendingShow, baseUrl = "", appTip = "";
        string[] titles;
        object[] appItems = new object[0];
        DateTime startedAt, readyAt, stopDeadline = Never, restartAt = Never, retryAt = Never, focusUntil = Never, lastShow = Never, nextCheck;
        FileSystemWatcher watcher;
        TaskbarGauges gauges, gaugesSide;
        IPanel panel;
        bool? useWebView;
        bool themeDark, oldWindowsClosed;
        List<ThumbBar.Item> thumbItems = new List<ThumbBar.Item>();
        List<JumpList.Item> jumpTasks, jumpGroup;
        Dictionary<string, JumpList.Item> jumpItems;
        string jumpGroupTitle = "", jumpSig = "", pendingJump;

        public Host(Layout layout, Options opts)
        {
            L = layout;
            titles = new[] { L.M.Name };
            TaskbarGauges.ArtDir = () => L.M == null || string.IsNullOrEmpty(L.M.FlyArt) || string.IsNullOrEmpty(L.Root) ? null : Path.Combine(L.Root, L.M.FlyArt);
            var unused = ui.Handle;
            Win.DarkMenus(Win.DarkTheme());
            SetTrayIcon(LoadIcon());
            icon.Text = T.Clip(L.M.Name, 63);
            menu = new TrayMenu(LoadLogo);
            icon.ContextMenuStrip = menu.Strip;
            icon.MouseClick += (s, e) => { if (e.Button == MouseButtons.Left) DefaultAction(); };
            icon.BalloonTipClicked += (s, e) => { if (phase == Phase.Failed) OpenLog(); else ShowWindow("", true); };
            menu.Strip.Opening += (s, e) => { RebuildMenu(); e.Cancel = false; };
            RebuildMenu();
            icon.Visible = true;
            tick.Tick += (s, e) => OnTick();
            tick.Start();
            control = new ControlServer(L.PipeName, (cmd, arg) => Ui(() => OnCommand(cmd, arg)));
            if (!opts.Background && opts.Jump.Length == 0) pendingShow = SafePath(opts.Show);
            if (opts.Jump.Length > 0) pendingJump = opts.Jump;
            themeDark = Win.DarkTheme();
            SystemEvents.UserPreferenceChanged += OnPrefs;
            nextCheck = DateTime.Now.AddMinutes(2);
            RemoveOldExe();
            Log.Host("Start (" + (L.Installed ? "installed, version " + L.Version : "folder " + L.Root) + ")");
            if (L.Installed)
            {
                trial = L.State.Trial != null && L.State.Trial == L.State.Version;
                var newer = PreparedNewer();
                if (newer != null) { SwitchTo(newer); return; }
            }
            StartApp();
        }

        void Ui(Action a)
        {
            try { if (!ui.IsDisposed) ui.BeginInvoke(a); } catch { }
        }

        void SetTrayIcon(Icon next)
        {
            var old = icon.Icon;
            icon.Icon = next;
            if (old != null && old != next) old.Dispose();
        }

        Icon LoadIcon()
        {
            try
            {
                if (!string.IsNullOrEmpty(L.M.Icon))
                {
                    var f = Path.Combine(L.Root, L.M.Icon);
                    if (File.Exists(f)) return new Icon(f, SystemInformation.SmallIconSize);
                }
            }
            catch { }
            try { return Icon.ExtractAssociatedIcon(L.ExePath); } catch { }
            return SystemIcons.Application;
        }

        Image LoadLogo()
        {
            try
            {
                if (!string.IsNullOrEmpty(L.M.Icon))
                {
                    var f = Path.Combine(L.Root, L.M.Icon);
                    if (File.Exists(f)) using (var ic = new Icon(f, 64, 64)) return ic.ToBitmap();
                }
            }
            catch { }
            try { using (var ic = Icon.ExtractAssociatedIcon(L.ExePath)) return ic.ToBitmap(); } catch { }
            return null;
        }

        string Expand(string s) { return L.Expand(s); }

        string ResolveCommand() { return L.ResolveCommand(); }

        void StartApp()
        {
            if (proc != null || phase == Phase.Exiting) return;
            StopWatcher();
            appReady = false;
            fatal = null;
            intent = "";
            var cmd = ResolveCommand();
            if (cmd == null) { Fail(Lang.T("Nie znaleziono programu {0}. Zainstaluj Node.js albo użyj wersji z wbudowanym Node.", L.M.Command.Last())); return; }
            cmd = StableProgram.For(L, cmd);

            var l = new AppLink();
            l.OnMessage = m => Ui(() => { if (link == l) OnMessage(m); });
            var psi = new ProcessStartInfo(cmd, string.Join(" ", L.M.Args.Select(a => T.Quote(Expand(a)))))
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                WorkingDirectory = L.Root,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = new UTF8Encoding(false),
                StandardErrorEncoding = new UTF8Encoding(false),
            };
            foreach (var kv in L.M.Env) psi.EnvironmentVariables[kv.Key] = Expand(kv.Value);
            psi.EnvironmentVariables["APP_HOST_PIPE"] = l.PipePath;
            psi.EnvironmentVariables["APP_HOST_TOKEN"] = l.Token;
            psi.EnvironmentVariables["APP_HOST_MODE"] = L.Mode;
            psi.EnvironmentVariables["APP_HOST_DATA"] = L.DataDir;
            psi.EnvironmentVariables["APP_HOST_EXE"] = L.ExePath;
            psi.EnvironmentVariables["APP_HOST_VERSION"] = L.Version;
            var p = new Process { StartInfo = psi, EnableRaisingEvents = true };
            p.OutputDataReceived += (s, e) => { if (e.Data != null) Log.Line(e.Data); };
            p.ErrorDataReceived += (s, e) => { if (e.Data != null) Log.Line(e.Data); };
            p.Exited += (s, e) => Ui(() => OnExit(p));
            try { p.Start(); }
            catch (Exception e)
            {
                l.Dispose();
                Log.Host("Could not start " + cmd + ": " + e.Message);
                Fail(Lang.T("Nie udało się uruchomić aplikacji."));
                return;
            }
            Job.Assign(p);
            p.BeginOutputReadLine();
            p.BeginErrorReadLine();
            proc = p;
            link = l;
            phase = Phase.Starting;
            startedAt = DateTime.Now;
            SetTip(Lang.T("{0}: uruchamiam", L.M.Name));
            Log.Host("Starting " + Path.GetFileName(cmd) + " " + psi.Arguments + (L.Installed ? " (version " + L.Version + (trial ? ", trial" : "") + ")" : ""));
        }

        void KillApp()
        {
            try { if (proc != null && !proc.HasExited) proc.Kill(); } catch { }
        }

        void BeginStop(string reason)
        {
            if (proc == null) return;
            phase = Phase.Stopping;
            stopDeadline = DateTime.Now.AddSeconds(10);
            if (reason == null) return;
            if (link != null && link.Connected) link.Send(J.Msg("t", "stop", "reason", reason));
            else KillApp();
        }

        void OnExit(Process p)
        {
            if (p != proc) return;
            int code = -1;
            try { code = p.ExitCode; } catch { }
            try { p.Dispose(); } catch { }
            proc = null;
            if (link != null) { link.Dispose(); link = null; }
            stopDeadline = Never;
            bool wasReady = appReady;
            appReady = false;
            var why = intent;
            intent = "";
            Log.Host("The app exited (code " + code + ")");

            if (phase == Phase.Exiting) { Finish(); return; }
            if (why == "relaunch") { Relaunch(); return; }
            if (why == "restart")
            {
                phase = Phase.Idle;
                if (pendingVersion != null && L.Installed) { SwitchTo(pendingVersion); return; }
                StartApp();
                return;
            }
            if (trial) { Rollback(fatal ?? (wasReady ? Lang.T("Aplikacja zamknęła się chwilę po starcie.") : Lang.T("Start się nie udał."))); return; }
            if (!wasReady) { Fail(fatal ?? Lang.T("Start się nie udał.")); return; }

            var now = DateTime.Now;
            crashes.RemoveAll(t => (now - t).TotalMinutes > 5);
            crashes.Add(now);
            if (crashes.Count >= 3) { Fail(Lang.T("Aplikacja kilka razy zamknęła się nieoczekiwanie.")); return; }
            int[] delays = { 1, 3, 10 };
            int wait = delays[Math.Min(crashes.Count - 1, delays.Length - 1)];
            phase = Phase.Idle;
            restartAt = now.AddSeconds(wait);
            SetTip(Lang.T("{0}: uruchamiam ponownie", L.M.Name));
            Log.Host("Unexpected exit, restarting in " + wait + " s");
        }

        void Fail(string text)
        {
            phase = Phase.Failed;
            restartAt = Never;
            if (pendingVersion != null && L.Installed)
            {
                Log.Host("Not running: " + text + " Trying the waiting version " + pendingVersion);
                SwitchTo(pendingVersion);
                return;
            }
            var soon = DateTime.Now.AddMinutes(1);
            if (nextCheck > soon) nextCheck = soon;
            SetTip(Lang.T("{0} nie działa", L.M.Name));
            Log.Host("Not running: " + text);
            if (!failNotified)
            {
                failNotified = true;
                Notify(Lang.T("{0} nie działa", L.M.Name), text + " " + Lang.T("Kliknij ikonę, aby spróbować ponownie.") + (L.Installed ? "" : " " + Lang.T("Spróbuję też sam po zapisaniu poprawki w plikach.")));
            }
            if (!L.Installed) StartWatcher();
        }

        void Retry()
        {
            failNotified = false;
            crashes.Clear();
            retryAt = Never;
            restartAt = Never;
            if (proc == null) { phase = Phase.Idle; StartApp(); }
        }

        void Restart()
        {
            if (proc == null) { Retry(); return; }
            intent = "restart";
            BeginStop("restart");
        }

        void BeginQuit()
        {
            if (phase == Phase.Exiting) return;
            phase = Phase.Exiting;
            try { Win.Close(titles); } catch { }
            ClosePanel();
            if (proc == null) { Finish(); return; }
            intent = "quit";
            stopDeadline = DateTime.Now.AddSeconds(8);
            if (link != null && link.Connected) link.Send(J.Msg("t", "stop", "reason", "quit"));
            else KillApp();
        }

        void Relaunch()
        {
            try
            {
                var args = "--after=" + Process.GetCurrentProcess().Id + " --background";
                Process.Start(new ProcessStartInfo(L.ExePath, args) { UseShellExecute = false });
            }
            catch (Exception e) { Log.Host("Could not start the new launcher: " + e.Message); }
            phase = Phase.Exiting;
            Finish();
        }

        void OnGauges(Dictionary<string, object> m)
        {
            var arr = J.Arr(m, "items");
            var list = arr == null ? new Gauge[0] : arr.Take(4).Select(o => Gauge.From(o as Dictionary<string, object>)).Where(g => g != null).ToArray();
            bool side = J.Str(m, "slot", "") == "side";
            if (side) list = list.Take(2).ToArray();
            var cur = side ? gaugesSide : gauges;
            if (list.Length == 0)
            {
                if (cur != null) cur.Dispose();
                if (side) gaugesSide = null; else gauges = null;
                return;
            }
            if (cur == null)
            {
                cur = side
                    ? new TaskbarGauges(p => Ui(() => ShowWindow(p, true)), () => Ui(ShowTrayMenu), () => { var g = gauges; return g == null ? 0 : g.Taken; }, on => { var l = link; if (l != null) l.Send(J.Msg("t", "peek", "on", on, "slot", "side")); }, FlyAct)
                    : new TaskbarGauges(p => Ui(() => ShowWindow(p, true)), () => Ui(ShowTrayMenu), null, on => { var l = link; if (l != null) l.Send(J.Msg("t", "peek", "on", on)); }, FlyAct);
                if (side) gaugesSide = cur; else gauges = cur;
            }
            cur.Update(list, SafePath(J.Str(m, "open", "")), GaugeLook.From(J.Obj(m, "look")), FlyDetail.From(J.Obj(m, "detail")), side ? GaugeSwap.From(J.Obj(m, "swap")) : null);
        }

        void FlyAct(string id)
        {
            var l = link;
            if (l != null && id != null && (id.StartsWith("fly:") || id.StartsWith("agent:")) && JumpList.IdRe.IsMatch(id)) l.Send(J.Msg("t", "click", "id", id, "checked", null));
        }

        void ShowTrayMenu()
        {
            try
            {
                var show = typeof(NotifyIcon).GetMethod("ShowContextMenu", BindingFlags.NonPublic | BindingFlags.Instance);
                if (show != null) show.Invoke(icon, null);
            }
            catch { }
        }

        void Finish()
        {
            if (gauges != null) { gauges.Dispose(); gauges = null; }
            if (gaugesSide != null) { gaugesSide.Dispose(); gaugesSide = null; }
            ClosePanel();
            SystemEvents.UserPreferenceChanged -= OnPrefs;
            tick.Stop();
            StopWatcher();
            try { control.Stop(); } catch { }
            icon.Visible = false;
            icon.Dispose();
            Log.Host("Stopped");
            ExitThread();
        }

        void OnMessage(Dictionary<string, object> m)
        {
            switch (J.Str(m, "t", ""))
            {
                case "ready":
                    ApplyWindow(m);
                    appReady = true;
                    readyAt = DateTime.Now;
                    failNotified = false;
                    if (phase == Phase.Starting) phase = Phase.Running;
                    SetTip(appTip.Length > 0 ? appTip : L.M.Name);
                    Log.Host("App ready" + (baseUrl.Length > 0 ? " (" + baseUrl + ")" : ""));
                    if (pendingVersion != null && link != null) link.Send(J.Msg("t", "update", "version", pendingVersion));
                    if (pendingShow != null)
                    {
                        var path = pendingShow;
                        pendingShow = null;
                        ShowWindow(path, true);
                    }
                    break;
                case "window":
                    ApplyWindow(m);
                    break;
                case "lang":
                    Lang.Choose(J.Str(m, "lang", ""));
                    break;
                case "menu":
                    var items = J.Arr(m, "items");
                    if (items != null) appItems = items.Take(30).ToArray();
                    break;
                case "tip":
                    appTip = T.Clip(J.Str(m, "text", ""), 63);
                    if (appReady) SetTip(appTip.Length > 0 ? appTip : L.M.Name);
                    break;
                case "notify":
                    Notify(J.Str(m, "title", L.M.Name), J.Str(m, "text", ""));
                    break;
                case "show":
                    ShowWindow(J.Str(m, "path", ""), true);
                    break;
                case "restart":
                    intent = "restart";
                    BeginStop(null);
                    break;
                case "quit":
                    BeginQuit();
                    break;
                case "fatal":
                    fatal = T.Clip(J.Str(m, "text", ""), 240);
                    break;
                case "gauges":
                    OnGauges(m);
                    break;
                case "thumbs":
                    OnThumbs(m);
                    break;
                case "jumplist":
                    OnJumpList(m);
                    break;
            }
        }

        void OnCommand(string cmd, string arg)
        {
            switch (cmd)
            {
                case "show": ShowWindow(arg, true); break;
                case "quit": BeginQuit(); break;
                case "restart": Restart(); break;
                case "check": CheckUpdates(true); break;
                case "jump": Jump(arg); break;
                case "relaunch":
                    if (proc == null) Relaunch();
                    else { intent = "relaunch"; BeginStop("restart"); }
                    break;
            }
        }

        void SetTip(string text) { try { icon.Text = T.Clip(text, 63); } catch { } }

        void Notify(string title, string text)
        {
            title = T.Clip(title, 63);
            text = T.Clip(text, 255);
            if (text.Length == 0) text = " ";
            try { icon.ShowBalloonTip(10000, title, text, ToolTipIcon.None); } catch { }
        }

        void OpenLog()
        {
            try { Process.Start(new ProcessStartInfo("notepad.exe", T.Quote(Log.FilePath)) { UseShellExecute = false }); } catch { }
        }

        void RebuildMenu()
        {
            menu.Clear();
            string title, status;
            HeaderText(out title, out status);
            if (phase == Phase.Failed)
            {
                menu.Header(title, Lang.T("Nie działa. Szczegóły są w dzienniku"), menu.Bad);
                TrayMenu.Default(menu.Item(Lang.T("Spróbuj ponownie"), "refresh", Retry));
                if (L.Installed && L.M.CanUpdate) menu.Item(checking ? Lang.T("Sprawdzam aktualizacje…") : Lang.T("Sprawdź aktualizacje"), "update", () => CheckUpdates(true)).Enabled = !checking;
                menu.Item(Lang.T("Pokaż dziennik"), "log", OpenLog);
                menu.Sep();
                menu.Item(L.M.CloseLabel, "close", BeginQuit);
                menu.Done();
                return;
            }
            if (!appReady)
            {
                menu.Header(title, phase == Phase.Exiting ? Lang.T("Zamykam…") : Lang.T("Uruchamiam…"), menu.Warn);
                menu.Item(L.M.CloseLabel, "close", BeginQuit);
                menu.Done();
                return;
            }
            menu.Header(title, status, menu.Ok);
            foreach (var o in appItems)
            {
                if (o is string) { if ((string)o == "-") menu.Sep(); continue; }
                var d = o as Dictionary<string, object>;
                if (d == null) continue;
                var section = T.Clip(J.Str(d, "section", ""), 30);
                if (section.Length > 0) { menu.Section(section); continue; }
                var text = T.Clip(J.Str(d, "text", ""), 80);
                if (text.Length == 0) continue;
                var item = d;
                var mi = menu.Make(text, J.Str(d, "icon"), J.Str(d, "hint"));
                if (J.Get(d, "items") != null)
                {
                    if (!AddChildren(mi, J.Arr(d, "items"))) continue;
                    if (J.Bool(d, "enabled") == false) mi.Enabled = false;
                    menu.Sub(mi);
                    menu.Add(mi);
                    continue;
                }
                mi.Click += (s, e) => Activate(item, (ToolStripMenuItem)s);
                if (J.Bool(d, "default") == true) TrayMenu.Default(mi);
                var chk = J.Bool(d, "checked");
                if (chk.HasValue) TrayMenu.Toggle(mi, chk.Value);
                if (J.Bool(d, "enabled") == false) mi.Enabled = false;
                menu.Add(mi);
            }
            menu.Sep();
            if (L.Installed && L.M.CanUpdate) menu.Item(checking ? Lang.T("Sprawdzam aktualizacje…") : Lang.T("Sprawdź aktualizacje"), "update", () => CheckUpdates(true)).Enabled = !checking;
            menu.Item(Lang.T("Uruchom ponownie"), "refresh", Restart);
            menu.Item(L.M.CloseLabel, "close", BeginQuit);
            menu.Done();
        }

        void HeaderText(out string title, out string status)
        {
            title = L.M.Name;
            status = Lang.T("Działa");
            if (appTip.Length == 0) return;
            var lines = appTip.Split(new[] { '\n' }, StringSplitOptions.RemoveEmptyEntries);
            if (lines.Length == 0) return;
            var head = lines[0].Split(new[] { " · " }, StringSplitOptions.None)[0].Trim();
            if (head.Length > 0) title = T.Clip(head, 40);
            if (lines.Length > 1 && lines[1].Trim().Length > 0) status = T.Clip(lines[1].Trim(), 60);
        }

        bool AddChildren(ToolStripMenuItem parent, object[] items)
        {
            if (items == null) return false;
            foreach (var o in items.Take(20))
            {
                if (o is string)
                {
                    if ((string)o == "-") menu.Sep(parent.DropDownItems);
                    continue;
                }
                var d = o as Dictionary<string, object>;
                if (d == null) continue;
                var text = T.Clip(J.Str(d, "text", ""), 80);
                if (text.Length == 0) continue;
                var id = T.Clip(J.Str(d, "id", ""), 40);
                var child = menu.Make(text, J.Str(d, "icon"), null);
                child.Click += (s, e) => { if (link != null) link.Send(J.Msg("t", "click", "id", id, "checked", null)); };
                if (J.Bool(d, "enabled") == false) child.Enabled = false;
                parent.DropDownItems.Add(child);
            }
            while (parent.DropDownItems.Count > 0 && parent.DropDownItems[parent.DropDownItems.Count - 1] is ToolStripSeparator)
                parent.DropDownItems.RemoveAt(parent.DropDownItems.Count - 1);
            return parent.DropDownItems.Count > 0;
        }

        void Activate(Dictionary<string, object> item, ToolStripMenuItem mi)
        {
            var win = J.Str(item, "window");
            if (win != null) { ShowWindow(win, mi != null); return; }
            var copy = J.Str(item, "copy");
            if (copy != null)
            {
                if (copy.Length > 0) try { Clipboard.SetText(copy); } catch { }
                return;
            }
            var chk = J.Bool(item, "checked");
            object state = null;
            if (mi != null && chk.HasValue) { mi.Checked = !mi.Checked; state = mi.Checked; }
            if (link != null) link.Send(J.Msg("t", "click", "id", T.Clip(J.Str(item, "id", ""), 40), "checked", state));
        }

        void DefaultAction()
        {
            if (phase == Phase.Failed) { Retry(); return; }
            var def = appItems.OfType<Dictionary<string, object>>().FirstOrDefault(d => J.Bool(d, "default") == true);
            if (def != null) Activate(def, null);
            else ShowWindow("", false);
        }

        void ApplyWindow(Dictionary<string, object> m)
        {
            var url = J.Str(m, "url");
            if (url != null && LocalUrl(url)) baseUrl = url;
            var t = J.Strs(m, "titles");
            if (t != null)
            {
                var list = t.Where(x => x.Length > 0 && x.Length <= 120).Take(5).ToArray();
                if (list.Length > 0) titles = list;
            }
        }

        static bool LocalUrl(string url)
        {
            Uri u;
            if (!Uri.TryCreate(url, UriKind.Absolute, out u)) return false;
            if (u.Scheme != "http" && u.Scheme != "https") return false;
            return u.Host == "localhost" || u.Host == "127.0.0.1" || u.Host == "[::1]";
        }

        static string SafePath(string p)
        {
            if (string.IsNullOrEmpty(p)) return "";
            if (p.Length > 200 || (p[0] != '?' && p[0] != '#') || p.Any(c => char.IsWhiteSpace(c) || c == '"')) return "";
            return p;
        }

        void ShowWindow(string path, bool force)
        {
            path = SafePath(path);
            if (!appReady || baseUrl.Length == 0)
            {
                pendingShow = path;
                if (phase == Phase.Failed) Retry();
                return;
            }
            var now = DateTime.Now;
            if (!force && (now - lastShow).TotalMilliseconds < 1500) return;
            lastShow = now;
            if (ShowPanel(path)) return;
            if (Win.Focus(titles))
            {
                if (path.Length > 0 && link != null) link.Send(J.Msg("t", "opened", "path", path, "existing", true));
                return;
            }
            var url = baseUrl + path;
            var browser = Browser.Find();
            try
            {
                if (browser != null)
                {
                    var profile = Path.Combine(L.DataDir, L.M.Profile);
                    var args = new[] { "--app=" + url, "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check", "--window-size=" + L.M.Width + "," + L.M.Height };
                    Process.Start(new ProcessStartInfo(browser, string.Join(" ", args.Select(T.Quote))) { UseShellExecute = false });
                    focusUntil = now.AddSeconds(8);
                }
                else Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
            }
            catch (Exception e) { Log.Host("Could not open the window: " + e.Message); }
        }

        bool UseWebView()
        {
#if WEBVIEW2
            if (!useWebView.HasValue)
                useWebView = L.M.Engine != "browser" && Environment.GetEnvironmentVariable("APPHOST_WINDOW") != "browser" && PanelFactory.Available();
            return useWebView.Value;
#else
            return false;
#endif
        }

        bool ShowPanel(string path)
        {
#if WEBVIEW2
            if (!UseWebView()) return false;
            try
            {
                if (panel == null || panel.Released)
                {
                    if (!oldWindowsClosed) { oldWindowsClosed = true; try { Win.Close(titles); } catch { } }
                    panel = PanelFactory.Create(L, LoadWindowIcon(), baseUrl, id => Ui(() => OnThumb(id)), url => Ui(() => PanelFailed(url)));
                    panel.SetThumbs(thumbItems);
                    panel.Open(baseUrl + path);
                }
                else
                {
                    panel.Open(null);
                    if (path.Length > 0 && link != null) link.Send(J.Msg("t", "opened", "path", path, "existing", true));
                }
                return true;
            }
            catch (Exception e)
            {
                Log.Host("WebView2 window: " + e.Message);
                useWebView = false;
                panel = null;
                return false;
            }
#else
            return false;
#endif
        }

        void PanelFailed(string url)
        {
            useWebView = false;
            panel = null;
            var path = url != null && url.StartsWith(baseUrl) ? url.Substring(baseUrl.Length) : "";
            lastShow = Never;
            ShowWindow(path, true);
        }

        void ClosePanel()
        {
            if (panel == null) return;
            try { panel.Shutdown(); } catch { }
            panel = null;
        }

        Icon LoadWindowIcon()
        {
            try
            {
                if (!string.IsNullOrEmpty(L.M.Icon))
                {
                    var f = Path.Combine(L.Root, L.M.Icon);
                    if (File.Exists(f)) return new Icon(f, SystemInformation.IconSize);
                }
            }
            catch { }
            try { return Icon.ExtractAssociatedIcon(L.ExePath); } catch { }
            return SystemIcons.Application;
        }

        void OnThumb(string id)
        {
            if (link != null && thumbItems.Any(t => t.Id == id && t.Enabled)) link.Send(J.Msg("t", "click", "id", id, "checked", null));
        }

        void OnThumbs(Dictionary<string, object> m)
        {
            var list = new List<ThumbBar.Item>();
            var arr = J.Arr(m, "items");
            if (arr != null)
                foreach (var o in arr.Take(ThumbBar.Slots))
                {
                    var d = o as Dictionary<string, object>;
                    if (d == null) continue;
                    var id = J.Str(d, "id", "");
                    if (!JumpList.IdRe.IsMatch(id)) continue;
                    list.Add(new ThumbBar.Item { Id = id, Icon = J.Str(d, "icon"), Tip = T.Clip(J.Str(d, "tip", ""), 120), Enabled = J.Bool(d, "enabled") != false });
                }
            thumbItems = list;
            if (panel != null && !panel.Released) panel.SetThumbs(list);
        }

        void OnJumpList(Dictionary<string, object> m)
        {
            jumpTasks = JumpItems(J.Arr(m, "tasks"), 8);
            var group = J.Obj(m, "group");
            jumpGroupTitle = group != null ? T.Clip(J.Str(group, "title", ""), 40) : "";
            jumpGroup = group != null ? JumpItems(J.Arr(group, "items"), 10) : new List<JumpList.Item>();
            jumpItems = new Dictionary<string, JumpList.Item>();
            foreach (var it in jumpTasks.Concat(jumpGroup))
                if (!jumpItems.ContainsKey(it.Id)) jumpItems[it.Id] = it;
            ApplyJump();
            if (pendingJump != null)
            {
                var id = pendingJump;
                pendingJump = null;
                Jump(id);
            }
        }

        static List<JumpList.Item> JumpItems(object[] arr, int max)
        {
            var list = new List<JumpList.Item>();
            if (arr == null) return list;
            foreach (var o in arr.Take(max))
            {
                var d = o as Dictionary<string, object>;
                if (d == null) continue;
                var id = J.Str(d, "id", "");
                var title = T.Clip(J.Str(d, "title", ""), 60);
                if (!JumpList.IdRe.IsMatch(id) || title.Length == 0) continue;
                var win = J.Str(d, "window");
                list.Add(new JumpList.Item { Id = id, Title = title, Desc = T.Clip(J.Str(d, "desc", ""), 120), Icon = J.Str(d, "icon"), Window = win == null ? null : SafePath(win) });
            }
            return list;
        }

        void ApplyJump()
        {
            if (jumpTasks == null) return;
            var dark = Win.DarkTheme();
            var sig = string.Join("|", jumpTasks.Concat(jumpGroup).Select(i => i.Id + ":" + i.Title + ":" + i.Desc + ":" + i.Icon)) + "|" + jumpGroupTitle + "|" + dark;
            if (sig == jumpSig) return;
            jumpSig = sig;
            try { JumpList.Apply(L.ExePath, jumpTasks, jumpGroupTitle, jumpGroup, Path.Combine(L.DataDir, "ikony"), dark); }
            catch (Exception e) { Log.Host("Jump list: " + e.Message); }
        }

        void Jump(string id)
        {
            if (string.IsNullOrEmpty(id) || !JumpList.IdRe.IsMatch(id)) return;
            if (jumpItems == null || !appReady)
            {
                pendingJump = id;
                if (phase == Phase.Failed) Retry();
                return;
            }
            JumpList.Item it;
            if (!jumpItems.TryGetValue(id, out it)) return;
            if (it.Window != null) ShowWindow(it.Window, true);
            else if (link != null) link.Send(J.Msg("t", "click", "id", id, "checked", null));
        }

        void OnPrefs(object sender, UserPreferenceChangedEventArgs e)
        {
            if (e.Category != UserPreferenceCategory.General) return;
            Ui(() =>
            {
                var dark = Win.DarkTheme();
                if (dark == themeDark) return;
                themeDark = dark;
                Win.DarkMenus(dark);
                if (panel != null && !panel.Released) panel.ThemeChanged();
                ApplyJump();
            });
        }

        void OnTick()
        {
            var now = DateTime.Now;
            if (proc != null)
            {
                if (phase == Phase.Starting && !appReady && (now - startedAt).TotalSeconds > L.M.StartTimeout)
                {
                    if (fatal == null) fatal = Lang.T("Aplikacja nie odpowiedziała w ciągu {0} s.", L.M.StartTimeout);
                    Log.Host("No answer within " + L.M.StartTimeout + " s");
                    startedAt = now;
                    KillApp();
                }
                if (stopDeadline != Never && now > stopDeadline)
                {
                    stopDeadline = Never;
                    Log.Host("The app did not close by itself, stopping it");
                    KillApp();
                }
                if (trial && appReady && phase == Phase.Running && (now - readyAt).TotalSeconds >= 20) CommitTrial();
            }
            if (restartAt != Never && now >= restartAt) { restartAt = Never; StartApp(); }
            if (retryAt != Never && now >= retryAt)
            {
                retryAt = Never;
                if (phase == Phase.Failed) { Log.Host("Files changed, trying again"); Retry(); }
            }
            if (focusUntil != Never)
            {
                if (now > focusUntil || Win.IsFront(titles)) focusUntil = Never;
                else Win.Focus(titles);
            }
            if (L.Installed && L.M.CanUpdate && (phase == Phase.Running || phase == Phase.Failed) && now >= nextCheck) CheckUpdates(false);
        }

        void StartWatcher()
        {
            if (watcher != null) return;
            try
            {
                watcher = new FileSystemWatcher(L.Root) { IncludeSubdirectories = true, NotifyFilter = NotifyFilters.FileName | NotifyFilters.LastWrite | NotifyFilters.Size };
                FileSystemEventHandler h = (s, e) =>
                {
                    if (Ignored(e.FullPath)) return;
                    Ui(() => { if (phase == Phase.Failed) retryAt = DateTime.Now.AddSeconds(2.5); });
                };
                watcher.Changed += h;
                watcher.Created += h;
                watcher.Deleted += h;
                watcher.Renamed += (s, e) => h(s, e);
                watcher.EnableRaisingEvents = true;
            }
            catch { watcher = null; }
        }

        void StopWatcher()
        {
            if (watcher == null) return;
            try { watcher.Dispose(); } catch { }
            watcher = null;
        }

        bool Ignored(string full)
        {
            var rel = full.Length > L.Root.Length ? full.Substring(L.Root.Length).TrimStart('\\') : "";
            var first = rel.Split('\\')[0];
            if (first.EndsWith(".log", StringComparison.OrdinalIgnoreCase) || first.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) return true;
            return L.M.WatchIgnore.Any(x => string.Equals(x, first, StringComparison.OrdinalIgnoreCase));
        }

        void CheckUpdates(bool manual)
        {
            if (checking || !L.Installed || !L.M.CanUpdate) return;
            checking = true;
            nextCheck = DateTime.Now.AddHours(L.M.UpdateHours);
            var layout = L;
            var state = L.State;
            ThreadPool.QueueUserWorkItem(_ =>
            {
                string message = null, ready = null;
                try { ready = Updates.Prepare(layout, state, out message); }
                catch (Exception e)
                {
                    message = Lang.T("Nie udało się sprawdzić aktualizacji.") + " " + Updates.Human(e);
                    Log.Host("Updates: " + e.Message);
                }
                Ui(() =>
                {
                    checking = false;
                    if (ready != null) OnUpdateReady(ready, manual);
                    else if (message != null)
                    {
                        Log.Host("Updates: " + message);
                        if (manual) Notify(L.M.Name, message);
                    }
                });
            });
        }

        void OnUpdateReady(string v, bool manual)
        {
            if (pendingVersion == v) return;
            pendingVersion = v;
            Log.Host("Version " + v + " is waiting for the button in the panel or the next start");
            if (manual) Notify(L.M.Name, Lang.T("Pobrano wersję {0}. Zainstalujesz ją przyciskiem w panelu albo zrobi to następne uruchomienie.", v));
            if (proc != null && appReady && link != null) link.Send(J.Msg("t", "update", "version", v));
            else if (proc == null && (phase == Phase.Idle || phase == Phase.Failed)) SwitchTo(v);
        }

        string PreparedNewer()
        {
            try
            {
                return Directory.GetDirectories(L.AppsDir).Select(Path.GetFileName)
                    .Where(v => Ver.Valid(v) && !L.State.Bad.Contains(v) && Ver.Compare(v, L.Version) > 0 && File.Exists(Path.Combine(L.AppsDir, v, ".complete")))
                    .OrderByDescending(v => v, Comparer<string>.Create(Ver.Compare))
                    .FirstOrDefault();
            }
            catch { return null; }
        }

        void SwitchTo(string v)
        {
            var st = L.State;
            var from = L.Version;
            var previous = st.Previous;
            var broken = false;
            pendingVersion = null;
            try
            {
                BackupData(from);
                try { L.UseVersion(v); }
                catch (Exception e) { broken = !DiskTrouble(e); throw; }
                st.Previous = from;
                st.Version = v;
                st.Trial = v;
                st.Save();
                trial = true;
                Log.Host("Switching to version " + v + " (previous " + from + ")");
            }
            catch (Exception e)
            {
                Log.Host("Could not switch to version " + v + ": " + e.Message + (broken ? "" : " It will be tried again later."));
                if (broken && !st.Bad.Contains(v)) st.Bad.Add(v);
                try { L.UseVersion(from); st.Version = from; st.Previous = previous; st.Trial = null; st.Save(); } catch { }
            }
            SetTrayIcon(LoadIcon());
            phase = Phase.Idle;
            StartApp();
        }

        static bool DiskTrouble(Exception e)
        {
            if (e is FileNotFoundException || e is DirectoryNotFoundException) return false;
            return e is IOException || e is UnauthorizedAccessException;
        }

        void CommitTrial()
        {
            trial = false;
            L.State.Trial = null;
            try { L.State.Save(); } catch (Exception e) { Log.Host("Could not save current.json: " + e.Message); }
            Log.Host("Version " + L.Version + " works");
            Notify(L.M.Name, Lang.T("Zaktualizowano do wersji {0}.", L.Version));
            CleanupVersions();
            SelfUpdate();
        }

        void Rollback(string why)
        {
            trial = false;
            var st = L.State;
            var bad = L.Version;
            var back = st.Previous;
            Log.Host("Version " + bad + " does not work: " + why);
            if (!st.Bad.Contains(bad)) st.Bad.Add(bad);
            if (back == null || !Directory.Exists(Path.Combine(L.AppsDir, back)))
            {
                st.Trial = null;
                try { st.Save(); } catch { }
                Fail(why);
                return;
            }
            try
            {
                L.UseVersion(back);
                st.Version = back;
                st.Previous = null;
                st.Trial = null;
                st.Save();
                RestoreData(back);
            }
            catch (Exception e)
            {
                Log.Host("Could not go back to version " + back + ": " + e.Message);
                Fail(why);
                return;
            }
            SetTrayIcon(LoadIcon());
            Notify(L.M.Name, Lang.T("Nowa wersja {0} nie uruchomiła się. Przywrócono wersję {1}.", bad, back));
            try { Directory.Delete(Path.Combine(L.AppsDir, bad), true); } catch { }
            phase = Phase.Idle;
            StartApp();
        }

        void BackupData(string version)
        {
            if (string.IsNullOrEmpty(version) || L.M.Backup.Length == 0) return;
            var dir = Path.Combine(L.DataDir, "backup", version);
            Directory.CreateDirectory(dir);
            foreach (var f in L.M.Backup)
            {
                var src = Path.Combine(L.DataDir, f);
                if (File.Exists(src)) File.Copy(src, Path.Combine(dir, f), true);
            }
        }

        void RestoreData(string version)
        {
            var dir = Path.Combine(L.DataDir, "backup", version);
            foreach (var f in L.M.Backup)
            {
                var src = Path.Combine(dir, f);
                if (!File.Exists(src)) continue;
                try { File.Copy(src, Path.Combine(L.DataDir, f), true); }
                catch (Exception e) { Log.Host("Could not restore " + f + ": " + e.Message); }
            }
        }

        void CleanupVersions()
        {
            try
            {
                foreach (var d in Directory.GetDirectories(L.AppsDir))
                {
                    var v = Path.GetFileName(d);
                    if (v == L.Version || v == L.State.Previous) continue;
                    try { Directory.Delete(d, true); } catch { }
                }
            }
            catch { }
        }

        void SelfUpdate()
        {
            var candidate = Path.Combine(L.Root, Path.GetFileName(L.ExePath));
            var old = Path.ChangeExtension(L.ExePath, ".old.exe");
            try
            {
                if (!File.Exists(candidate) || Updates.Sha256(candidate) == Updates.Sha256(L.ExePath)) return;
                if (File.Exists(old)) File.Delete(old);
                File.Move(L.ExePath, old);
                try { File.Copy(candidate, L.ExePath); }
                catch { File.Move(old, L.ExePath); throw; }
                Log.Host("The new launcher will be used from the next start");
            }
            catch (Exception e) { Log.Host("Could not replace the launcher: " + e.Message); }
        }

        void RemoveOldExe()
        {
            try
            {
                var old = Path.ChangeExtension(L.ExePath, ".old.exe");
                if (File.Exists(old)) File.Delete(old);
            }
            catch { }
        }
    }

    static class Program
    {
        [STAThread]
        static int Main(string[] args)
        {
            var o = Options.Parse(args);
            var exe = Application.ExecutablePath;
            Layout L;
            try { L = Layout.Detect(exe); }
            catch (Exception e)
            {
                if (!o.Quit && !o.Uninstall && !o.Relaunch)
                    MessageBox.Show(e.Message, Path.GetFileNameWithoutExtension(exe), MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return 1;
            }
            try { ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072 | (SecurityProtocolType)12288; }
            catch { ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; }
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
            Application.ThreadException += (s, e) => Log.Host("Error: " + e.Exception);
            AppDomain.CurrentDomain.UnhandledException += (s, e) => Log.Host("Fatal error: " + e.ExceptionObject);

            if (o.After > 0)
            {
                try { using (var p = Process.GetProcessById(o.After)) p.WaitForExit(20000); } catch { }
            }
            var mutex = new Mutex(false, L.MutexName);
            bool owner;
            try { owner = mutex.WaitOne(o.After > 0 ? 10000 : 0); }
            catch (AbandonedMutexException) { owner = true; }

            var tookOver = owner && !o.Uninstall && Migration.FromFormer(L);
            Lang.Init(L.DataDir);
            Log.Init(L.LogFile);
            if (tookOver) Log.Host("Data folder moved from the former name, the former copy was closed");

            if (!owner)
            {
                var cmd = o.Quit || o.Uninstall ? "quit" : o.Relaunch ? "relaunch" : o.Check ? "check" : o.Jump.Length > 0 ? "jump" : o.Background ? "background" : "show";
                Win.AllowAnyForeground();
                var ok = ControlClient.Send(L.PipeName, cmd, o.Jump.Length > 0 ? o.Jump : o.Show);
                if (ok && (o.Quit || o.Uninstall))
                {
                    try { if (mutex.WaitOne(20000)) mutex.ReleaseMutex(); }
                    catch (AbandonedMutexException) { try { mutex.ReleaseMutex(); } catch { } }
                }
                if (o.Uninstall)
                {
                    Shortcuts.RemoveFor(exe);
                    UninstallHook.Run(L);
                }
                return ok ? 0 : 2;
            }
            try
            {
                if (o.Uninstall)
                {
                    Shortcuts.RemoveFor(exe);
                    UninstallHook.Run(L);
                    return 0;
                }
                if (o.Quit || o.Check || (o.Relaunch && !tookOver)) return 0;
                if (o.Relaunch) o.Background = true;
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                WebViewFiles.Prepare(L);
                AppDomain.CurrentDomain.AssemblyResolve += WebViewFiles.Resolve;
                var host = new Host(L, o);
                Application.Run(host);
                return 0;
            }
            finally
            {
                try { mutex.ReleaseMutex(); } catch { }
                GC.KeepAlive(mutex);
            }
        }
    }
}
