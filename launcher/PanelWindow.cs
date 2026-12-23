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

namespace AppHost
{
    interface IPanel
    {
        bool Released { get; }
        void Open(string url);
        void SetThumbs(List<ThumbBar.Item> items);
        void ThemeChanged();
        void Shutdown();
    }

    static class WebViewFiles
    {
        public static string Dir;
        static readonly Regex VerRe = new Regex(@"^\d+(\.\d+){1,3}$");

        public static void Prepare(Layout L)
        {
            try
            {
                var src = Path.Combine(L.Root, "launcher", "webview2");
                var verFile = Path.Combine(src, "VERSION");
                if (!File.Exists(verFile)) return;
                var ver = File.ReadAllText(verFile).Trim();
                if (!VerRe.IsMatch(ver)) return;
                var arch = (Environment.GetEnvironmentVariable("PROCESSOR_ARCHITECTURE") ?? "").ToUpperInvariant();
                var native = arch == "ARM64" ? "arm64" : arch == "X86" ? "x86" : "x64";
                var files = new[] { "Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll", Path.Combine(native, "WebView2Loader.dll") };
                var dst = Path.Combine(L.DataDir, "webview2", ver + "-" + native);
                var same = files.All(f =>
                {
                    var a = new FileInfo(Path.Combine(src, f));
                    var b = new FileInfo(Path.Combine(dst, Path.GetFileName(f)));
                    return a.Exists && b.Exists && a.Length == b.Length;
                });
                if (!same)
                {
                    if (!files.All(f => File.Exists(Path.Combine(src, f)))) return;
                    var tmp = dst + ".tmp";
                    if (Directory.Exists(tmp)) Directory.Delete(tmp, true);
                    Directory.CreateDirectory(tmp);
                    foreach (var f in files) File.Copy(Path.Combine(src, f), Path.Combine(tmp, Path.GetFileName(f)), true);
                    if (Directory.Exists(dst)) Directory.Delete(dst, true);
                    Directory.Move(tmp, dst);
                }
                Dir = dst;
            }
            catch (Exception e) { Log.Host("WebView2 libraries: " + e.Message); }
        }

        public static Assembly Resolve(object sender, ResolveEventArgs e)
        {
            if (Dir == null) return null;
            var name = new AssemblyName(e.Name).Name;
            if (name != "Microsoft.Web.WebView2.Core" && name != "Microsoft.Web.WebView2.WinForms") return null;
            var f = Path.Combine(Dir, name + ".dll");
            return File.Exists(f) ? Assembly.LoadFrom(f) : null;
        }
    }

#if WEBVIEW2
    static class PanelFactory
    {
        static bool? runtime;

        [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
        public static bool Available()
        {
            if (runtime.HasValue) return runtime.Value;
            if (WebViewFiles.Dir == null) { runtime = false; return false; }
            try
            {
                CoreWebView2Environment.SetLoaderDllFolderPath(WebViewFiles.Dir);
                var v = CoreWebView2Environment.GetAvailableBrowserVersionString();
                runtime = !string.IsNullOrEmpty(v);
                if (runtime.Value) Log.Host("Panel window: WebView2 " + v);
            }
            catch (Exception e)
            {
                Log.Host("WebView2 is not available (" + e.Message + "), using a browser window");
                runtime = false;
            }
            return runtime.Value;
        }

        [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
        public static IPanel Create(Layout L, Icon icon, string baseUrl, Action<string> onThumb, Action<string> onFail)
        {
            return new PanelWindow(L, icon, baseUrl, onThumb, onFail);
        }
    }

    sealed class PanelWindow : Form, IPanel
    {
        static Task<CoreWebView2Environment> envTask;

        [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int value, int size);

        readonly Layout L;
        readonly string origin;
        readonly Action<string> onThumb, onFail;
        readonly WebView2 web;
        readonly ThumbBar thumbs;
        readonly System.Windows.Forms.Timer idle = new System.Windows.Forms.Timer { Interval = 4 * 60 * 1000 };
        readonly System.Windows.Forms.Timer retry = new System.Windows.Forms.Timer { Interval = 2000 };
        readonly string placeFile;
        string target;
        bool ready, closing, fullscreen, darkBar;
        FormWindowState shownState = FormWindowState.Normal;
        Rectangle fsBounds;
        FormWindowState fsState;
        Color barColor = Color.Empty;

        public bool Released { get; private set; }

        public PanelWindow(Layout layout, Icon icon, string baseUrl, Action<string> onThumb, Action<string> onFail)
        {
            L = layout;
            this.onThumb = onThumb;
            this.onFail = onFail;
            origin = new Uri(baseUrl).GetLeftPart(UriPartial.Authority);
            placeFile = Path.Combine(L.DataDir, "okno.json");
            darkBar = Win.DarkTheme();
            Text = L.M.Name;
            Icon = icon;
            AutoScaleMode = AutoScaleMode.None;
            BackColor = darkBar ? Color.FromArgb(8, 9, 13) : Color.FromArgb(238, 242, 251);
            MinimumSize = new Size(Px(420), Px(360));
            StartPosition = FormStartPosition.Manual;
            LoadPlacement();
            web = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = BackColor };
            Controls.Add(web);
            thumbs = new ThumbBar(Handle);
            idle.Tick += (s, e) => { idle.Stop(); if (!Visible) Release(); };
            retry.Tick += (s, e) => { retry.Stop(); if (ready && target != null) try { web.CoreWebView2.Navigate(target); } catch { } };
            Init();
        }

        int Px(int v)
        {
            float s = 1f;
            try { using (var g = CreateGraphics()) s = Math.Max(1f, g.DpiX / 96f); } catch { }
            return (int)Math.Round(v * s);
        }

        static Task<CoreWebView2Environment> Env(Layout L)
        {
            if (envTask == null)
            {
                var data = Path.Combine(L.DataDir, "webview");
                MigrateStorage(Path.Combine(L.DataDir, L.M.Profile), data);
                var opts = new CoreWebView2EnvironmentOptions(null, "pl", "110.0.1587.40");
                envTask = CoreWebView2Environment.CreateAsync(null, data, opts);
            }
            return envTask;
        }

        static void MigrateStorage(string edgeProfile, string data)
        {
            try
            {
                var src = Path.Combine(edgeProfile, "Default", "Local Storage", "leveldb");
                var dst = Path.Combine(data, "EBWebView", "Default", "Local Storage", "leveldb");
                if (!Directory.Exists(src) || Directory.Exists(dst)) return;
                Directory.CreateDirectory(dst);
                foreach (var f in Directory.GetFiles(src))
                {
                    if (Path.GetFileName(f).Equals("LOCK", StringComparison.OrdinalIgnoreCase)) continue;
                    try { File.Copy(f, Path.Combine(dst, Path.GetFileName(f))); } catch { }
                }
                Log.Host("Panel settings moved from the previous window");
            }
            catch { }
        }

        static bool oldProfileChecked;

        void RemoveOldProfile()
        {
            if (oldProfileChecked) return;
            oldProfileChecked = true;
            var profile = Path.Combine(L.DataDir, L.M.Profile);
            var replacement = Path.Combine(L.DataDir, "webview", "EBWebView", "Default", "Local Storage", "leveldb");
            Task.Delay(TimeSpan.FromMinutes(1)).ContinueWith(_ =>
            {
                try { if (OldProfile.Remove(profile, replacement, DateTime.Now)) Log.Host("Removed the unused profile of the previous window"); }
                catch (Exception e) { Log.Host("Previous window profile: " + e.Message); }
            });
        }

        async void Init()
        {
            try
            {
                var env = await Env(L);
                if (IsDisposed) return;
                await web.EnsureCoreWebView2Async(env);
                if (IsDisposed) return;
                var core = web.CoreWebView2;
                var st = core.Settings;
                st.IsStatusBarEnabled = false;
                st.IsSwipeNavigationEnabled = false;
                st.IsPinchZoomEnabled = false;
                st.IsGeneralAutofillEnabled = false;
                st.IsPasswordAutosaveEnabled = false;
                st.IsBuiltInErrorPageEnabled = false;
                st.AreHostObjectsAllowed = false;
                st.AreDevToolsEnabled = !L.Installed;
                st.IsWebMessageEnabled = true;
                core.NavigationStarting += (s, e) =>
                {
                    if (Ours(e.Uri)) return;
                    e.Cancel = true;
                    Outside(e.Uri);
                };
                core.NewWindowRequested += (s, e) =>
                {
                    e.Handled = true;
                    Outside(e.Uri);
                };
                core.NavigationCompleted += (s, e) =>
                {
                    if (e.IsSuccess) RemoveOldProfile();
                    else if (e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled) retry.Start();
                };
                core.PermissionRequested += (s, e) =>
                {
                    var ok = Ours(e.Uri) && e.PermissionKind == CoreWebView2PermissionKind.ClipboardRead;
                    e.State = ok ? CoreWebView2PermissionState.Allow : CoreWebView2PermissionState.Deny;
                };
                core.ContextMenuRequested += (s, e) => TrimMenu(e);
                core.ContainsFullScreenElementChanged += (s, e) => SetFullscreen(core.ContainsFullScreenElement);
                core.WebMessageReceived += (s, e) =>
                {
                    if (!Ours(e.Source)) return;
                    try { OnPage(J.Parse(e.WebMessageAsJson)); } catch { }
                };
                core.ProcessFailed += (s, e) =>
                {
                    Log.Host("Panel window: the browser process ended (" + e.ProcessFailedKind + ")");
                    if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited) BeginInvoke((Action)Release);
                    else try { core.Reload(); } catch { }
                };
                ready = true;
                if (target != null) core.Navigate(target);
            }
            catch (Exception e)
            {
                Log.Host("The WebView2 window did not start: " + e.Message);
                var fail = onFail;
                Release();
                if (fail != null) fail(target ?? "");
            }
        }

        bool Ours(string uri)
        {
            Uri u;
            if (string.IsNullOrEmpty(uri)) return false;
            if (uri.StartsWith("blob:", StringComparison.OrdinalIgnoreCase)) uri = uri.Substring(5);
            return Uri.TryCreate(uri, UriKind.Absolute, out u) && (u.Scheme == "http" || u.Scheme == "https")
                && string.Equals(u.GetLeftPart(UriPartial.Authority), origin, StringComparison.OrdinalIgnoreCase);
        }

        static void Outside(string uri)
        {
            Uri u;
            if (!Uri.TryCreate(uri, UriKind.Absolute, out u)) return;
            if (u.Scheme != "http" && u.Scheme != "https" && u.Scheme != "mailto") return;
            try { Process.Start(new ProcessStartInfo(u.AbsoluteUri) { UseShellExecute = true }); } catch { }
        }

        void TrimMenu(CoreWebView2ContextMenuRequestedEventArgs e)
        {
            var t = e.ContextMenuTarget;
            if (!t.IsEditable && !t.HasSelection && L.Installed) { e.Handled = true; return; }
            var keep = new HashSet<string> { "undo", "redo", "cut", "copy", "paste", "pasteAndMatchStyle", "selectAll", "emoji" };
            if (!L.Installed) keep.Add("inspectElement");
            var items = e.MenuItems;
            for (int i = items.Count - 1; i >= 0; i--)
                if (items[i].Kind == CoreWebView2ContextMenuItemKind.Separator || !keep.Contains(items[i].Name)) items.RemoveAt(i);
            if (items.Count == 0) e.Handled = true;
        }

        void OnPage(Dictionary<string, object> m)
        {
            if (m == null || J.Str(m, "type", "") != "chrome") return;
            var bg = J.Str(m, "bg", "");
            if (!Regex.IsMatch(bg, "^#[0-9a-fA-F]{6}$")) return;
            var c = Color.FromArgb(Convert.ToInt32(bg.Substring(1, 2), 16), Convert.ToInt32(bg.Substring(3, 2), 16), Convert.ToInt32(bg.Substring(5, 2), 16));
            darkBar = J.Bool(m, "dark") ?? true;
            barColor = c;
            BackColor = c;
            try { web.DefaultBackgroundColor = c; } catch { }
            ApplyBar();
        }

        void ApplyBar()
        {
            if (!IsHandleCreated) return;
            int dark = darkBar ? 1 : 0;
            DwmSetWindowAttribute(Handle, 20, ref dark, 4);
            if (barColor.IsEmpty) return;
            int cap = barColor.R | (barColor.G << 8) | (barColor.B << 16);
            DwmSetWindowAttribute(Handle, 35, ref cap, 4);
            DwmSetWindowAttribute(Handle, 34, ref cap, 4);
            int text = darkBar ? 0xF6F0EC : 0x20160F;
            DwmSetWindowAttribute(Handle, 36, ref text, 4);
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            ApplyBar();
        }

        protected override void WndProc(ref Message m)
        {
            if ((uint)m.Msg == ThumbBar.CreatedMessage && thumbs != null) thumbs.ButtonCreated();
            else if (m.Msg == 0x0111 && ((m.WParam.ToInt64() >> 16) & 0xFFFF) == 0x1800)
            {
                var id = thumbs.IdAt((int)(m.WParam.ToInt64() & 0xFFFF));
                if (id != null && onThumb != null) onThumb(id);
            }
            base.WndProc(ref m);
        }

        async void Rest()
        {
            if (!ready || Released) return;
            try
            {
                var core = web.CoreWebView2;
                core.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Low;
                if (!Visible && !core.IsSuspended) await core.TrySuspendAsync();
            }
            catch (Exception e) { Log.Host("Panel window: could not suspend (" + e.Message + ")"); }
        }

        void Wake()
        {
            if (!ready || Released) return;
            try
            {
                var core = web.CoreWebView2;
                core.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Normal;
                if (core.IsSuspended) core.Resume();
            }
            catch { }
        }

        public void Open(string url)
        {
            if (Released) return;
            idle.Stop();
            Wake();
            if (url != null)
            {
                target = url;
                if (ready) try { web.CoreWebView2.Navigate(url); } catch { }
            }
            if (!Visible)
            {
                WindowState = FormWindowState.Normal;
                web.Visible = true;
                Show();
                if (shownState == FormWindowState.Maximized) WindowState = FormWindowState.Maximized;
            }
            else if (WindowState == FormWindowState.Minimized) WindowState = shownState == FormWindowState.Maximized ? FormWindowState.Maximized : FormWindowState.Normal;
            Win.FocusHandle(Handle);
            try { web.Focus(); } catch { }
        }

        public void SetThumbs(List<ThumbBar.Item> items) { thumbs.Set(items); }

        public void ThemeChanged() { thumbs.ThemeChanged(); }

        void SetFullscreen(bool on)
        {
            if (on == fullscreen) return;
            fullscreen = on;
            if (on)
            {
                fsState = WindowState;
                if (WindowState != FormWindowState.Normal) WindowState = FormWindowState.Normal;
                fsBounds = Bounds;
                FormBorderStyle = FormBorderStyle.None;
                Bounds = Screen.FromControl(this).Bounds;
            }
            else
            {
                FormBorderStyle = FormBorderStyle.Sizable;
                Bounds = fsBounds;
                WindowState = fsState;
                ApplyBar();
            }
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (!closing && e.CloseReason == CloseReason.UserClosing)
            {
                e.Cancel = true;
                if (fullscreen) SetFullscreen(false);
                SavePlacement();
                web.Visible = false;
                Hide();
                Rest();
                idle.Start();
                return;
            }
            SavePlacement();
            base.OnFormClosing(e);
        }

        protected override void OnFormClosed(FormClosedEventArgs e)
        {
            if (!Released)
            {
                Released = true;
                closing = true;
                idle.Stop();
                retry.Stop();
                try { thumbs.Dispose(); } catch { }
                try { web.Dispose(); } catch { }
            }
            base.OnFormClosed(e);
        }

        void Release()
        {
            if (Released) return;
            Released = true;
            closing = true;
            idle.Stop();
            retry.Stop();
            try { SavePlacement(); } catch { }
            try { thumbs.Dispose(); } catch { }
            try { web.Dispose(); } catch { }
            try { Close(); } catch { }
            try { Dispose(); } catch { }
        }

        public void Shutdown() { Release(); }

        void LoadPlacement()
        {
            var area = Screen.PrimaryScreen.WorkingArea;
            var w = Math.Min(Px(L.M.Width), (int)(area.Width * 0.92));
            var h = Math.Min(Px(L.M.Height), (int)(area.Height * 0.92));
            var r = new Rectangle(area.Left + (area.Width - w) / 2, area.Top + (area.Height - h) / 2, w, h);
            try
            {
                if (File.Exists(placeFile))
                {
                    var d = J.Parse(File.ReadAllText(placeFile, Encoding.UTF8));
                    var saved = new Rectangle(J.Int(d, "x", r.X), J.Int(d, "y", r.Y), J.Int(d, "w", r.Width), J.Int(d, "h", r.Height));
                    if (saved.Width >= 300 && saved.Height >= 240 && Screen.AllScreens.Any(sc => { var x = Rectangle.Intersect(sc.WorkingArea, saved); return x.Width >= 160 && x.Height >= 120; }))
                        r = saved;
                    if (J.Bool(d, "max") == true) shownState = FormWindowState.Maximized;
                }
            }
            catch { }
            Bounds = r;
        }

        void SavePlacement()
        {
            if (Released && !IsHandleCreated) return;
            try
            {
                var max = fullscreen ? fsState == FormWindowState.Maximized : WindowState == FormWindowState.Maximized;
                var r = fullscreen ? fsBounds : WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
                if (WindowState != FormWindowState.Minimized || fullscreen) shownState = max ? FormWindowState.Maximized : FormWindowState.Normal;
                if (r.Width < 300 || r.Height < 240) return;
                Directory.CreateDirectory(L.DataDir);
                File.WriteAllText(placeFile, J.Write(J.Msg("x", r.X, "y", r.Y, "w", r.Width, "h", r.Height, "max", max)), new UTF8Encoding(false));
            }
            catch { }
        }
    }
#endif
}
