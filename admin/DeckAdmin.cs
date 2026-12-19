using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security;
using System.Security.Cryptography;
using System.Security.Principal;
using System.ServiceProcess;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using LibreHardwareMonitor.Hardware;
using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;
using SD = System.Drawing;
using WF = System.Windows.Forms;

namespace DeckAdmin
{
    static class Program
    {
        public const int VERSION = 2;
        public const string MUTEX = "Local\\DecklyAdminHelper";
        static readonly Regex PipeRe = new Regex(@"^deckly-admin-[0-9a-f]{16}\z");
        static readonly Regex TokenRe = new Regex(@"^[0-9a-f]{32,128}\z");
        static readonly Regex SidRe = new Regex(@"^S-1-5-21-[0-9]{1,10}-[0-9]{1,10}-[0-9]{1,10}-[0-9]{1,10}\z");

        static int Main(string[] args)
        {
            string pipe = null, token = null, sid = null;
            bool install = false, uninstall;
            if (args.Length == 1 && args[0] == "--task")
            {
                if (!Handoff.Read(out pipe, out token, out uninstall)) return 2;
                if (uninstall) return Installer.Uninstall();
            }
            else
            {
                for (int i = 0; i < args.Length; i++)
                {
                    string a = args[i];
                    if (a == "--pipe" && pipe == null && i + 1 < args.Length) pipe = args[++i];
                    else if (a == "--token" && token == null && i + 1 < args.Length) token = args[++i];
                    else if (a == "--user" && sid == null && i + 1 < args.Length) sid = args[++i];
                    else if (a == "--install" && !install) install = true;
                    else return 2;
                }
                if (install != (sid != null)) return 2;
                if (sid != null && !SidRe.IsMatch(sid)) return 2;
            }
            if (pipe == null || !PipeRe.IsMatch(pipe)) return 2;
            if (token == null || !TokenRe.IsMatch(token)) return 2;
            using (var one = new Mutex(false, MUTEX))
            {
                bool mine;
                try { mine = one.WaitOne(12000); }
                catch (AbandonedMutexException) { mine = true; }
                if (!mine) return 3;
                try
                {
                    Installer.Result installed = install ? Installer.Run(sid) : null;
                    return new Helper(pipe, token, installed).Run();
                }
                finally { one.ReleaseMutex(); }
            }
        }
    }

    static class Handoff
    {
        [StructLayout(LayoutKind.Sequential, Pack = 4)]
        struct FileInfoByHandle
        {
            public uint Attributes;
            public uint CreatedLow, CreatedHigh, AccessedLow, AccessedHigh, WrittenLow, WrittenHigh;
            public uint Volume, SizeHigh, SizeLow, Links, IndexHigh, IndexLow;
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr sec, uint disposition, uint flags, IntPtr template);

        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool GetFileInformationByHandle(SafeFileHandle h, out FileInfoByHandle info);

        const uint GENERIC_READ = 0x80000000, DELETE = 0x00010000;
        const uint SHARE_READ = 1, SHARE_DELETE = 4, OPEN_EXISTING = 3;
        const uint FLAG_OPEN_REPARSE_POINT = 0x00200000, FLAG_DELETE_ON_CLOSE = 0x04000000;
        const uint ATTR_DIRECTORY = 0x10, ATTR_REPARSE = 0x400;
        const long MAX_AGE_MS = 60000, SKEW_MS = 5000;

        public static string FilePath
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Deckly", "admin-start.json"); }
        }

        public static bool Read(out string pipe, out string token, out bool uninstall)
        {
            pipe = null;
            token = null;
            uninstall = false;
            string text = null;
            try
            {
                string file = FilePath;
                var dir = new DirectoryInfo(Path.GetDirectoryName(file));
                if (!dir.Exists || (dir.Attributes & FileAttributes.ReparsePoint) != 0) return false;
                using (var h = CreateFile(file, GENERIC_READ | DELETE, SHARE_READ | SHARE_DELETE, IntPtr.Zero, OPEN_EXISTING, FLAG_OPEN_REPARSE_POINT | FLAG_DELETE_ON_CLOSE, IntPtr.Zero))
                {
                    if (h.IsInvalid) return false;
                    FileInfoByHandle info;
                    if (!GetFileInformationByHandle(h, out info)) return false;
                    if ((info.Attributes & (ATTR_DIRECTORY | ATTR_REPARSE)) != 0 || info.Links != 1) return false;
                    if (info.SizeHigh != 0 || info.SizeLow > 4096) return false;
                    using (var fs = new FileStream(h, FileAccess.Read))
                    using (var r = new StreamReader(fs, new UTF8Encoding(false), true))
                        text = r.ReadToEnd();
                }
            }
            catch (Exception) { return false; }
            Dictionary<string, object> d;
            try { d = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(text); }
            catch (Exception) { return false; }
            if (d == null) return false;
            double at = Helper.Num(d, "at");
            long now = (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
            if (double.IsNaN(at) || at < now - MAX_AGE_MS || at > now + SKEW_MS) return false;
            Say.Use(Helper.Str(d, "lang"));
            string op = Helper.Str(d, "op");
            if (op == "uninstall")
            {
                uninstall = true;
                return true;
            }
            if (op != null) return false;
            pipe = Helper.Str(d, "pipe");
            token = Helper.Str(d, "token");
            return pipe != null && token != null;
        }
    }

    static class Installer
    {
        public const string TASK = "Deckly (tryb administratora)";
        const string FORMER_TASK = "Stream Deck (tryb administratora)";
        const string FORMER_DIR = "Stream Deck";

        public sealed class Result
        {
            public bool Ok;
            public string Message;
        }

        public static string TargetDir
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Deckly", "admin"); }
        }

        public static Result Run(string sid)
        {
            var r = new Result();
            string step = Say.T("kopiowanie plików");
            try
            {
                string target = TargetDir;
                string exe = Path.Combine(target, "deck-admin.exe");
                CopyFiles(target);
                step = Say.T("rejestracja zadania");
                string output;
                int code = Register(sid, exe, target, out output);
                if (code != 0)
                {
                    r.Message = Say.T("Nie udało się zapisać zadania w harmonogramie Windows") + (output.Length > 0 ? ": " + output : "");
                    return r;
                }
                RemoveFormer();
                r.Ok = true;
                r.Message = Say.T("Tryb administratora będzie się włączał bez pytania");
            }
            catch (Exception e)
            {
                r.Message = Say.T("Nie udało się przygotować trybu administratora ({0}): {1}", step, Clip(e.Message, 200));
            }
            return r;
        }

        static void RemoveFormer()
        {
            DeleteTask(FORMER_TASK);
            string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), FORMER_DIR, "admin");
            if (File.Exists(Path.Combine(dir, "deck-admin.exe"))) RemoveFiles(dir, null);
        }

        static void DeleteTask(string name)
        {
            try
            {
                var psi = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "schtasks.exe"), "/delete /tn \"" + name + "\" /f");
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                using (var p = Process.Start(psi)) p.WaitForExit(15000);
            }
            catch (Exception) { }
        }

        static void RemoveFiles(string dir, List<string> busy)
        {
            try
            {
                if (!Directory.Exists(dir)) return;
                string lib = Path.Combine(dir, "lib");
                var files = new List<string>();
                if (Directory.Exists(lib))
                    foreach (string f in Directory.GetFiles(lib))
                    {
                        string ext = Path.GetExtension(f).ToLowerInvariant();
                        if (ext == ".dll" || ext == ".txt") files.Add(f);
                    }
                foreach (string name in new[] { "deck-admin.exe", "deck-admin.exe.config", "THIRD-PARTY.md" })
                {
                    string f = Path.Combine(dir, name);
                    if (File.Exists(f)) files.Add(f);
                }
                files.AddRange(Directory.GetFiles(dir, "zadanie-*.xml"));
                foreach (string f in files)
                {
                    try { File.Delete(f); }
                    catch (Exception) { if (busy != null) busy.Add(f); }
                }
                foreach (string d in new[] { lib, dir, Path.GetDirectoryName(dir) })
                {
                    try { if (Directory.Exists(d) && Directory.GetFileSystemEntries(d).Length == 0) Directory.Delete(d); }
                    catch (Exception) { }
                }
            }
            catch (Exception) { }
        }

        public static int Uninstall()
        {
            using (var one = new Mutex(false, Program.MUTEX))
            {
                bool mine;
                try { mine = one.WaitOne(12000); }
                catch (AbandonedMutexException) { mine = true; }
                if (!mine) return 3;
                try
                {
                    if (Helper.LoadConfirm() && !AskRemove()) return 6;
                    DeleteTask(TASK);
                    RemoveFormer();
                    try { Registry.LocalMachine.DeleteSubKeyTree(Helper.POLICY_KEY, false); }
                    catch (Exception) { }
                    var busy = new List<string>();
                    RemoveFiles(TargetDir, busy);
                    if (busy.Count > 0) RemoveAfterExit(busy, TargetDir);
                    return 0;
                }
                finally { one.ReleaseMutex(); }
            }
        }

        static bool AskRemove()
        {
            bool yes = false;
            var th = new Thread(() =>
            {
                try
                {
                    yes = ConfirmDialog.Show(Say.T("Usunąć tryb administratora?"), Say.T("Deckly prosi o usunięcie trybu administratora z tego komputera: zadania w Harmonogramie Windows i pomocnika z Program Files.") + "\n\n" + Say.T("Zezwól, jeśli to Ty odinstalowujesz Deckly albo wyłączasz ten tryb na stałe."), 60);
                }
                catch (Exception) { }
            });
            th.SetApartmentState(ApartmentState.STA);
            th.Start();
            th.Join();
            return yes;
        }

        static void RemoveAfterExit(List<string> files, string dir)
        {
            var c = new StringBuilder();
            c.Append("\"").Append(Path.Combine(Environment.SystemDirectory, "PING.EXE")).Append("\" -n 4 127.0.0.1 >nul");
            foreach (string f in files) c.Append(" & del /f /q \"").Append(f).Append("\" >nul 2>&1");
            foreach (string d in new[] { Path.Combine(dir, "lib"), dir, Path.GetDirectoryName(dir) })
                c.Append(" & rd \"").Append(d).Append("\" >nul 2>&1");
            try
            {
                var psi = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "cmd.exe"), "/d /q /s /c \"" + c + "\"");
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                psi.WorkingDirectory = Environment.SystemDirectory;
                Process.Start(psi).Dispose();
            }
            catch (Exception) { }
        }

        static string Clip(string s, int max)
        {
            s = Regex.Replace(s ?? "", @"\s+", " ").Trim();
            return s.Length > max ? s.Substring(0, max) : s;
        }

        static string Norm(string dir)
        {
            return Path.GetFullPath(dir).TrimEnd('\\').ToLowerInvariant();
        }

        static void CopyFiles(string target)
        {
            string source = AppDomain.CurrentDomain.BaseDirectory;
            if (Norm(source) == Norm(target)) return;
            string srcLib = Path.Combine(source, "lib"), dstLib = Path.Combine(target, "lib");
            Directory.CreateDirectory(dstLib);
            Put(Path.Combine(source, "deck-admin.exe"), Path.Combine(target, "deck-admin.exe"));
            Put(Path.Combine(source, "deck-admin.exe.config"), Path.Combine(target, "deck-admin.exe.config"));
            string notice = Path.Combine(source, "THIRD-PARTY.md");
            if (File.Exists(notice)) Put(notice, Path.Combine(target, "THIRD-PARTY.md"));
            var keep = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (string f in Directory.GetFiles(srcLib))
            {
                string ext = Path.GetExtension(f).ToLowerInvariant();
                if (ext != ".dll" && ext != ".txt") continue;
                string name = Path.GetFileName(f);
                keep.Add(name);
                Put(f, Path.Combine(dstLib, name));
            }
            foreach (string f in Directory.GetFiles(dstLib))
                if (!keep.Contains(Path.GetFileName(f))) File.Delete(f);
        }

        static void Put(string src, string dst)
        {
            if (File.Exists(dst) && Same(src, dst)) return;
            string tmp = dst + ".new";
            File.Copy(src, tmp, true);
            if (File.Exists(dst)) File.Replace(tmp, dst, null);
            else File.Move(tmp, dst);
        }

        static bool Same(string a, string b)
        {
            if (new FileInfo(a).Length != new FileInfo(b).Length) return false;
            using (var sha = SHA256.Create())
            {
                byte[] ha, hb;
                using (var fa = File.OpenRead(a)) ha = sha.ComputeHash(fa);
                using (var fb = File.OpenRead(b)) hb = sha.ComputeHash(fb);
                for (int i = 0; i < ha.Length; i++) if (ha[i] != hb[i]) return false;
                return true;
            }
        }

        internal static string TaskXml(string sid, string exe)
        {
            var x = new StringBuilder();
            x.Append("<?xml version=\"1.0\" encoding=\"UTF-16\"?>\r\n");
            x.Append("<Task version=\"1.3\" xmlns=\"http://schemas.microsoft.com/windows/2004/02/mit/task\">\r\n");
            x.Append("  <RegistrationInfo>\r\n");
            x.Append("    <Author>Deckly</Author>\r\n");
            x.Append("    <Description>").Append(Say.T("Deckly: pomocnik administratora (wentylatory, czujniki, usługi). Deckly uruchamia go sam, bez okna UAC, gdy włączony jest tryb administratora.")).Append("</Description>\r\n");
            x.Append("  </RegistrationInfo>\r\n");
            x.Append("  <Principals>\r\n");
            x.Append("    <Principal id=\"Author\">\r\n");
            x.Append("      <UserId>").Append(SecurityElement.Escape(sid)).Append("</UserId>\r\n");
            x.Append("      <LogonType>InteractiveToken</LogonType>\r\n");
            x.Append("      <RunLevel>HighestAvailable</RunLevel>\r\n");
            x.Append("    </Principal>\r\n");
            x.Append("  </Principals>\r\n");
            x.Append("  <Settings>\r\n");
            x.Append("    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>\r\n");
            x.Append("    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>\r\n");
            x.Append("    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>\r\n");
            x.Append("    <AllowHardTerminate>true</AllowHardTerminate>\r\n");
            x.Append("    <StartWhenAvailable>false</StartWhenAvailable>\r\n");
            x.Append("    <IdleSettings>\r\n");
            x.Append("      <StopOnIdleEnd>false</StopOnIdleEnd>\r\n");
            x.Append("      <RestartOnIdle>false</RestartOnIdle>\r\n");
            x.Append("    </IdleSettings>\r\n");
            x.Append("    <AllowStartOnDemand>true</AllowStartOnDemand>\r\n");
            x.Append("    <Enabled>true</Enabled>\r\n");
            x.Append("    <Hidden>false</Hidden>\r\n");
            x.Append("    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>\r\n");
            x.Append("    <Priority>5</Priority>\r\n");
            x.Append("  </Settings>\r\n");
            x.Append("  <Actions Context=\"Author\">\r\n");
            x.Append("    <Exec>\r\n");
            x.Append("      <Command>").Append(SecurityElement.Escape("\"" + exe + "\"")).Append("</Command>\r\n");
            x.Append("      <Arguments>--task</Arguments>\r\n");
            x.Append("    </Exec>\r\n");
            x.Append("  </Actions>\r\n");
            x.Append("</Task>\r\n");
            return x.ToString();
        }

        static int Register(string sid, string exe, string target, out string output)
        {
            string xmlFile = Path.Combine(target, "zadanie-" + Guid.NewGuid().ToString("N") + ".xml");
            try
            {
                File.WriteAllText(xmlFile, TaskXml(sid, exe), new UnicodeEncoding(false, true));
                var psi = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "schtasks.exe"),
                    "/create /tn \"" + TASK + "\" /xml \"" + xmlFile + "\" /f");
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                psi.RedirectStandardOutput = true;
                psi.RedirectStandardError = true;
                Encoding oem;
                try { oem = Encoding.GetEncoding(CultureInfo.CurrentCulture.TextInfo.OEMCodePage); }
                catch (Exception) { oem = Encoding.Default; }
                psi.StandardOutputEncoding = oem;
                psi.StandardErrorEncoding = oem;
                using (var p = Process.Start(psi))
                {
                    var err = p.StandardError.ReadToEndAsync();
                    string outText = p.StandardOutput.ReadToEnd();
                    if (!p.WaitForExit(20000))
                    {
                        try { p.Kill(); } catch (Exception) { }
                        output = "harmonogram nie odpowiada";
                        return -1;
                    }
                    output = Clip(err.Result.Trim().Length > 0 ? err.Result : outText, 200);
                    return p.ExitCode;
                }
            }
            finally
            {
                try { File.Delete(xmlFile); } catch (Exception) { }
            }
        }
    }

    static class ConfirmDialog
    {
        static bool styled;

        public static bool Show(string title, string text, int seconds)
        {
            if (!styled)
            {
                WF.Application.EnableVisualStyles();
                styled = true;
            }
            using (WF.Form form = Build(title, text, seconds))
                return form.ShowDialog() == WF.DialogResult.Yes;
        }

        public static WF.Form Build(string title, string text, int seconds)
        {
            float k;
            using (var g = SD.Graphics.FromHwnd(IntPtr.Zero)) k = g.DpiX / 96f;
            Func<int, int> px = v => (int)Math.Round(v * k);
            int width = px(440);

            var form = new WF.Form();
            form.Text = Say.T("Deckly, tryb administratora");
            form.FormBorderStyle = WF.FormBorderStyle.FixedDialog;
            form.MaximizeBox = false;
            form.MinimizeBox = false;
            form.ShowInTaskbar = true;
            form.TopMost = true;
            form.StartPosition = WF.FormStartPosition.CenterScreen;
            form.AutoScaleMode = WF.AutoScaleMode.None;
            form.Font = new SD.Font("Segoe UI", 10f);
            form.AutoSize = true;
            form.AutoSizeMode = WF.AutoSizeMode.GrowAndShrink;
            form.Padding = new WF.Padding(px(24), px(20), px(24), px(18));
            try { form.Icon = SD.Icon.ExtractAssociatedIcon(WF.Application.ExecutablePath); } catch (Exception) { }

            var stack = new WF.FlowLayoutPanel();
            stack.FlowDirection = WF.FlowDirection.TopDown;
            stack.WrapContents = false;
            stack.AutoSize = true;
            stack.AutoSizeMode = WF.AutoSizeMode.GrowAndShrink;
            stack.Margin = new WF.Padding(0);
            stack.Location = new SD.Point(px(24), px(20));

            var head = Text(title, new SD.Font("Segoe UI Semibold", 13f), width, px(10));
            var body = Text(text, form.Font, width, px(12));
            var left = Text("", form.Font, width, px(18));
            left.ForeColor = SD.SystemColors.GrayText;

            var no = Button(Say.T("Nie zezwalaj"), WF.DialogResult.No, px);
            var yes = Button(Say.T("Zezwól"), WF.DialogResult.Yes, px);
            var row = new WF.FlowLayoutPanel();
            row.FlowDirection = WF.FlowDirection.RightToLeft;
            row.WrapContents = false;
            row.AutoSize = true;
            row.MinimumSize = new SD.Size(width, 0);
            row.Margin = new WF.Padding(0);
            row.Controls.Add(no);
            row.Controls.Add(yes);

            stack.Controls.Add(head);
            stack.Controls.Add(body);
            stack.Controls.Add(left);
            stack.Controls.Add(row);
            form.Controls.Add(stack);
            form.CancelButton = no;
            form.ActiveControl = no;

            int remaining = seconds;
            Action paint = () => left.Text = Say.T("Jeśli nic nie wybierzesz, za {0} s okno odmówi samo.", remaining);
            paint();
            var timer = new WF.Timer();
            timer.Interval = 1000;
            timer.Tick += (s, e) =>
            {
                remaining--;
                if (remaining > 0) { paint(); return; }
                timer.Stop();
                form.DialogResult = WF.DialogResult.No;
            };
            form.Shown += (s, e) =>
            {
                no.Focus();
                form.Activate();
                timer.Start();
            };
            form.FormClosed += (s, e) => timer.Dispose();
            return form;
        }

        static WF.Label Text(string text, SD.Font font, int width, int below)
        {
            var l = new WF.Label();
            l.Text = text;
            l.Font = font;
            l.AutoSize = true;
            l.MaximumSize = new SD.Size(width, 0);
            l.Margin = new WF.Padding(0, 0, 0, below);
            l.UseCompatibleTextRendering = false;
            return l;
        }

        static WF.Button Button(string text, WF.DialogResult result, Func<int, int> px)
        {
            var b = new WF.Button();
            b.Text = text;
            b.DialogResult = result;
            b.AutoSize = true;
            b.AutoSizeMode = WF.AutoSizeMode.GrowAndShrink;
            b.MinimumSize = new SD.Size(px(120), px(34));
            b.Padding = new WF.Padding(px(10), px(2), px(10), px(2));
            b.Margin = new WF.Padding(px(8), 0, 0, 0);
            b.UseCompatibleTextRendering = false;
            return b;
        }
    }

    sealed class Fan
    {
        public string Id;
        public string Name;
        public IControl Control;
        public ISensor Rpm;
        public ISensor Pct;
        public int Min;
        public bool BiosFull;
        public float Applied = -1;
        public bool Software;
    }

    sealed class Helper
    {
        const int TICK_MS = 1000;
        const long SILENCE_MS = 8000;
        const int NO_TEMP_TICKS = 5;
        const float CPU_HOT = 85, CPU_COOL = 75, GPU_HOT = 87, GPU_COOL = 78;
        const int MIN_PCT = 30, MIN_CRITICAL = 40, MIN_PUMP = 60;
        static readonly HashSet<string> PROFILES = new HashSet<string> { "auto", "quiet", "balanced", "full", "manual", "custom" };
        static readonly Regex RidRe = new Regex(@"^[a-z0-9]{1,16}\z");
        static readonly string[] CPU_PREFER = { "Core (Tctl/Tdie)", "CPU Package", "Core (Tdie)", "Core (Tctl)", "Core Max", "Core Average" };
        const int SVC_PER_MIN = 3;
        const int ASK_SECONDS = 60;
        internal const string POLICY_KEY = @"SOFTWARE\Deckly";
        const string POLICY_VALUE = "ConfirmServices";

        readonly string pipeName, token;
        readonly JavaScriptSerializer json = new JavaScriptSerializer();
        readonly Stopwatch clock = Stopwatch.StartNew();
        readonly Queue<Dictionary<string, object>> inbox = new Queue<Dictionary<string, object>>();
        readonly AutoResetEvent wake = new AutoResetEvent(false);
        readonly object sendLock = new object();
        readonly List<Fan> fans = new List<Fan>();
        readonly Dictionary<string, int> manual = new Dictionary<string, int>();
        readonly Installer.Result installed;

        NamedPipeClientStream pipe;
        StreamWriter writer;
        Computer computer;
        Computer gpuComputer;
        ISensor cpuSensor, gpuSensor;
        List<float[]> curve;
        int svcBusy, askBusy, ticks;
        readonly Queue<long> svcTimes = new Queue<long>();
        volatile bool confirm;
        string board = "", chip = "", note = "", profile = "auto";
        float gpu = float.NaN, gpuPing = float.NaN;
        long lastMsg;
        volatile bool stop;
        bool hot, driver;
        int noTemp;

        public Helper(string pipeName, string token, Installer.Result installed)
        {
            this.pipeName = pipeName;
            this.token = token;
            this.installed = installed;
        }

        public int Run()
        {
            try
            {
                pipe = new NamedPipeClientStream(".", pipeName, PipeDirection.InOut, PipeOptions.Asynchronous,
                    TokenImpersonationLevel.Identification);
                pipe.Connect(5000);
            }
            catch (Exception) { return 4; }
            writer = new StreamWriter(pipe, new UTF8Encoding(false));
            writer.NewLine = "\n";
            writer.AutoFlush = true;
            var hello = new Dictionary<string, object>();
            hello["t"] = "hello";
            hello["token"] = token;
            hello["pid"] = Process.GetCurrentProcess().Id;
            hello["v"] = Program.VERSION;
            Send(hello);
            if (installed != null)
            {
                var ins = new Dictionary<string, object>();
                ins["t"] = "installed";
                ins["ok"] = installed.Ok;
                ins["m"] = installed.Message;
                Send(ins);
                Log(installed.Message);
            }
            if (!IsAdmin())
            {
                Log(Say.T("Pomocnik nie ma uprawnień administratora"));
                pipe.Dispose();
                return 5;
            }
            lastMsg = clock.ElapsedMilliseconds;
            var reader = new Thread(ReadLoop);
            reader.IsBackground = true;
            reader.Name = "pipe";
            reader.Start();
            confirm = LoadConfirm();
            try
            {
                Open();
                while (!stop)
                {
                    Tick();
                    if (clock.ElapsedMilliseconds - Interlocked.Read(ref lastMsg) > SILENCE_MS)
                    {
                        Log(Say.T("Deckly nie odpowiada, wentylatory wracają do ustawień BIOS"));
                        break;
                    }
                    wake.WaitOne(TICK_MS);
                }
            }
            catch (Exception e)
            {
                Log(Say.T("Błąd pomocnika: {0}", e.Message));
            }
            finally
            {
                Restore();
                try { if (computer != null) computer.Close(); } catch (Exception) { }
                try { if (gpuComputer != null) gpuComputer.Close(); } catch (Exception) { }
                try { pipe.Dispose(); } catch (Exception) { }
            }
            return 0;
        }

        static bool IsAdmin()
        {
            using (var id = WindowsIdentity.GetCurrent())
                return new WindowsPrincipal(id).IsInRole(WindowsBuiltInRole.Administrator);
        }

        static bool DriverInstalled()
        {
            try
            {
                using (var k = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\PawnIO"))
                    return k != null;
            }
            catch (Exception) { return false; }
        }

        void Send(Dictionary<string, object> msg)
        {
            string line = json.Serialize(msg);
            lock (sendLock)
            {
                try { writer.WriteLine(line); }
                catch (Exception) { stop = true; wake.Set(); }
            }
        }

        void Log(string m)
        {
            var msg = new Dictionary<string, object>();
            msg["t"] = "log";
            msg["m"] = m;
            Send(msg);
        }

        void ReadLoop()
        {
            try
            {
                var r = new StreamReader(pipe, new UTF8Encoding(false));
                string line;
                while ((line = r.ReadLine()) != null)
                {
                    if (line.Length == 0 || line.Length > 4096) continue;
                    Dictionary<string, object> msg;
                    try { msg = json.Deserialize<Dictionary<string, object>>(line); }
                    catch (Exception) { continue; }
                    if (msg == null) continue;
                    Interlocked.Exchange(ref lastMsg, clock.ElapsedMilliseconds);
                    lock (inbox) inbox.Enqueue(msg);
                    wake.Set();
                }
            }
            catch (Exception) { }
            stop = true;
            wake.Set();
        }

        internal static string Str(Dictionary<string, object> m, string k)
        {
            object v;
            return m.TryGetValue(k, out v) && v is string ? (string)v : null;
        }

        internal static double Num(Dictionary<string, object> m, string k)
        {
            object v;
            if (!m.TryGetValue(k, out v)) return double.NaN;
            return ToNum(v);
        }

        static double ToNum(object v)
        {
            if (v == null) return double.NaN;
            if (v is int) return (int)v;
            if (v is long) return (long)v;
            if (v is double) return (double)v;
            if (v is decimal) return (double)(decimal)v;
            return double.NaN;
        }

        void Commands()
        {
            while (true)
            {
                Dictionary<string, object> m;
                lock (inbox)
                {
                    if (inbox.Count == 0) return;
                    m = inbox.Dequeue();
                }
                string t = Str(m, "t");
                if (t == "ping")
                {
                    double g = Num(m, "gpu");
                    gpuPing = g > 0 && g < 150 ? (float)g : float.NaN;
                }
                else if (t == "lang") Say.Use(Str(m, "lang"));
                else if (t == "policy")
                {
                    object v;
                    if (m.TryGetValue("confirm", out v) && v is bool) SetConfirm((bool)v);
                }
                else if (t == "profile")
                {
                    string p = Str(m, "p");
                    if (p != null && PROFILES.Contains(p) && p != profile)
                    {
                        profile = p;
                        note = "";
                        if (p != "manual") manual.Clear();
                    }
                }
                else if (t == "set")
                {
                    string id = Str(m, "id");
                    double pct = Num(m, "pct");
                    Fan f = id == null ? null : fans.Find(x => x.Id == id);
                    if (f != null && !double.IsNaN(pct))
                    {
                        manual[f.Id] = (int)Math.Round(Math.Max(f.Min, Math.Min(100, pct)));
                        profile = "manual";
                        note = "";
                    }
                }
                else if (t == "curve")
                {
                    object raw;
                    List<float[]> pts = m.TryGetValue("pts", out raw) ? ParseCurve(raw) : null;
                    if (pts == null) Log(Say.T("Odrzucono krzywą wentylatorów: od 2 do 6 punktów, 20-95°C, 0-100%"));
                    else curve = pts;
                }
                else if (t == "svc")
                {
                    string rid = Str(m, "rid");
                    if (rid != null && RidRe.IsMatch(rid)) RestartService(rid, Str(m, "name"));
                }
                else if (t == "quit")
                {
                    stop = true;
                }
            }
        }

        void Open()
        {
            computer = new Computer();
            computer.IsMotherboardEnabled = true;
            computer.IsCpuEnabled = true;
            computer.Open();
            foreach (IHardware hw in computer.Hardware)
            {
                hw.Update();
                foreach (IHardware sub in hw.SubHardware) sub.Update();
                if (hw.HardwareType == HardwareType.Motherboard) board = hw.Name ?? "";
            }
            foreach (IHardware hw in computer.Hardware)
            {
                if (hw.HardwareType != HardwareType.Motherboard) continue;
                foreach (IHardware sub in hw.SubHardware)
                {
                    foreach (ISensor s in sub.Sensors)
                    {
                        if (s.SensorType != SensorType.Control || s.Control == null) continue;
                        ISensor rpm = null;
                        foreach (ISensor r in sub.Sensors)
                            if (r.SensorType == SensorType.Fan && r.Index == s.Index) { rpm = r; break; }
                        string name = rpm != null ? rpm.Name : s.Name;
                        bool critical = Regex.IsMatch(name, "cpu|pump|aio|opt", RegexOptions.IgnoreCase);
                        var f = new Fan();
                        f.Id = s.Control.Identifier.ToString();
                        f.Name = name;
                        f.Control = s.Control;
                        f.Rpm = rpm;
                        f.Pct = s;
                        float now = Val(s);
                        f.BiosFull = !float.IsNaN(now) && now >= 95;
                        f.Min = f.BiosFull ? MIN_PUMP : critical ? MIN_CRITICAL : MIN_PCT;
                        fans.Add(f);
                        if (chip.Length == 0) chip = sub.Name ?? "";
                    }
                }
            }
            cpuSensor = PickCpu();
            driver = DriverInstalled();
            OpenGpu();
            Log(Say.T("Gotowy: {0}, {1}, wentylatory: {2}, temperatura: {3}, karta: {4}", board.Length > 0 ? board : Say.T("płyta bez nazwy"),
                chip.Length > 0 ? chip : Say.T("brak układu wentylatorów"), fans.Count, cpuSensor != null ? cpuSensor.Name : Say.T("brak"),
                gpuSensor != null ? gpuSensor.Hardware.Name : Say.T("bez własnego odczytu")) + (confirm ? ", " + Say.T("usługi czekają na potwierdzenie na komputerze") : ""));
        }

        void OpenGpu()
        {
            try
            {
                gpuComputer = new Computer();
                gpuComputer.IsGpuEnabled = true;
                gpuComputer.Open();
                foreach (IHardware hw in gpuComputer.Hardware) hw.Update();
                gpuSensor = PickGpu();
            }
            catch (Exception e)
            {
                Log(Say.T("Karta bez własnego odczytu temperatury: {0}", Short(e.Message)));
                CloseGpu();
            }
        }

        void CloseGpu()
        {
            try { if (gpuComputer != null) gpuComputer.Close(); } catch (Exception) { }
            gpuComputer = null;
            gpuSensor = null;
        }

        ISensor PickGpu()
        {
            foreach (IHardware hw in gpuComputer.Hardware)
            {
                if (hw.HardwareType != HardwareType.GpuNvidia && hw.HardwareType != HardwareType.GpuAmd) continue;
                foreach (ISensor s in hw.Sensors)
                    if (s.SensorType == SensorType.Temperature && s.Name == "GPU Core") return s;
            }
            return null;
        }

        void ReadGpu()
        {
            if (gpuSensor != null && ticks % 2 == 0)
            {
                try { gpuSensor.Hardware.Update(); }
                catch (Exception e)
                {
                    Log(Say.T("Odczyt karty przestał działać: {0}", Short(e.Message)));
                    CloseGpu();
                }
            }
            float own = Val(gpuSensor);
            float g = !float.IsNaN(own) && own > 0 && own < 150 ? own : float.NaN;
            if (!float.IsNaN(gpuPing) && (float.IsNaN(g) || gpuPing > g)) g = gpuPing;
            gpu = g;
        }

        ISensor PickCpu()
        {
            var temps = new List<ISensor>();
            foreach (IHardware hw in computer.Hardware)
                if (hw.HardwareType == HardwareType.Cpu)
                    foreach (ISensor s in hw.Sensors)
                        if (s.SensorType == SensorType.Temperature) temps.Add(s);
            foreach (string want in CPU_PREFER)
                foreach (ISensor s in temps)
                    if (s.Name == want && s.Value.HasValue) return s;
            foreach (IHardware hw in computer.Hardware)
                if (hw.HardwareType == HardwareType.Motherboard)
                    foreach (IHardware sub in hw.SubHardware)
                        foreach (ISensor s in sub.Sensors)
                            if (s.SensorType == SensorType.Temperature && s.Name.IndexOf("CPU", StringComparison.OrdinalIgnoreCase) >= 0 && s.Value.HasValue) return s;
            return null;
        }

        static float Val(ISensor s)
        {
            if (s == null || !s.Value.HasValue) return float.NaN;
            float v = s.Value.Value;
            return float.IsInfinity(v) ? float.NaN : v;
        }

        void Tick()
        {
            foreach (IHardware hw in computer.Hardware)
            {
                hw.Update();
                foreach (IHardware sub in hw.SubHardware) sub.Update();
            }
            Commands();
            ticks++;
            ReadGpu();
            float cpu = Val(cpuSensor);
            bool cpuOk = !float.IsNaN(cpu) && cpu > 0 && cpu < 130;
            noTemp = cpuOk ? 0 : noTemp + 1;
            bool gpuOk = !float.IsNaN(gpu);

            if (!hot && ((cpuOk && cpu >= CPU_HOT) || (gpuOk && gpu >= GPU_HOT)))
            {
                hot = true;
                Log(cpuOk && cpu >= CPU_HOT ? Say.T("Bezpiecznik: procesor {0}°C, pełne obroty", Math.Round(cpu)) : Say.T("Bezpiecznik: karta {0}°C, pełne obroty", Math.Round(gpu)));
            }
            else if (hot && (!cpuOk || cpu < CPU_COOL) && (!gpuOk || gpu < GPU_COOL))
            {
                hot = false;
            }

            if (profile == "auto")
            {
                foreach (Fan f in fans) Apply(f, hot ? 100 : -1, true);
            }
            else if (noTemp >= NO_TEMP_TICKS && profile != "full" && !hot)
            {
                if (note.Length == 0) Log(Say.T("Brak odczytu temperatury procesora, wentylatory wracają do ustawień BIOS"));
                note = Say.T("Brak odczytu temperatury procesora. Wentylatory wróciły do ustawień BIOS.");
                foreach (Fan f in fans) Apply(f, -1, true);
            }
            else
            {
                if (noTemp == 0 && note.StartsWith("Brak odczytu", StringComparison.Ordinal)) note = "";
                float t = cpuOk ? cpu : float.NaN;
                if (gpuOk && (float.IsNaN(t) || gpu > t)) t = gpu;
                foreach (Fan f in fans)
                {
                    float target = hot ? 100 : Target(f, t);
                    Apply(f, target, hot || profile == "manual" || profile == "full");
                }
            }
            SendState(cpuOk ? cpu : float.NaN);
        }

        float Target(Fan f, float t)
        {
            if (profile == "full") return 100;
            if (profile == "manual")
            {
                int v;
                return manual.TryGetValue(f.Id, out v) ? v : -1;
            }
            if (f.BiosFull) return -1;
            if (float.IsNaN(t)) return 100;
            if (profile == "quiet") return Curve(t, 50, 30, 85, 100);
            if (profile == "balanced") return Curve(t, 40, 40, 80, 100);
            if (profile == "custom") return curve != null ? Custom(curve, t) : Curve(t, 40, 40, 80, 100);
            return -1;
        }

        static float Custom(List<float[]> c, float t)
        {
            if (t <= c[0][0]) return c[0][1];
            for (int i = 1; i < c.Count; i++)
                if (t <= c[i][0]) return Curve(t, c[i - 1][0], c[i - 1][1], c[i][0], c[i][1]);
            float[] last = c[c.Count - 1];
            return last[0] < 85 ? Curve(t, last[0], last[1], 85, 100) : 100;
        }

        static List<float[]> ParseCurve(object raw)
        {
            var list = raw as IList;
            if (list == null || list.Count < 2 || list.Count > 6) return null;
            var pts = new List<float[]>();
            foreach (object o in list)
            {
                var pair = o as IList;
                if (pair == null || pair.Count != 2) return null;
                double temp = ToNum(pair[0]), pct = ToNum(pair[1]);
                if (double.IsNaN(temp) || double.IsNaN(pct) || temp < 20 || temp > 95 || pct < 0 || pct > 100) return null;
                pts.Add(new float[] { (float)Math.Round(temp, 1), (float)Math.Round(pct, 1) });
            }
            var order = new List<int>();
            for (int i = 0; i < pts.Count; i++) order.Add(i);
            order.Sort((a, b) => pts[a][0] != pts[b][0] ? pts[a][0].CompareTo(pts[b][0]) : a.CompareTo(b));
            var sorted = new List<float[]>();
            foreach (int i in order) sorted.Add(pts[i]);
            pts = sorted;
            var clean = new List<float[]>();
            foreach (float[] q in pts)
            {
                if (clean.Count > 0 && q[0] - clean[clean.Count - 1][0] < 0.05f) continue;
                float floor = clean.Count > 0 ? clean[clean.Count - 1][1] : 0;
                clean.Add(new float[] { q[0], Math.Max(q[1], floor) });
            }
            return clean.Count >= 2 ? clean : null;
        }

        static float Curve(float t, float t0, float p0, float t1, float p1)
        {
            if (t <= t0) return p0;
            if (t >= t1) return p1;
            return p0 + (p1 - p0) * (t - t0) / (t1 - t0);
        }

        void Apply(Fan f, float target, bool instant)
        {
            try
            {
                if (target < 0)
                {
                    if (f.Software || f.Control.ControlMode == ControlMode.Software) f.Control.SetDefault();
                    f.Software = false;
                    f.Applied = -1;
                    return;
                }
                target = Math.Max(f.Min, Math.Min(100, target));
                float from = f.Applied >= 0 ? f.Applied : Val(f.Pct);
                float next = target;
                if (!instant && !float.IsNaN(from)) next = target > from ? Math.Min(target, from + 20) : Math.Max(target, from - 4);
                next = Math.Max(f.Min, Math.Min(100, next));
                if (!f.Software || Math.Abs(next - f.Applied) >= 0.5f)
                {
                    f.Control.SetSoftware(next);
                    f.Software = true;
                    f.Applied = next;
                }
            }
            catch (Exception e)
            {
                Log(Say.T("Nie udało się ustawić {0}: {1}", f.Name, e.Message));
            }
        }

        void Restore()
        {
            foreach (Fan f in fans)
            {
                try { f.Control.SetDefault(); } catch (Exception) { }
                f.Software = false;
            }
        }

        static object Round1(float v)
        {
            if (float.IsNaN(v)) return null;
            return Math.Round(v, 1);
        }

        void SendState(float cpu)
        {
            var list = new List<object>();
            foreach (Fan f in fans)
            {
                var o = new Dictionary<string, object>();
                o["id"] = f.Id;
                o["name"] = f.Name;
                o["rpm"] = Round1(Val(f.Rpm));
                o["pct"] = Round1(Val(f.Pct));
                o["min"] = f.Min;
                o["mode"] = f.Software ? "set" : "bios";
                o["pump"] = f.BiosFull;
                int v;
                if (manual.TryGetValue(f.Id, out v)) o["manual"] = v;
                list.Add(o);
            }
            var m = new Dictionary<string, object>();
            m["t"] = "state";
            m["driver"] = driver;
            m["board"] = board;
            m["chip"] = chip;
            m["profile"] = profile;
            m["hot"] = hot;
            m["cpu"] = Round1(cpu);
            m["cpuName"] = cpuSensor != null ? cpuSensor.Name : "";
            m["gpu"] = Round1(gpu);
            m["gpuOwn"] = gpuSensor != null;
            m["confirm"] = confirm;
            m["note"] = note;
            m["fans"] = list;
            if (curve != null)
            {
                var pts = new List<object>();
                foreach (float[] q in curve) pts.Add(new object[] { Math.Round(q[0], 1), Math.Round(q[1], 1) });
                m["curve"] = pts;
            }
            Send(m);
        }

        void Result(string rid, bool ok, string message)
        {
            var r = new Dictionary<string, object>();
            r["t"] = "result";
            r["rid"] = rid;
            r["ok"] = ok;
            r["m"] = message;
            Send(r);
        }

        void RestartService(string rid, string name)
        {
            string[] names;
            string what, missing;
            if (name == "audio") { names = new[] { "Audiosrv" }; what = Say.T("Usługa dźwięku"); missing = Say.T("Usługa dźwięku nie jest dostępna"); }
            else if (name == "docker") { names = new[] { "com.docker.service" }; what = Say.T("Usługa Docker Desktop"); missing = Say.T("Docker Desktop nie jest zainstalowany"); }
            else if (name == "wsl") { names = new[] { "WslService", "LxssManager" }; what = Say.T("Usługa WSL"); missing = Say.T("WSL nie jest zainstalowany"); }
            else if (name == "pg-start" || name == "pg-stop" || name == "pg-restart") { names = null; what = "PostgreSQL"; missing = Say.T("PostgreSQL nie jest zainstalowany"); }
            else { Result(rid, false, Say.T("Nieznane polecenie")); return; }
            string op = name.StartsWith("pg-") ? name.Substring(3) : "restart";
            if (Interlocked.CompareExchange(ref svcBusy, 1, 0) != 0) { Result(rid, false, Say.T("Poprzednie polecenie jeszcze trwa")); return; }
            long now = clock.ElapsedMilliseconds;
            while (svcTimes.Count > 0 && now - svcTimes.Peek() > 60000) svcTimes.Dequeue();
            if (svcTimes.Count >= SVC_PER_MIN)
            {
                Interlocked.Exchange(ref svcBusy, 0);
                Result(rid, false, Say.T("Za dużo poleceń dla usług w krótkim czasie. Spróbuj za minutę."));
                return;
            }
            svcTimes.Enqueue(now);
            string ask = SvcQuestion(name);
            var th = new Thread(() =>
            {
                try
                {
                    if (confirm && !Ask(Say.T("Zezwolić Deckly na tę akcję?"), Say.T("Deckly prosi o {0}.", ask) + "\n\n" + Say.T("Zezwól tylko wtedy, gdy to Ty o to prosisz, na przykład z telefonu.")))
                    {
                        Result(rid, false, Say.T("Nie potwierdzono na komputerze"));
                        Log(Say.T("Odmowa na komputerze: {0}", ask));
                        return;
                    }
                    string m;
                    bool ok = names == null ? Control(PgName(), op, what, missing, out m) : Restart(names, what, missing, out m);
                    Result(rid, ok, m);
                    Log(m);
                }
                catch (Exception e) { Result(rid, false, Say.T("Nie udało się: {0}", Short(e.Message))); }
                finally { Interlocked.Exchange(ref svcBusy, 0); }
            });
            th.IsBackground = true;
            th.Name = "service";
            th.SetApartmentState(ApartmentState.STA);
            th.Start();
        }

        static string SvcQuestion(string name)
        {
            if (name == "audio") return Say.T("ponowne uruchomienie usługi dźwięku Windows");
            if (name == "docker") return Say.T("ponowne uruchomienie usługi Docker Desktop");
            if (name == "wsl") return Say.T("ponowne uruchomienie usługi WSL");
            if (name == "pg-start") return Say.T("włączenie PostgreSQL");
            if (name == "pg-stop") return Say.T("zatrzymanie PostgreSQL");
            return Say.T("ponowne uruchomienie PostgreSQL");
        }

        internal static bool LoadConfirm()
        {
            try
            {
                using (var k = Registry.LocalMachine.OpenSubKey(POLICY_KEY))
                {
                    object v = k == null ? null : k.GetValue(POLICY_VALUE);
                    return v is int && (int)v == 1;
                }
            }
            catch (Exception) { return true; }
        }

        bool SaveConfirm(bool on)
        {
            try
            {
                using (var k = Registry.LocalMachine.CreateSubKey(POLICY_KEY))
                    k.SetValue(POLICY_VALUE, on ? 1 : 0, RegistryValueKind.DWord);
                return true;
            }
            catch (Exception e)
            {
                Log(Say.T("Nie udało się zapisać ustawienia potwierdzania: {0}", Short(e.Message)));
                return false;
            }
        }

        void SetConfirm(bool on)
        {
            if (on == confirm) return;
            if (on)
            {
                if (SaveConfirm(true))
                {
                    confirm = true;
                    Log(Say.T("Usługi czekają teraz na potwierdzenie na komputerze"));
                }
                return;
            }
            var th = new Thread(() =>
            {
                if (!Ask(Say.T("Wyłączyć potwierdzanie na komputerze?"), Say.T("Deckly prosi o wyłączenie potwierdzania usług. Potem Docker, WSL, dźwięk i PostgreSQL będzie można uruchamiać ponownie z telefonu bez kliknięcia tutaj.")))
                {
                    Log(Say.T("Potwierdzanie usług zostaje włączone, bo nikt go nie wyłączył na komputerze"));
                    return;
                }
                if (SaveConfirm(false))
                {
                    confirm = false;
                    Log(Say.T("Potwierdzanie usług na komputerze wyłączone"));
                }
            });
            th.IsBackground = true;
            th.Name = "question";
            th.SetApartmentState(ApartmentState.STA);
            th.Start();
        }

        bool Ask(string title, string text)
        {
            if (Interlocked.CompareExchange(ref askBusy, 1, 0) != 0) return false;
            try { return ConfirmDialog.Show(title, text, ASK_SECONDS); }
            catch (Exception e)
            {
                Log(Say.T("Nie udało się pokazać pytania na komputerze: {0}", Short(e.Message)));
                return false;
            }
            finally { Interlocked.Exchange(ref askBusy, 0); }
        }

        static string Short(string s)
        {
            s = Regex.Replace(s ?? "", @"\s+", " ").Trim();
            return s.Length > 200 ? s.Substring(0, 200) : s;
        }

        static readonly Regex PgRe = new Regex(@"^postgresql(-x64)?-\d{1,3}$", RegexOptions.IgnoreCase);

        static string PgName()
        {
            string best = null;
            int bestV = -1;
            foreach (ServiceController s in ServiceController.GetServices())
            {
                using (s)
                {
                    if (!PgRe.IsMatch(s.ServiceName)) continue;
                    int v;
                    int.TryParse(Regex.Match(s.ServiceName, @"\d+$").Value, out v);
                    if (v > bestV) { bestV = v; best = s.ServiceName; }
                }
            }
            return best;
        }

        static bool Control(string service, string op, string what, string missing, out string message)
        {
            if (service == null) { message = missing; return false; }
            if (op == "restart") return Restart(new[] { service }, what, missing, out message);
            var wait = TimeSpan.FromSeconds(20);
            using (var sc = new ServiceController(service))
            {
                try
                {
                    sc.Refresh();
                    if (op == "start")
                    {
                        if (sc.StartType == ServiceStartMode.Disabled) { message = Say.T("{0} jest wyłączony w systemie", what); return false; }
                        if (sc.Status == ServiceControllerStatus.Running) { message = Say.T("{0} już działa", what); return true; }
                        if (sc.Status != ServiceControllerStatus.StartPending) sc.Start();
                        try { sc.WaitForStatus(ServiceControllerStatus.Running, wait); }
                        catch (System.ServiceProcess.TimeoutException) { message = Say.T("{0} nie uruchomił się w 20 s", what); return false; }
                        message = Say.T("{0} działa", what);
                        return true;
                    }
                    if (sc.Status == ServiceControllerStatus.Stopped) { message = Say.T("{0} już jest zatrzymany", what); return true; }
                    if (sc.Status != ServiceControllerStatus.StopPending) sc.Stop();
                    try { sc.WaitForStatus(ServiceControllerStatus.Stopped, wait); }
                    catch (System.ServiceProcess.TimeoutException) { message = Say.T("{0} nie zatrzymał się w 20 s", what); return false; }
                    message = Say.T("{0} zatrzymany", what);
                    return true;
                }
                catch (InvalidOperationException e)
                {
                    message = Say.T("Nie udało się: {0}", Short(e.InnerException != null ? e.InnerException.Message : e.Message));
                    return false;
                }
            }
        }

        static bool Restart(string[] names, string what, string missing, out string message)
        {
            ServiceController sc = null;
            foreach (ServiceController s in ServiceController.GetServices())
            {
                bool hit = false;
                foreach (string n in names) if (string.Equals(s.ServiceName, n, StringComparison.OrdinalIgnoreCase)) hit = true;
                if (hit && sc == null) sc = s;
                else s.Dispose();
            }
            if (sc == null) { message = missing; return false; }
            var wait = TimeSpan.FromSeconds(20);
            using (sc)
            {
                try
                {
                    if (sc.StartType == ServiceStartMode.Disabled) { message = Say.T("{0} jest wyłączona w systemie", what); return false; }
                    var dependents = new List<string>();
                    foreach (ServiceController d in sc.DependentServices)
                    {
                        if (d.Status == ServiceControllerStatus.Running) dependents.Add(d.ServiceName);
                        d.Dispose();
                    }
                    sc.Refresh();
                    if (sc.Status != ServiceControllerStatus.Stopped)
                    {
                        if (sc.Status != ServiceControllerStatus.StopPending) sc.Stop();
                        try { sc.WaitForStatus(ServiceControllerStatus.Stopped, wait); }
                        catch (System.ServiceProcess.TimeoutException) { message = Say.T("{0} nie zatrzymała się w 20 s", what); return false; }
                    }
                    sc.Start();
                    try { sc.WaitForStatus(ServiceControllerStatus.Running, wait); }
                    catch (System.ServiceProcess.TimeoutException) { message = Say.T("{0} nie uruchomiła się w 20 s", what); return false; }
                    foreach (string n in dependents)
                    {
                        try
                        {
                            using (var d = new ServiceController(n))
                                if (d.Status == ServiceControllerStatus.Stopped) d.Start();
                        }
                        catch (Exception) { }
                    }
                    message = Say.T("{0} uruchomiona ponownie", what);
                    return true;
                }
                catch (InvalidOperationException e)
                {
                    message = Say.T("Nie udało się: {0}", Short(e.InnerException != null ? e.InnerException.Message : e.Message));
                    return false;
                }
            }
        }
    }
}
