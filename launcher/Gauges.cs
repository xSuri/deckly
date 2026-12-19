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
    static class Gfx
    {
        public static GraphicsPath Round(RectangleF r, float rad)
        {
            var p = new GraphicsPath();
            float d = Math.Max(0.01f, Math.Min(rad * 2, Math.Min(r.Width, r.Height)));
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }

        public static Color Mix(Color a, Color b, double t)
        {
            t = Math.Max(0, Math.Min(1, t));
            return Color.FromArgb((int)Math.Round(a.A + (b.A - a.A) * t), (int)Math.Round(a.R + (b.R - a.R) * t), (int)Math.Round(a.G + (b.G - a.G) * t), (int)Math.Round(a.B + (b.B - a.B) * t));
        }

        public static double EaseOut(double t) { t = Math.Max(0, Math.Min(1, t)); return 1 - Math.Pow(1 - t, 3); }
    }

    sealed class Gauge
    {
        public string Label = "", Text = "", Extra = "";
        public double Value, Max = 100, ExtraValue, Value2;
        public Color Color = Color.FromArgb(0xed, 0xf0, 0xf6), ExtraColor = Color.Empty, Color2 = Color.Empty;
        public bool Spark, Auto, HasValue2;
        public GaugeCount[] Counts;

        static readonly Regex HexRe = new Regex("^#[0-9a-fA-F]{6}$");

        public static Gauge From(Dictionary<string, object> d)
        {
            if (d == null) return null;
            var g = new Gauge { Label = T.Clip(J.Str(d, "label", ""), 6), Text = T.Clip(J.Str(d, "text", ""), 8) };
            var cs = J.Arr(d, "counts");
            if (cs != null)
            {
                var list = cs.Take(3).Select(o => GaugeCount.From(o as Dictionary<string, object>)).Where(c => c != null).ToArray();
                if (list.Length > 0) g.Counts = list;
            }
            if (g.Label.Length == 0 || (g.Text.Length == 0 && g.Counts == null)) return null;
            g.Value = Finite(J.Num(d, "value", 0));
            g.Max = J.Num(d, "max", 100);
            if (!(g.Max > 0) || double.IsInfinity(g.Max)) g.Max = 100;
            g.Color = Hex(J.Str(d, "color", ""), g.Color);
            g.Spark = J.Bool(d, "spark") == true;
            g.Auto = J.Bool(d, "auto") == true;
            if (g.Auto) g.Value = Math.Max(0, g.Value);
            double v2 = J.Num(d, "value2", double.NaN);
            if (!double.IsNaN(v2))
            {
                g.HasValue2 = true;
                g.Value2 = Finite(v2);
                if (g.Auto) g.Value2 = Math.Max(0, g.Value2);
                g.Color2 = Hex(J.Str(d, "color2", ""), Color.Empty);
            }
            var ex = J.Get(d, "extra") as Dictionary<string, object>;
            if (ex != null)
            {
                g.Extra = T.Clip(J.Str(ex, "text", ""), 8);
                g.ExtraValue = Finite(J.Num(ex, "value", 0));
                g.ExtraColor = Hex(J.Str(ex, "color", ""), Color.Empty);
            }
            return g;
        }

        static double Finite(double v) { return double.IsNaN(v) || double.IsInfinity(v) ? 0 : v; }

        internal static Color Hex(string c, Color def)
        {
            if (c == null || !HexRe.IsMatch(c)) return def;
            return Color.FromArgb(Convert.ToInt32(c.Substring(1, 2), 16), Convert.ToInt32(c.Substring(3, 2), 16), Convert.ToInt32(c.Substring(5, 2), 16));
        }
    }

    sealed class GaugeCount
    {
        public string Icon = "dot";
        public int N;
        public Color Color = Color.Empty;
        public bool Strong;

        public static GaugeCount From(Dictionary<string, object> d)
        {
            if (d == null) return null;
            var c = new GaugeCount();
            var icon = J.Str(d, "icon", "dot");
            c.Icon = icon == "spin" || icon == "check" ? icon : "dot";
            double n = J.Num(d, "n", 0);
            c.N = double.IsNaN(n) ? 0 : (int)Math.Max(0, Math.Min(999, Math.Round(n)));
            c.Color = Gauge.Hex(J.Str(d, "color", ""), Color.Empty);
            c.Strong = J.Bool(d, "strong") == true;
            return c;
        }
    }

    sealed class GaugeLook
    {
        public string Chart = "area";
        public string Motion = "roll";

        public static GaugeLook From(Dictionary<string, object> d)
        {
            var l = new GaugeLook();
            if (d == null) return l;
            var c = J.Str(d, "chart", "");
            if (c == "area" || c == "line" || c == "bars" || c == "bar") l.Chart = c;
            var m = J.Str(d, "motion", "");
            if (m == "roll" || m == "fade" || m == "off") l.Motion = m;
            return l;
        }
    }

    sealed class FlyRow
    {
        public string K = "", V = "";
        public Color C = Color.Empty;
        public string Id = "", Tip = "";
    }

    sealed class FlyTile
    {
        public string Label = "", Value = "", Sub = "", Open = "", Hint = "";
        public FlyRow[] More = new FlyRow[0];
        public double[] SparkH = new double[0];
        public string HintH = "";
        public double Num, Pct = double.NaN;
        static readonly Regex OpenRe = new Regex("^\\?open=[a-z]{1,20}$");
        public Color Color = Color.FromArgb(0x22, 0xd3, 0xee), SubColor = Color.Empty, Color2 = Color.Empty;
        public double[] Spark = new double[0], Spark2 = new double[0];

        public static FlyTile From(Dictionary<string, object> d)
        {
            if (d == null) return null;
            var t = new FlyTile { Label = T.Clip(J.Str(d, "label", ""), 24), Value = T.Clip(J.Str(d, "value", ""), 16), Sub = T.Clip(J.Str(d, "sub", ""), 48) };
            if (t.Label.Length == 0) return null;
            t.Num = J.Num(d, "num", 0);
            if (double.IsNaN(t.Num) || double.IsInfinity(t.Num)) t.Num = 0;
            double p = J.Num(d, "pct", double.NaN);
            if (!double.IsNaN(p) && !double.IsInfinity(p)) t.Pct = Math.Max(0, Math.Min(1, p));
            t.Color = Gauge.Hex(J.Str(d, "color", ""), t.Color);
            t.SubColor = Gauge.Hex(J.Str(d, "subColor", ""), Color.Empty);
            t.Color2 = Gauge.Hex(J.Str(d, "color2", ""), Color.Empty);
            t.Spark = Series(J.Arr(d, "spark"));
            t.Spark2 = Series(J.Arr(d, "spark2"));
            var open = J.Str(d, "open", "");
            if (OpenRe.IsMatch(open)) t.Open = open;
            t.Hint = T.Clip(J.Str(d, "hint", ""), 60);
            t.SparkH = Series(J.Arr(d, "sparkH"));
            t.HintH = T.Clip(J.Str(d, "hintH", ""), 60);
            var more = J.Arr(d, "more");
            if (more != null)
                t.More = more.Take(3).Select(o => o as Dictionary<string, object>).Where(o => o != null)
                    .Select(o =>
                    {
                        var r = new FlyRow { K = T.Clip(J.Str(o, "k", ""), 20).Trim(), V = T.Clip(J.Str(o, "v", ""), 24).Trim(), C = Gauge.Hex(J.Str(o, "c", ""), Color.Empty) };
                        var id = J.Str(o, "id", "");
                        if (id.StartsWith("fly:") && JumpList.IdRe.IsMatch(id)) { r.Id = id; r.Tip = T.Clip(J.Str(o, "tip", ""), 60); }
                        return r;
                    })
                    .Where(r => r.V.Length > 0).ToArray();
            return t;
        }

        static double[] Series(object[] a)
        {
            if (a == null) return new double[0];
            return a.Skip(Math.Max(0, a.Length - 90)).Select(o =>
            {
                double v = 0;
                try { if (o != null && !(o is string)) v = Convert.ToDouble(o); } catch { }
                return double.IsNaN(v) || double.IsInfinity(v) ? 0 : Math.Max(0, Math.Min(1, v));
            }).ToArray();
        }
    }

    sealed class FlyDetail
    {
        public string Title = "", Sub = "", Hint = "";
        public FlyTile[] Tiles = new FlyTile[0];
        public string[] Notes = new string[0];
        public string Art = "";

        static readonly Regex ArtRe = new Regex("^[a-z0-9-]{1,32}$");

        public static FlyDetail From(Dictionary<string, object> d)
        {
            if (d == null) return null;
            var arr = J.Arr(d, "tiles");
            var f = new FlyDetail { Title = T.Clip(J.Str(d, "title", ""), 40), Sub = T.Clip(J.Str(d, "sub", ""), 60), Hint = T.Clip(J.Str(d, "hint", ""), 60) };
            f.Tiles = arr == null ? new FlyTile[0] : arr.Take(8).Select(o => FlyTile.From(o as Dictionary<string, object>)).Where(t => t != null).ToArray();
            var notes = J.Arr(d, "notes");
            f.Notes = notes == null ? new string[0] : notes.Take(6).Select(o => T.Clip(o as string ?? "", 60).Trim()).Where(s => s.Length > 0).ToArray();
            var art = J.Str(d, "art", "") ?? "";
            f.Art = ArtRe.IsMatch(art) ? art : "";
            return f.Tiles.Length > 0 ? f : null;
        }
    }

    sealed class GaugeSwap
    {
        public sealed class Item { public string Id = "", Name = ""; public Color Color = Color.Empty; }
        public Item[] Items = new Item[0];
        public int Active;

        static readonly Regex IdRe = new Regex("^[a-z]{1,16}$");

        public static GaugeSwap From(Dictionary<string, object> d)
        {
            var arr = d == null ? null : J.Arr(d, "list");
            if (arr == null) return null;
            var items = arr.Take(3).Select(o => o as Dictionary<string, object>).Where(o => o != null)
                .Select(o => new Item { Id = J.Str(o, "id", "") ?? "", Name = T.Clip(J.Str(o, "name", ""), 12), Color = Gauge.Hex(J.Str(o, "color", ""), Color.Gray) })
                .Where(i => IdRe.IsMatch(i.Id) && i.Name.Length > 0).ToArray();
            int active = Array.FindIndex(items, i => i.Id == J.Str(d, "active", ""));
            return items.Length > 1 && active >= 0 ? new GaugeSwap { Items = items, Active = active } : null;
        }

        public Item Next { get { return Items[(Active + 1) % Items.Length]; } }
    }

    sealed class TaskbarGauges : NativeWindow
    {
        [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
        [StructLayout(LayoutKind.Sequential)] struct SIZE { public int cx, cy; }
        [StructLayout(LayoutKind.Sequential)] struct POINT { public int x, y; }
        [StructLayout(LayoutKind.Sequential, Pack = 1)] struct BLEND { public byte Op, Flags, Alpha, Format; }
        [StructLayout(LayoutKind.Sequential)] struct BMIH { public int Size, Width, Height; public short Planes, Bits; public int Compression, SizeImage, XPels, YPels, Used, Important; }
        [StructLayout(LayoutKind.Sequential)] struct TRACK { public int Size, Flags; public IntPtr Hwnd; public int Hover; }

        [DllImport("user32.dll")] static extern IntPtr FindWindow(string c, string n);
        [DllImport("user32.dll")] static extern IntPtr FindWindowEx(IntPtr p, IntPtr after, string c, string n);
        [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
        [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
        [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr h);
        [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
        [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, int flags);
        [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
        [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
        [DllImport("user32.dll")] static extern bool TrackMouseEvent(ref TRACK t);
        [DllImport("user32.dll")] static extern IntPtr LoadCursor(IntPtr inst, IntPtr id);
        [DllImport("user32.dll")] static extern IntPtr SetCursor(IntPtr c);
        [DllImport("user32.dll", SetLastError = true)] static extern bool UpdateLayeredWindow(IntPtr h, IntPtr dst, IntPtr pt, ref SIZE sz, IntPtr src, ref POINT ptSrc, int key, ref BLEND b, int flags);
        [DllImport("user32.dll")] static extern bool SystemParametersInfo(int action, int param, out bool value, int ini);
        [DllImport("user32.dll", EntryPoint = "UpdateLayeredWindow")] static extern bool UpdateLayeredAt(IntPtr h, IntPtr dst, ref POINT pt, ref SIZE sz, IntPtr src, ref POINT ptSrc, int key, ref BLEND b, int flags);
        [DllImport("user32.dll", EntryPoint = "UpdateLayeredWindow")] static extern bool UpdateLayeredMove(IntPtr h, IntPtr dst, ref POINT pt, IntPtr sz, IntPtr src, IntPtr ptSrc, int key, ref BLEND b, int flags);
        [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
        [DllImport("user32.dll")] static extern uint GetDoubleClickTime();
        [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
        [DllImport("gdi32.dll")] static extern IntPtr CreateDIBSection(IntPtr dc, ref BMIH bmi, int usage, out IntPtr bits, IntPtr section, int offset);
        [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr o);
        [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
        [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr o);

        const int WM_APP_DATA = 0x8001, WM_APP_STOP = 0x8002;
        const int WS_CHILD = 0x40000000, WS_CLIPSIBLINGS = 0x04000000, WS_EX_LAYERED = 0x00080000, WS_EX_NOACTIVATE = 0x08000000, WS_EX_NOPARENTNOTIFY = 0x4;
        const int SWP_NOACTIVATE = 0x0010, SWP_SHOWWINDOW = 0x0040;
        const double ROLL_MS = 320, COLOR_MS = 300, SCROLL_MS = 450, BAR_TAU = 0.11, STALE_S = 8;
        const int HIST = 18;
        const double FLY_DELAY_MS = 320, FLY_OPEN_MS = 260, FLY_CLOSE_MS = 140, FLY_STAGGER_MS = 40, FLY_TILE_MS = 300, FLY_GRACE_MS = 260;

        sealed class Roll
        {
            public string Text = "", Old = "", Tmpl = "";
            public double Value;
            public int Dir = 1;
            public DateTime At = DateTime.MinValue;

            public bool Set(string text, double value, bool animate, DateTime now)
            {
                bool roll = false;
                if (text != Text)
                {
                    roll = animate && Text.Length > 0 && text.Length > 0;
                    Old = roll ? Text : "";
                    Dir = value >= Value ? 1 : -1;
                    At = roll ? now : DateTime.MinValue;
                    Text = text;
                }
                Value = value;
                return roll;
            }

            public bool Rolling(DateTime now) { return Old.Length > 0 && (now - At).TotalMilliseconds < ROLL_MS; }
        }

        sealed class Tint
        {
            public Color From, To;
            public DateTime At = DateTime.MinValue;

            public Tint(Color c) { From = c; To = c; }

            public bool Set(Color c, bool animate, DateTime now, Func<Color, Color> resolve)
            {
                if (c == To) return false;
                From = animate ? Current(now, resolve) : c;
                To = c;
                At = animate ? now : DateTime.MinValue;
                return animate;
            }

            public Color Current(DateTime now, Func<Color, Color> resolve)
            {
                var to = resolve(To);
                double t = (now - At).TotalMilliseconds / COLOR_MS;
                if (t >= 1) return to;
                var from = resolve(From);
                return Gfx.Mix(from, to, Ease(t));
            }

            public bool Moving(DateTime now) { return (now - At).TotalMilliseconds < COLOR_MS; }
        }

        sealed class Slot
        {
            public string Label = "";
            public readonly Roll Main = new Roll(), Extra = new Roll();
            public Tint Tone, ExTone, Tone2;
            public double Target, Shown;
            public bool Spark, Auto, Second;
            public readonly double[] Hist = new double[HIST], Hist2 = new double[HIST];
            public int Count;
            public DateTime ScrollAt = DateTime.MinValue;
            public double Top = 1, TopShown = 1;
            public double Peak;
            public float Width;
            public string[] CountIcons;
            public Roll[] CountNums;
            public Tint[] CountTones;
            public bool[] CountStrong;

            public void Push(double v, double v2)
            {
                if (Count < HIST) { Hist[Count] = v; Hist2[Count] = v2; Count++; }
                else
                {
                    Array.Copy(Hist, 1, Hist, 0, HIST - 1);
                    Array.Copy(Hist2, 1, Hist2, 0, HIST - 1);
                    Hist[HIST - 1] = v;
                    Hist2[HIST - 1] = v2;
                }
                double peak = 0;
                for (int i = 0; i < Count; i++)
                {
                    peak = Math.Max(peak, Hist[i]);
                    if (Second) peak = Math.Max(peak, Hist2[i]);
                }
                Peak = peak;
                if (Auto)
                {
                    Top = peak > 0 ? Math.Max(peak * 1.15, 1e-9) : 0;
                    if (Top <= 0 || TopShown <= 0) TopShown = Top;
                }
                else Top = peak <= 0.22 ? 0.25 : peak <= 0.45 ? 0.5 : 1;
            }

            public double Frac(double v)
            {
                if (Auto) return TopShown > 1e-9 ? Math.Max(0, Math.Min(1, v / TopShown)) : 0;
                return Math.Max(0, Math.Min(1, v / Math.Max(0.05, TopShown)));
            }
        }

        readonly Action<string> onClick;
        readonly Action onMenu;
        readonly Action<string> onAct;
        readonly Func<int> leftOf;
        readonly Action<bool> onPeek;
        readonly object gate = new object();
        volatile int shownWidth;
        readonly Thread thread;
        Gauge[] pending;
        GaugeLook pendingLook = new GaugeLook();
        string pendingOpen = "";
        FlyDetail pendingDetail;
        GaugeSwap pendingSwap;
        bool hasPending, stopping;
        volatile IntPtr postTo = IntPtr.Zero;

        System.Windows.Forms.Timer frame, slow;
        Slot[] slots = new Slot[0];
        string open = "", chart = "area", motion = "roll";
        DateTime lastData = DateTime.MinValue, lastFrame, lastTheme = DateTime.MinValue, createFailed = DateTime.MinValue;
        IntPtr taskbar = IntPtr.Zero;
        bool light, hover, down, shown, animate = true, failLogged, remeasure, rows, compact;
        double scale = 1;
        int winX = int.MinValue, winW, winH;
        Font labelFont, valueFont, bigFont;
        float labelCol, valueCol, extraCol;
        IntPtr memDc = IntPtr.Zero, dib = IntPtr.Zero, oldObj = IntPtr.Zero;
        Bitmap surface;
        Graphics gfx;
        int surfW, surfH;
        readonly Dictionary<string, float> advances = new Dictionary<string, float>();
        StringFormat measureFmt;

        sealed class FlyWindow : NativeWindow
        {
            readonly TaskbarGauges owner;
            public FlyWindow(TaskbarGauges o) { owner = o; }
            protected override void WndProc(ref Message m)
            {
                if (!owner.FlyMessage(ref m)) base.WndProc(ref m);
            }
        }

        sealed class Surface
        {
            public IntPtr Dc = IntPtr.Zero, Dib = IntPtr.Zero, Old = IntPtr.Zero;
            public Bitmap Bmp;
            public Graphics G;
            public int W, H;

            public void Ensure(int w, int h)
            {
                if (Bmp != null && W == w && H == h) return;
                Free();
                var bi = new BMIH { Size = 40, Width = w, Height = -h, Planes = 1, Bits = 32 };
                IntPtr bits;
                Dc = CreateCompatibleDC(IntPtr.Zero);
                Dib = CreateDIBSection(Dc, ref bi, 0, out bits, IntPtr.Zero, 0);
                if (Dib == IntPtr.Zero) { DeleteDC(Dc); Dc = IntPtr.Zero; return; }
                Old = SelectObject(Dc, Dib);
                Bmp = new Bitmap(w, h, w * 4, System.Drawing.Imaging.PixelFormat.Format32bppPArgb, bits);
                G = Graphics.FromImage(Bmp);
                G.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
                G.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
                G.PixelOffsetMode = System.Drawing.Drawing2D.PixelOffsetMode.HighQuality;
                W = w;
                H = h;
            }

            public Bitmap Copy()
            {
                var b = new Bitmap(W, H, PixelFormat.Format32bppPArgb);
                using (var g = Graphics.FromImage(b)) CopyPixels(g, Bmp, new Rectangle(0, 0, W, H), Point.Empty);
                return b;
            }

            public void Free()
            {
                if (G != null) { G.Dispose(); G = null; }
                if (Bmp != null) { Bmp.Dispose(); Bmp = null; }
                if (Dc != IntPtr.Zero) { SelectObject(Dc, Old); DeleteDC(Dc); Dc = IntPtr.Zero; }
                if (Dib != IntPtr.Zero) { DeleteObject(Dib); Dib = IntPtr.Zero; }
                W = H = 0;
            }
        }

        GaugeSwap swap;
        System.Windows.Forms.Timer clickTimer;
        Bitmap swapOld, flyOld;
        DateTime swapAt = DateTime.MinValue, revealAt = DateTime.MinValue;
        int swapDir = 1, swapFrom, flySeg = -1;
        bool flyOldLow;
        const int SWAP_MS = 300, FLY_SWAP_MS = 240, CLICK_MAX_MS = 500, HOLD_MS = 5000, HOLD_QUIET_MS = 1000, HOLD_TURNS = 6, HOLD_WAIT_MS = 1000, DRAIN_MS = 300;
        const double HOLD_DOT = 0.6;
        DateTime holdAt = DateTime.MinValue, holdSent = DateTime.MinValue, drainAt = DateTime.MinValue;
        POINT holdPt;
        int holdLeft;
        double holdFill, drainFrom, holdDot;
        Bitmap segBase;
        Point segAt;

        FlyDetail detail;
        FlyWindow fly;
        readonly Surface flySurf = new Surface();
        System.Windows.Forms.Timer flyTimer;
        int flyState;
        DateTime flyAt, hoverAt = DateTime.MinValue, outsideAt = DateTime.MinValue;
        bool flyBelow, flyDirty, flySuppressed, flyDown, peekOn;
        RECT card;
        int flyM, flyAlpha = -1, flyDy = int.MinValue;
        Roll[] flyRolls = new Roll[0];
        Font flyTitleFont, flyValueFont, flySubFont, flyLabelFont, flyRowFont;
        int flyHover = -1;
        double[] flyHov = new double[0];
        DateTime flyHovAt = DateTime.MinValue;
        const int FLY_HOVER_MS = 140;
        PointF flyMouse, flyGlow;
        bool flyGlowOn, flyRingOn;
        DateTime flyEnterAt = DateTime.MinValue, flyLeftAt = DateTime.MinValue;
        const int FLY_SHEEN_MS = 760, FLY_PULSE_MS = 1900, FLY_RING_MS = 950;
        int footKey;
        string footPrev = "";
        Color footPrevDot = Color.Empty;
        bool[] flyFlip = new bool[0];
        double[] flyFlipK = new double[0];
        DateTime flyFlipAt = DateTime.MinValue;
        const int FLY_FLIP_MS = 300;
        int flyRowTile = -1, flyRowIdx = -1;
        RectangleF[][] flyRowRc = new RectangleF[0][];
        bool[] flyHour = new bool[0];
        DateTime[] flyHourAt = new DateTime[0];
        int flyWheel;
        const int FLY_RANGE_MS = 420;
        DateTime footAt = DateTime.MinValue;
        const int FLY_FOOT_MS = 340;
        Bitmap artSrc, artBlur;
        TextureBrush artCard;
        string artName = "", artSrcKey = "", artKey = "";

        public TaskbarGauges(Action<string> onClick, Action onMenu, Func<int> leftOf = null, Action<bool> onPeek = null, Action<string> onAct = null)
        {
            this.onAct = onAct;
            this.onClick = onClick;
            this.onMenu = onMenu;
            this.leftOf = leftOf;
            this.onPeek = onPeek;
            thread = new Thread(Run) { IsBackground = true, Name = "taskbar" };
            thread.SetApartmentState(ApartmentState.STA);
            thread.Start();
        }

        public int Taken { get { return shownWidth; } }

        public void Update(Gauge[] items, string openPath, GaugeLook look, FlyDetail flyDetail = null, GaugeSwap swapTo = null)
        {
            lock (gate) { pendingSwap = swapTo; pending = items; pendingOpen = openPath ?? ""; pendingLook = look ?? new GaugeLook(); pendingDetail = flyDetail; hasPending = true; }
            var h = postTo;
            if (h != IntPtr.Zero) PostMessage(h, WM_APP_DATA, IntPtr.Zero, IntPtr.Zero);
        }

        public void Dispose()
        {
            lock (gate) stopping = true;
            var h = postTo;
            if (h != IntPtr.Zero) PostMessage(h, WM_APP_STOP, IntPtr.Zero, IntPtr.Zero);
        }

        void Run()
        {
            try
            {
                frame = new System.Windows.Forms.Timer { Interval = 30 };
                frame.Tick += (s, e) => Frame();
                slow = new System.Windows.Forms.Timer { Interval = 1000 };
                slow.Tick += (s, e) => Check();
                slow.Start();
                flyTimer = new System.Windows.Forms.Timer { Interval = 30 };
                flyTimer.Tick += (s, e) => FlyTick();
                clickTimer = new System.Windows.Forms.Timer();
                clickTimer.Tick += (s, e) => { clickTimer.Stop(); OpenPanel(); };
                Check();
                Application.Run();
            }
            catch (Exception e) { Log.Host("Taskbar: " + e.Message); }
            finally
            {
                try
                {
                    frame.Dispose();
                    slow.Dispose();
                    if (flyTimer != null) flyTimer.Dispose();
                    if (clickTimer != null) clickTimer.Dispose();
                    DropOld(ref swapOld);
                    DropOld(ref flyOld);
                    DropOld(ref segBase);
                    SetPeek(false);
                    if (fly != null && fly.Handle != IntPtr.Zero) fly.DestroyHandle();
                    flySurf.Free();
                    DropArt(true);
                    if (Handle != IntPtr.Zero) DestroyHandle();
                    FreeSurface();
                    FreeFonts();
                    if (measureFmt != null) measureFmt.Dispose();
                }
                catch { }
            }
        }

        protected override void OnHandleChange()
        {
            postTo = Handle;
            if (Handle == IntPtr.Zero) { shown = false; winX = int.MinValue; }
        }

        void Check()
        {
            bool stop;
            lock (gate) stop = stopping;
            if (stop) { Application.ExitThread(); return; }
            Pull();
            var tb = FindWindow("Shell_TrayWnd", null);
            if (Handle != IntPtr.Zero && (tb == IntPtr.Zero || tb != taskbar || !IsWindow(Handle) || GetParent(Handle) != tb)) DestroyHandle();
            bool want = slots.Length > 0 && (DateTime.Now - lastData).TotalSeconds < STALE_S;
            if (!want)
            {
                HideFlyNow();
                if (shown) { ShowWindow(Handle, 0); shown = false; shownWidth = 0; }
                return;
            }
            if (Handle == IntPtr.Zero && tb != IntPtr.Zero && (DateTime.Now - createFailed).TotalSeconds > 30) Create(tb);
            if ((DateTime.Now - lastTheme).TotalSeconds >= 5) ReadTheme();
            Place(false);
        }

        void Create(IntPtr tb)
        {
            try
            {
                taskbar = tb;
                var cp = new CreateParams { Caption = "", Parent = tb, Style = WS_CHILD | WS_CLIPSIBLINGS, ExStyle = WS_EX_LAYERED | WS_EX_NOACTIVATE | WS_EX_NOPARENTNOTIFY, X = 0, Y = 0, Width = 1, Height = 1 };
                CreateHandle(cp);
                winX = int.MinValue;
            }
            catch (Exception e)
            {
                createFailed = DateTime.Now;
                if (!failLogged) Log.Host("Taskbar: could not add the gauges (" + e.Message + ")");
                failLogged = true;
            }
        }

        void ReadTheme()
        {
            lastTheme = DateTime.Now;
            bool now = false;
            try { now = Convert.ToInt32(Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "SystemUsesLightTheme", 0) ?? 0) == 1; }
            catch { }
            bool anim;
            animate = !SystemParametersInfo(0x1042, 0, out anim, 0) || anim;
            if (now != light) { light = now; Render(); }
        }

        void Pull()
        {
            Gauge[] items;
            string openPath;
            GaugeLook look;
            FlyDetail det;
            GaugeSwap sw;
            lock (gate)
            {
                if (!hasPending) return;
                hasPending = false;
                items = pending;
                openPath = pendingOpen;
                look = pendingLook ?? new GaugeLook();
                det = pendingDetail;
                sw = pendingSwap;
            }
            bool swapped = sw != null && swap != null && sw.Items[sw.Active].Id != swap.Items[swap.Active].Id;
            if (swapped) { KeepOld(sw); holdDot = holdFill * HOLD_DOT; EndHold(); }
            if ((sw == null) != (swap == null)) remeasure = true;
            swap = sw;
            detail = det;
            if (flyState != 0)
            {
                if (det == null || items == null || items.Length == 0) HideFlyNow();
                else FlyData(swapped);
            }
            open = openPath;
            chart = look.Chart;
            motion = look.Motion;
            lastData = DateTime.Now;
            if (items == null || items.Length == 0) { slots = new Slot[0]; return; }
            var now = DateTime.Now;
            bool anim = Anim;
            bool same = !swapped && items.Length == slots.Length;
            for (int i = 0; same && i < items.Length; i++)
                same = items[i].Label == slots[i].Label && items[i].Auto == slots[i].Auto && items[i].HasValue2 == slots[i].Second
                    && SameCounts(items[i].Counts, slots[i].CountIcons);
            if (!same)
            {
                slots = items.Select(g => NewSlot(g)).ToArray();
                remeasure = true;
                Place(false);
                Render();
                if (swapOld != null) StartFrames();
                return;
            }
            bool moving = false;
            for (int i = 0; i < items.Length; i++)
            {
                var g = items[i];
                var s = slots[i];
                moving |= s.Main.Set(g.Text, g.Value, anim, now);
                moving |= s.Extra.Set(g.Extra, g.ExtraValue, anim, now);
                if (Template(s.Main.Text, 3) != s.Main.Tmpl || Template(s.Extra.Text, 2) != s.Extra.Tmpl || s.Spark != g.Spark) remeasure = true;
                s.Spark = g.Spark;
                if (s.Spark)
                {
                    s.Push(s.Auto ? g.Value : Fraction(g), !s.Second ? 0 : s.Auto ? g.Value2 : Fraction2(g));
                    if (anim && Charted(s)) { s.ScrollAt = now; moving = true; }
                    if (!anim) s.TopShown = s.Top;
                }
                s.Target = s.Auto ? (s.Peak > 0 ? Math.Max(0, Math.Min(1, g.Value / s.Peak)) : 0) : Fraction(g);
                if (!anim || Charted(s)) s.Shown = s.Target;
                else if (Math.Abs(s.Target - s.Shown) * Math.Max(1, s.Width) >= 0.4) moving = true;
                moving |= s.Tone.Set(g.Color, anim, now, Resolve);
                moving |= s.ExTone.Set(g.ExtraColor, anim, now, Resolve);
                moving |= s.Tone2.Set(g.Color2, anim, now, Resolve);
                if (g.Counts != null)
                    for (int j = 0; j < g.Counts.Length; j++)
                    {
                        var c = g.Counts[j];
                        string t = c.N.ToString(System.Globalization.CultureInfo.InvariantCulture);
                        if (Template(t, 1) != Template(s.CountNums[j].Text, 1)) remeasure = true;
                        moving |= s.CountNums[j].Set(t, c.N, anim, now);
                        moving |= s.CountTones[j].Set(CountColor(c), anim, now, Resolve);
                        s.CountStrong[j] = c.Strong;
                    }
                if (s.Auto && Math.Abs(s.Top - s.TopShown) > 0.003 * Math.Max(s.Top, s.TopShown)) moving |= anim;
            }
            Place(false);
            Render();
            if (moving) StartFrames();
        }

        void StartFrames()
        {
            if (frame.Enabled) return;
            lastFrame = DateTime.Now;
            frame.Interval = swapOld != null ? 16 : 30;
            frame.Start();
        }

        static void DropOld(ref Bitmap b)
        {
            if (b != null) { b.Dispose(); b = null; }
        }

        void KeepOld(GaugeSwap next)
        {
            DropOld(ref swapOld);
            swapFrom = swap.Active;
            swapDir = next.Active > swap.Active ? 1 : -1;
            if (!Anim || !shown || Handle == IntPtr.Zero || winW <= 0 || winH <= 0 || slots.Length == 0) return;
            swapOld = Content(DateTime.Now);
            swapAt = DateTime.Now;
        }

        Bitmap Content(DateTime now)
        {
            var b = new Bitmap(winW, winH, PixelFormat.Format32bppPArgb);
            using (var g = Graphics.FromImage(b))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
                g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                DrawSlots(g, light ? 0 : 255, now);
            }
            return b;
        }

        void DrawSlots(Graphics g, int fg, DateTime now)
        {
            if (rows) RenderRows(g, fg, now);
            else RenderColumns(g, fg, now);
        }

        static void DrawFaded(Graphics g, Bitmap b, float x, float y, double alpha)
        {
            if (alpha <= 0.01) return;
            using (var ia = new ImageAttributes())
            {
                ia.SetColorMatrix(new ColorMatrix { Matrix33 = (float)Math.Min(1, alpha) });
                g.DrawImage(b, new[] { new PointF(x, y), new PointF(x + b.Width, y), new PointF(x, y + b.Height) }, new RectangleF(0, 0, b.Width, b.Height), GraphicsUnit.Pixel, ia);
            }
        }

        void DrawPager(Graphics g, int fg, double t)
        {
            float w = S(3), tall = S(10), gap = S(4);
            double pos = swapFrom + (swap.Active - swapFrom) * t;
            int n = swap.Items.Length;
            var near = new double[n];
            for (int i = 0; i < n; i++)
            {
                near[i] = Math.Max(0, 1 - Math.Abs(i - pos));
                if (i == swap.Active) near[i] = Math.Max(near[i], holdDot);
                if (swap.Items[i].Id == swap.Next.Id) near[i] = Math.Max(near[i], holdFill * HOLD_DOT);
            }
            float y = (float)(winH - (w * n + (tall - w) * near.Sum() + gap * (n - 1))) / 2, x = (float)Math.Round(S(6));
            var dim = Color.FromArgb(light ? 70 : 84, fg, fg, fg);
            for (int i = 0; i < n; i++)
            {
                float h = w + (tall - w) * (float)near[i];
                using (var b = new SolidBrush(Gfx.Mix(dim, swap.Items[i].Color, near[i])))
                using (var p = Gfx.Round(new RectangleF(x, y, w, h), w / 2))
                    g.FillPath(b, p);
                y += h + gap;
            }
        }

        void OpenPanel()
        {
            flySuppressed = true;
            HideFlyNow();
            onClick(open);
        }

        void SwapNow()
        {
            if (swap == null || onAct == null) return;
            flySuppressed = false;
            onAct("agent:" + swap.Next.Id);
            if (flyState != 0 || detail == null || flyTimer.Enabled) return;
            hoverAt = DateTime.Now;
            flyTimer.Interval = 30;
            flyTimer.Start();
        }

        void EndHold()
        {
            holdAt = holdSent = drainAt = DateTime.MinValue;
            if (holdFill <= 0) return;
            holdFill = 0;
            flyDirty = true;
            Render();
        }

        double HoldT(DateTime now)
        {
            if (holdSent != DateTime.MinValue)
            {
                if ((now - holdSent).TotalMilliseconds < HOLD_WAIT_MS) return 1;
                holdSent = DateTime.MinValue;
                holdAt = now;
            }
            double ms = (now - holdAt).TotalMilliseconds;
            if (ms < HOLD_MS) return Math.Max(0, (ms - HOLD_QUIET_MS) / (HOLD_MS - HOLD_QUIET_MS));
            holdLeft--;
            holdSent = now;
            onAct("agent:" + swap.Next.Id);
            return 1;
        }

        void Drain(DateTime now)
        {
            if (drainAt == DateTime.MinValue) { drainAt = now; drainFrom = holdFill; }
            double t = Anim ? Math.Min(1, (now - drainAt).TotalMilliseconds / (DRAIN_MS * (1 + drainFrom))) : 1;
            holdFill = drainFrom * (1 - t * t * (3 - 2 * t));
            if (t >= 1) { holdFill = 0; drainAt = DateTime.MinValue; }
        }

        bool StepHold(POINT p, DateTime now)
        {
            double t = 0;
            if (swap == null || onAct == null || down || flySuppressed || clickTimer.Enabled || (flyState != 1 && detail != null) || !OverGauges(p))
            {
                holdAt = holdSent = DateTime.MinValue;
                holdLeft = HOLD_TURNS;
            }
            else
            {
                if (p.x != holdPt.x || p.y != holdPt.y) { holdPt = p; holdLeft = HOLD_TURNS; }
                if (holdAt == DateTime.MinValue) holdAt = holdFill > 0 ? now.AddMilliseconds(-HOLD_QUIET_MS - holdFill * (HOLD_MS - HOLD_QUIET_MS)) : now;
                if (holdLeft <= 0 && holdSent == DateTime.MinValue) holdAt = now;
                t = HoldT(now);
            }
            if (Anim && t > 0) { holdFill = t; drainAt = DateTime.MinValue; }
            else if (holdFill > 0) Drain(now);
            else return false;
            Render();
            return true;
        }

        static Slot NewSlot(Gauge g)
        {
            var s = new Slot { Label = g.Label, Spark = g.Spark, Auto = g.Auto, Second = g.HasValue2, Tone = new Tint(g.Color), ExTone = new Tint(g.ExtraColor), Tone2 = new Tint(g.Color2) };
            s.Main.Set(g.Text, g.Value, false, DateTime.Now);
            s.Extra.Set(g.Extra, g.ExtraValue, false, DateTime.Now);
            if (g.Counts != null)
            {
                int n = g.Counts.Length;
                s.CountIcons = g.Counts.Select(c => c.Icon).ToArray();
                s.CountNums = new Roll[n];
                s.CountTones = new Tint[n];
                s.CountStrong = new bool[n];
                for (int j = 0; j < n; j++)
                {
                    s.CountNums[j] = new Roll();
                    s.CountNums[j].Set(g.Counts[j].N.ToString(System.Globalization.CultureInfo.InvariantCulture), g.Counts[j].N, false, DateTime.Now);
                    s.CountTones[j] = new Tint(CountColor(g.Counts[j]));
                    s.CountStrong[j] = g.Counts[j].Strong;
                }
            }
            if (g.Auto)
            {
                for (int i = 0; i < HIST - 2; i++) s.Push(0, 0);
                s.Push(g.Value, g.HasValue2 ? g.Value2 : 0);
                s.Target = s.Shown = s.Peak > 0 ? Math.Max(0, Math.Min(1, g.Value / s.Peak)) : 0;
            }
            else
            {
                s.Target = s.Shown = Fraction(g);
                double f2 = g.HasValue2 ? Fraction2(g) : 0;
                for (int i = 0; i < HIST - 1; i++) s.Push(s.Target, f2);
            }
            s.TopShown = s.Top;
            return s;
        }

        static double Fraction(Gauge g) { return Math.Max(0, Math.Min(1, g.Value / g.Max)); }
        static double Fraction2(Gauge g) { return Math.Max(0, Math.Min(1, g.Value2 / g.Max)); }

        static bool SameCounts(GaugeCount[] a, string[] b)
        {
            if (a == null || b == null) return a == null && b == null;
            if (a.Length != b.Length) return false;
            for (int i = 0; i < a.Length; i++) if (a[i].Icon != b[i]) return false;
            return true;
        }

        static Color CountColor(GaugeCount c) { return c.N > 0 ? c.Color : Color.Empty; }

        bool Anim { get { return animate && motion != "off"; } }

        bool Charted(Slot s) { return s.Spark && chart != "bar" && (rows || ColChartH() > 0); }

        float ColChartH()
        {
            if (rows || compact || chart == "bar" || labelFont == null || bigFont == null || winH <= 0) return 0;
            float h = Math.Min(S(9), winH - (labelFont.GetHeight() + bigFont.GetHeight() + S(3)) - S(4));
            return h >= S(5) ? (float)Math.Floor(h) : 0;
        }

        static double Ease(double t) { return Gfx.EaseOut(t); }

        static string Template(string text, int digits) { return Regex.Replace(text, @"\d+", m => new string('0', Math.Max(digits, m.Length))); }

        Color Resolve(Color c)
        {
            if (!c.IsEmpty) return c;
            int fg = light ? 0 : 255;
            return Color.FromArgb(light ? 165 : 178, fg, fg, fg);
        }

        void Place(bool force)
        {
            if (Handle == IntPtr.Zero || slots.Length == 0) return;
            RECT rt, rn, rb;
            if (!GetWindowRect(taskbar, out rt)) return;
            int tw = rt.R - rt.L, th = rt.B - rt.T;
            var tray = FindWindowEx(taskbar, IntPtr.Zero, "TrayNotifyWnd", null);
            int right = tray != IntPtr.Zero && GetWindowRect(tray, out rn) ? rn.L - rt.L : tw;
            var rebar = FindWindowEx(taskbar, IntPtr.Zero, "ReBarWindow32", null);
            int apps = rebar != IntPtr.Zero && GetWindowRect(rebar, out rb) ? rb.R - rt.L : 0;
            uint dpi = 96;
            try { dpi = GetDpiForWindow(taskbar); } catch { }
            double sc = dpi >= 96 ? dpi / 96.0 : 1;
            if (Math.Abs(sc - scale) > 0.01 || labelFont == null) { scale = sc; MakeFonts(); force = true; }
            bool r = slots.Length <= 2 && th >= 40 * scale, c = !r && th < 40 * scale;
            if (r != rows || c != compact) { rows = r; compact = c; force = true; }
            if (force || remeasure) { Measure(); remeasure = false; }
            int w = Width();
            int shift = 0;
            if (leftOf != null) { try { shift = leftOf(); } catch { shift = 0; } }
            int x = right - shift - w - (int)Math.Round(4 * scale);
            bool fits = tw > th && x > apps + 8 * scale;
            if (!fits)
            {
                if (shown) { ShowWindow(Handle, 0); shown = false; shownWidth = 0; }
                return;
            }
            if (x != winX || w != winW || th != winH || !shown)
            {
                winX = x; winW = w; winH = th;
                SetWindowPos(Handle, IntPtr.Zero, x, 0, w, th, SWP_NOACTIVATE | SWP_SHOWWINDOW);
                shown = true;
                Render();
            }
            shownWidth = w + (int)Math.Round(6 * scale);
        }

        void MakeFonts()
        {
            FreeFonts();
            labelFont = MakeFont(10 * scale, "Segoe UI Variable Small Semibol", "Segoe UI Semibold");
            valueFont = MakeFont(12.5 * scale, "Segoe UI Variable Text Semibold", "Segoe UI Semibold");
            bigFont = MakeFont(14 * scale, "Segoe UI Variable Text Semibold", "Segoe UI Semibold");
            flyTitleFont = MakeFont(15 * scale, "Segoe UI Variable Display Semib", "Segoe UI Semibold");
            flyValueFont = MakeFont(22 * scale, "Segoe UI Variable Display Semib", "Segoe UI Semibold");
            flySubFont = MakeFont(12.5 * scale, "Segoe UI Variable Text", "Segoe UI");
            flyLabelFont = MakeFont(10.5 * scale, "Segoe UI Variable Small Semibol", "Segoe UI Semibold");
            flyRowFont = MakeFont(12.5 * scale, "Segoe UI Variable Text Semibold", "Segoe UI Semibold");
            advances.Clear();
        }

        static Font MakeFont(double px, params string[] families)
        {
            foreach (var name in families)
            {
                try { return new Font(new FontFamily(name), (float)px, FontStyle.Regular, GraphicsUnit.Pixel); }
                catch (ArgumentException) { }
            }
            return new Font("Segoe UI", (float)px, FontStyle.Bold, GraphicsUnit.Pixel);
        }

        void FreeFonts()
        {
            if (labelFont != null) labelFont.Dispose();
            if (valueFont != null) valueFont.Dispose();
            if (bigFont != null) bigFont.Dispose();
            if (flyTitleFont != null) flyTitleFont.Dispose();
            if (flyValueFont != null) flyValueFont.Dispose();
            if (flySubFont != null) flySubFont.Dispose();
            if (flyLabelFont != null) flyLabelFont.Dispose();
            if (flyRowFont != null) flyRowFont.Dispose();
            labelFont = valueFont = bigFont = flyTitleFont = flyValueFont = flySubFont = flyLabelFont = flyRowFont = null;
        }

        float S(double px) { return (float)(px * scale); }
        float Track { get { return S(0.6); } }
        float Pad { get { return (float)Math.Round(8 * scale); } }
        float PadL { get { return Pad + (swap == null ? 0 : (float)Math.Round(6 * scale)); } }
        float Gap { get { return (float)Math.Round(12 * scale); } }
        float SparkW { get { return (float)Math.Round(38 * scale); } }
        float SparkH { get { return (float)Math.Round(13 * scale); } }
        float BarH { get { return (float)Math.Max(2, Math.Round(3 * scale)); } }
        float G1 { get { return (float)Math.Round(7 * scale); } }
        float G2 { get { return (float)Math.Round(4 * scale); } }
        float G3 { get { return (float)Math.Round(7 * scale); } }
        float CountGap { get { return (float)Math.Round(7 * scale); } }
        static float CountIco(Font f) { return (float)Math.Round(f.Size * 0.72); }

        void Measure()
        {
            using (var probe = new Bitmap(1, 1))
            using (var g = Graphics.FromImage(probe))
            {
                Func<string, Font, float> tw = (t, f) => t.Length == 0 ? 0 : g.MeasureString(t, f, PointF.Empty, StringFormat.GenericTypographic).Width;
                Func<string, float> lw = t => t.Sum(ch => tw(ch.ToString(), labelFont)) + Track * Math.Max(0, t.Length - 1);
                labelCol = valueCol = extraCol = 0;
                float countsNeed = 0;
                Func<Slot, Font, float> groups = (s, f) =>
                {
                    float sum = 0;
                    for (int j = 0; j < s.CountIcons.Length; j++) sum += CountIco(f) + S(3) + tw(Template(s.CountNums[j].Text, 1), f);
                    return sum + CountGap * Math.Max(0, s.CountIcons.Length - 1);
                };
                foreach (var s in slots)
                {
                    s.Main.Tmpl = Template(s.Main.Text, 3);
                    s.Extra.Tmpl = Template(s.Extra.Text, 2);
                    bool counts = s.CountIcons != null;
                    if (rows)
                    {
                        labelCol = Math.Max(labelCol, lw(s.Label));
                        if (counts) countsNeed = Math.Max(countsNeed, groups(s, valueFont));
                        else
                        {
                            valueCol = Math.Max(valueCol, tw(s.Main.Tmpl, valueFont));
                            extraCol = Math.Max(extraCol, tw(s.Extra.Tmpl, valueFont));
                        }
                        s.Width = SparkW;
                    }
                    else
                    {
                        float ex = s.Extra.Tmpl.Length > 0 ? S(5) + tw(s.Extra.Tmpl, labelFont) : 0;
                        float main = counts ? groups(s, bigFont) : tw(s.Main.Tmpl, bigFont);
                        float need = compact ? lw(s.Label) + S(4) + main + ex : Math.Max(lw(s.Label) + ex, main);
                        s.Width = (float)Math.Ceiling(Math.Max(need, 38 * scale));
                    }
                }
                if (rows && countsNeed > SparkW + G2 + valueCol) valueCol = countsNeed - SparkW - G2;
                labelCol = (float)Math.Ceiling(labelCol);
                valueCol = (float)Math.Ceiling(valueCol);
                extraCol = (float)Math.Ceiling(extraCol);
            }
        }

        int Width()
        {
            if (rows) return (int)Math.Ceiling(PadL + Pad + labelCol + G1 + SparkW + G2 + valueCol + (extraCol > 0 ? G3 + extraCol : 0));
            float sum = slots.Sum(s => s.Width);
            return (int)Math.Ceiling(sum + Gap * Math.Max(0, slots.Length - 1) + PadL + Pad);
        }

        void Frame()
        {
            var now = DateTime.Now;
            double dt = Math.Min(0.05, Math.Max(0.001, (now - lastFrame).TotalSeconds));
            lastFrame = now;
            bool moving = false, busy = false;
            double k = 1 - Math.Exp(-dt / BAR_TAU), kTop = 1 - Math.Exp(-dt / (BAR_TAU * 2.5));
            bool anim = Anim;
            foreach (var s in slots)
            {
                if (s.Main.Rolling(now) || s.Extra.Rolling(now) || s.Tone.Moving(now) || s.ExTone.Moving(now) || s.Tone2.Moving(now)) busy = true;
                if (s.CountIcons != null)
                    for (int j = 0; j < s.CountIcons.Length; j++)
                        if (s.CountNums[j].Rolling(now) || s.CountTones[j].Moving(now)) busy = true;
                if (Charted(s) && (now - s.ScrollAt).TotalMilliseconds < SCROLL_MS) moving = true;
                double d = s.Target - s.Shown;
                if (!anim || Math.Abs(d) * Math.Max(1, s.Width) < 0.4) s.Shown = s.Target;
                else { s.Shown += d * k; busy = true; }
                double dTop = s.Top - s.TopShown;
                double near = s.Auto ? 0.003 * Math.Max(s.Top, s.TopShown) : 0.003;
                if (!anim || s.Top <= 0 || Math.Abs(dTop) <= near) s.TopShown = s.Top;
                else { s.TopShown += dTop * kTop; busy = true; }
            }
            bool swapping = swapOld != null;
            if (swapping && (now - swapAt).TotalMilliseconds >= SWAP_MS) DropOld(ref swapOld);
            Render();
            if (!moving && !busy && !swapping) { frame.Stop(); return; }
            int interval = swapOld != null ? 16 : busy ? 30 : 50;
            if (frame.Interval != interval) frame.Interval = interval;
        }

        void EnsureSurface(int w, int h)
        {
            if (surface != null && surfW == w && surfH == h) return;
            FreeSurface();
            var bi = new BMIH { Size = 40, Width = w, Height = -h, Planes = 1, Bits = 32 };
            IntPtr bits;
            memDc = CreateCompatibleDC(IntPtr.Zero);
            dib = CreateDIBSection(memDc, ref bi, 0, out bits, IntPtr.Zero, 0);
            if (dib == IntPtr.Zero) { DeleteDC(memDc); memDc = IntPtr.Zero; return; }
            oldObj = SelectObject(memDc, dib);
            surface = new Bitmap(w, h, w * 4, System.Drawing.Imaging.PixelFormat.Format32bppPArgb, bits);
            gfx = Graphics.FromImage(surface);
            gfx.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            gfx.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
            gfx.PixelOffsetMode = System.Drawing.Drawing2D.PixelOffsetMode.HighQuality;
            surfW = w;
            surfH = h;
        }

        void FreeSurface()
        {
            if (gfx != null) { gfx.Dispose(); gfx = null; }
            if (surface != null) { surface.Dispose(); surface = null; }
            if (memDc != IntPtr.Zero)
            {
                SelectObject(memDc, oldObj);
                DeleteDC(memDc);
                memDc = IntPtr.Zero;
            }
            if (dib != IntPtr.Zero) { DeleteObject(dib); dib = IntPtr.Zero; }
        }

        float Advance(Font f, char c)
        {
            bool flyFont = f == flyValueFont || f == flyTitleFont || f == flySubFont || f == flyLabelFont;
            var key = (f == labelFont ? "l" : f == valueFont ? "v" : f == bigFont ? "b" : f == flyValueFont ? "f" : f == flyTitleFont ? "t" : f == flyLabelFont ? "a" : "s") + c;
            float w;
            if (advances.TryGetValue(key, out w)) return w;
            if (measureFmt == null)
            {
                measureFmt = (StringFormat)StringFormat.GenericTypographic.Clone();
                measureFmt.FormatFlags |= StringFormatFlags.MeasureTrailingSpaces;
            }
            var mg = flyFont && flySurf.G != null ? flySurf.G : (gfx ?? flySurf.G);
            w = mg.MeasureString(c.ToString(), f, PointF.Empty, measureFmt).Width;
            advances[key] = w;
            return w;
        }

        float TextWidth(Font f, string text)
        {
            float w = 0;
            foreach (char c in text) w += Advance(f, c);
            return w;
        }

        static float Ascent(Font f)
        {
            var fam = f.FontFamily;
            return f.Size * fam.GetCellAscent(f.Style) / fam.GetEmHeight(f.Style);
        }

        void Render()
        {
            if (Handle == IntPtr.Zero || !shown || winW <= 0 || winH <= 0) return;
            EnsureSurface(winW, winH);
            if (gfx == null) return;
            var g = gfx;
            var now = DateTime.Now;
            g.Clear(Color.FromArgb(1, 0, 0, 0));
            int fg = light ? 0 : 255;
            if (hover || down)
            {
                int a = light ? (down ? 22 : 14) : (down ? 26 : 18);
                float m = S(4);
                using (var b = new SolidBrush(Color.FromArgb(a, fg, fg, fg)))
                using (var p = Gfx.Round(new RectangleF(m * 0.5f, m, winW - m, winH - m * 2), S(5)))
                    g.FillPath(b, p);
            }
            double st = swapOld == null ? 1 : Ease((now - swapAt).TotalMilliseconds / SWAP_MS);
            if (swapOld == null) DrawSlots(g, fg, now);
            else
                using (var next = Content(now))
                {
                    float far = S(16) * swapDir;
                    DrawFaded(g, swapOld, winW - swapOld.Width, -far * (float)st, 1 - st * 1.7);
                    DrawFaded(g, next, 0, far * (float)(1 - st), st);
                }
            if (swap != null) DrawPager(g, fg, st);
            g.Flush(System.Drawing.Drawing2D.FlushIntention.Sync);
            var size = new SIZE { cx = winW, cy = winH };
            var src = new POINT();
            var blend = new BLEND { Op = 0, Flags = 0, Alpha = 255, Format = 1 };
            UpdateLayeredWindow(Handle, IntPtr.Zero, IntPtr.Zero, ref size, memDc, ref src, 0, ref blend, 2);
        }

        Color LabelColor(int fg) { return Color.FromArgb(light ? 150 : 165, fg, fg, fg); }
        Color ValueColor(int fg) { return Color.FromArgb(light ? 235 : 242, fg, fg, fg); }

        void RenderRows(Graphics g, int fg, DateTime now)
        {
            int n = slots.Length;
            float cap = valueFont.Size * 0.7f;
            float step = (float)Math.Round(17 * scale);
            float first = (float)Math.Round((winH - step * (n - 1) - cap) / 2 + cap);
            float asc = Ascent(valueFont), lasc = Ascent(labelFont), lh = valueFont.GetHeight(g);
            float xs = PadL + labelCol + G1, xv = xs + SparkW + G2 + valueCol, xe = xv + G3 + extraCol;
            using (var labelBrush = new SolidBrush(LabelColor(fg)))
            {
                for (int i = 0; i < n; i++)
                {
                    var s = slots[i];
                    float b = first + step * i;
                    DrawLabel(g, s.Label, labelBrush, PadL, b - lasc);
                    if (s.CountIcons != null)
                    {
                        DrawCounts(g, s, xs, xv, b - asc, valueFont, fg, now);
                        continue;
                    }
                    var tone = s.Tone.Current(now, Resolve);
                    var box = new RectangleF(xs, (float)Math.Round(b - cap / 2 - SparkH / 2), SparkW, SparkH);
                    if (Charted(s)) DrawSpark(g, s, box, tone, fg, now);
                    else DrawBar(g, s, box.X, box.Y + box.Height / 2, box.Width, tone, fg);
                    DrawRoll(g, s.Main, valueFont, xv, true, b - asc, lh, ValueColor(fg), now);
                    if (extraCol > 0) DrawRoll(g, s.Extra, valueFont, xe, true, b - asc, lh, s.ExTone.Current(now, Resolve), now);
                }
            }
        }

        void RenderColumns(Graphics g, int fg, DateTime now)
        {
            float lh = labelFont.GetHeight(g), vh = bigFont.GetHeight(g), bar = BarH;
            float chartH = slots.Any(Charted) ? ColChartH() : 0;
            float block = compact ? vh : lh + vh + S(3) + (chartH > 0 ? chartH : bar);
            float top = (float)Math.Round((winH - block) / 2);
            float x = PadL;
            using (var labelBrush = new SolidBrush(LabelColor(fg)))
            {
                foreach (var s in slots)
                {
                    var tone = s.Tone.Current(now, Resolve);
                    var ex = s.ExTone.Current(now, Resolve);
                    float by;
                    if (s.CountIcons != null)
                    {
                        if (compact)
                        {
                            float ly = top + (vh - lh) / 2 + 1;
                            float lw = DrawLabel(g, s.Label, labelBrush, x, ly) + S(4);
                            DrawCounts(g, s, x + lw, x + s.Width, top, bigFont, fg, now);
                        }
                        else
                        {
                            DrawLabel(g, s.Label, labelBrush, x, top);
                            DrawCounts(g, s, x, x + s.Width, top + lh, bigFont, fg, now);
                        }
                        x += s.Width + Gap;
                        continue;
                    }
                    if (compact)
                    {
                        float ly = top + (vh - lh) / 2 + 1;
                        float lw = DrawLabel(g, s.Label, labelBrush, x, ly) + S(4);
                        DrawRoll(g, s.Main, bigFont, x + lw, false, top, vh, ValueColor(fg), now);
                        DrawRoll(g, s.Extra, labelFont, x + s.Width, true, ly, lh, ex, now);
                        by = winH - bar - S(2);
                    }
                    else
                    {
                        DrawLabel(g, s.Label, labelBrush, x, top);
                        DrawRoll(g, s.Extra, labelFont, x + s.Width, true, top, lh, ex, now);
                        DrawRoll(g, s.Main, bigFont, x, false, top + lh, vh, ValueColor(fg), now);
                        by = top + lh + vh + S(3) + bar / 2;
                    }
                    if (chartH > 0 && Charted(s)) DrawSpark(g, s, new RectangleF(x, top + lh + vh + S(3), s.Width, chartH), tone, fg, now);
                    else DrawBar(g, s, x, by, s.Width, tone, fg);
                    x += s.Width + Gap;
                }
            }
        }

        void DrawCounts(Graphics g, Slot s, float x0, float x1, float textTop, Font f, int fg, DateTime now)
        {
            int n = s.CountIcons.Length;
            float ico = CountIco(f), gapIn = S(3), asc = Ascent(f), cap = f.Size * 0.7f, lh = f.GetHeight(g);
            float cy = textTop + asc - cap / 2;
            var widths = new float[n];
            float total = 0;
            for (int j = 0; j < n; j++)
            {
                widths[j] = ico + gapIn + TextWidth(f, Template(s.CountNums[j].Text, 1));
                total += widths[j];
            }
            float gap = n > 1 ? Math.Max(CountGap, (x1 - x0 - total) / (n - 1)) : 0;
            float x = x0;
            var dimText = Color.FromArgb(light ? 90 : 100, fg, fg, fg);
            for (int j = 0; j < n; j++)
            {
                bool zero = s.CountNums[j].Value <= 0;
                var c = s.CountTones[j].Current(now, Resolve);
                if (zero) c = Color.FromArgb((int)(c.A * 0.55), c);
                DrawCountIcon(g, s.CountIcons[j], new RectangleF(x, cy - ico / 2, ico, ico), c, zero);
                var num = zero ? dimText : s.CountStrong[j] ? c : ValueColor(fg);
                DrawRoll(g, s.CountNums[j], f, x + ico + gapIn, false, textTop, lh, num, now);
                x += widths[j] + gap;
            }
        }

        void DrawCountIcon(Graphics g, string icon, RectangleF r, Color c, bool zero)
        {
            float pw = Math.Max(1.4f, r.Width * 0.17f);
            if (icon == "dot")
            {
                float d = r.Width * 0.62f;
                if (!zero)
                    using (var halo = new SolidBrush(Color.FromArgb((int)(c.A * 0.28), c)))
                        g.FillEllipse(halo, r.X, r.Y, r.Width, r.Height);
                using (var b = new SolidBrush(c))
                    g.FillEllipse(b, r.X + (r.Width - d) / 2, r.Y + (r.Height - d) / 2, d, d);
            }
            else if (icon == "spin")
            {
                float m = pw / 2 + r.Width * 0.06f;
                using (var p = new Pen(c, pw) { StartCap = LineCap.Round, EndCap = LineCap.Round })
                    g.DrawArc(p, r.X + m, r.Y + m, r.Width - m * 2, r.Height - m * 2, -70, 290);
            }
            else
            {
                using (var p = new Pen(c, pw) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round })
                    g.DrawLines(p, new[]
                    {
                        new PointF(r.X + r.Width * 0.1f, r.Y + r.Height * 0.55f),
                        new PointF(r.X + r.Width * 0.4f, r.Y + r.Height * 0.84f),
                        new PointF(r.X + r.Width * 0.92f, r.Y + r.Height * 0.2f),
                    });
            }
        }

        void DrawBar(Graphics g, Slot s, float x, float y, float w, Color tone, int fg)
        {
            float bar = BarH, x0 = x + bar / 2, x1 = x + w - bar / 2;
            using (var track = new Pen(Color.FromArgb(light ? 34 : 40, fg, fg, fg), bar) { StartCap = System.Drawing.Drawing2D.LineCap.Round, EndCap = System.Drawing.Drawing2D.LineCap.Round })
                g.DrawLine(track, x0, y, x1, y);
            float len = (float)((x1 - x0) * s.Shown);
            if (len > 0.5f)
                using (var fill = new Pen(tone, bar) { StartCap = System.Drawing.Drawing2D.LineCap.Round, EndCap = System.Drawing.Drawing2D.LineCap.Round })
                    g.DrawLine(fill, x0, y, x0 + len, y);
        }

        void DrawSpark(Graphics g, Slot s, RectangleF box, Color tone, int fg, DateTime now)
        {
            if (s.Count < 2) return;
            var tone2 = s.Tone2.Current(now, Resolve);
            using (var basePen = new Pen(Color.FromArgb(light ? 26 : 30, fg, fg, fg), Math.Max(1f, S(1))))
                g.DrawLine(basePen, box.X, box.Bottom - 0.5f, box.Right, box.Bottom - 0.5f);
            if (chart == "bars") { DrawBars(g, s, box, tone, tone2, now); return; }
            float stepX = box.Width / (HIST - 2);
            double t = Anim ? (now - s.ScrollAt).TotalMilliseconds / SCROLL_MS : 1;
            float off = (float)((1 - Ease(t)) * stepX);
            float lineW = Math.Max(1f, S(1.5)), lineW2 = Math.Max(1f, S(1.1));
            float top = box.Y + lineW / 2, bottom = box.Bottom - lineW / 2;
            var pts = new PointF[s.Count];
            var pts2 = s.Second ? new PointF[s.Count] : null;
            for (int i = 0; i < s.Count; i++)
            {
                float x = box.Right - (s.Count - 1 - i) * stepX + off;
                pts[i] = new PointF(x, (float)(bottom - s.Frac(s.Hist[i]) * (bottom - top)));
                if (pts2 != null) pts2[i] = new PointF(x, (float)(bottom - s.Frac(s.Hist2[i]) * (bottom - top)));
            }
            var state = g.Save();
            g.SetClip(new RectangleF(box.X, box.Y - lineW, box.Width, box.Height + lineW * 2));
            using (var line = new System.Drawing.Drawing2D.GraphicsPath())
            {
                line.AddCurve(pts, 0.35f);
                if (chart != "line")
                {
                    using (var area = (System.Drawing.Drawing2D.GraphicsPath)line.Clone())
                    {
                        var a = pts[0];
                        var z = pts[pts.Length - 1];
                        area.AddLine(z.X, z.Y, z.X, box.Bottom);
                        area.AddLine(z.X, box.Bottom, a.X, box.Bottom);
                        area.CloseFigure();
                        var grad = new RectangleF(box.X, box.Y - 1, box.Width, box.Height + 2);
                        using (var fill = new System.Drawing.Drawing2D.LinearGradientBrush(grad, Color.FromArgb(light ? 100 : 125, tone), Color.FromArgb(0, tone), System.Drawing.Drawing2D.LinearGradientMode.Vertical))
                            g.FillPath(fill, area);
                    }
                }
                if (pts2 != null)
                    using (var line2 = new System.Drawing.Drawing2D.GraphicsPath())
                    using (var pen2 = new Pen(tone2, lineW2) { LineJoin = System.Drawing.Drawing2D.LineJoin.Round, StartCap = System.Drawing.Drawing2D.LineCap.Round, EndCap = System.Drawing.Drawing2D.LineCap.Round })
                    {
                        line2.AddCurve(pts2, 0.35f);
                        g.DrawPath(pen2, line2);
                    }
                using (var pen = new Pen(tone, lineW) { LineJoin = System.Drawing.Drawing2D.LineJoin.Round, StartCap = System.Drawing.Drawing2D.LineCap.Round, EndCap = System.Drawing.Drawing2D.LineCap.Round })
                    g.DrawPath(pen, line);
            }
            g.Restore(state);
            if (!hover) return;
            var p = pts[pts.Length - 2];
            var q = pts[pts.Length - 1];
            float yEnd = q.X - p.X < 0.01f || q.X <= box.Right ? q.Y : p.Y + (q.Y - p.Y) * (box.Right - p.X) / (q.X - p.X);
            float r = S(2);
            using (var dot = new SolidBrush(tone)) g.FillEllipse(dot, box.Right - r, yEnd - r, r * 2, r * 2);
        }

        void DrawBars(Graphics g, Slot s, RectangleF box, Color tone, Color tone2, DateTime now)
        {
            int nb = Math.Min(10, s.Count - 1);
            if (nb < 1) return;
            float stepB = box.Width / nb;
            double t = Anim ? (now - s.ScrollAt).TotalMilliseconds / SCROLL_MS : 1;
            float off = (float)((1 - Ease(t)) * stepB);
            float gap = Math.Max(1f, S(1));
            float bw = Math.Max(1f, stepB - gap);
            float w2 = Math.Max(1f, (float)Math.Round(bw * 0.45f * 2) / 2);
            float rad = Math.Min(bw / 2, S(1.5));
            var state = g.Save();
            g.SetClip(box);
            using (var brush = new SolidBrush(Color.FromArgb(light ? 205 : 220, tone)))
            using (var brush2 = new SolidBrush(tone2))
            {
                for (int i = Math.Max(0, s.Count - nb - 1); i < s.Count; i++)
                {
                    float right = box.Right - (s.Count - 1 - i) * stepB + off;
                    float h = (float)(s.Frac(s.Hist[i]) * box.Height);
                    if (h >= 0.5f)
                        using (var p = TopRounded(new RectangleF(right - bw, box.Bottom - h, bw, h), rad))
                            g.FillPath(brush, p);
                    if (!s.Second) continue;
                    float h2 = (float)(s.Frac(s.Hist2[i]) * box.Height);
                    if (h2 >= 0.5f)
                        using (var p2 = TopRounded(new RectangleF(right - w2, box.Bottom - h2, w2, h2), Math.Min(w2 / 2, rad)))
                            g.FillPath(brush2, p2);
                }
            }
            g.Restore(state);
        }

        static System.Drawing.Drawing2D.GraphicsPath TopRounded(RectangleF r, float rad)
        {
            var p = new System.Drawing.Drawing2D.GraphicsPath();
            rad = Math.Min(rad, Math.Min(r.Width / 2, r.Height));
            if (rad < 0.3f) { p.AddRectangle(r); return p; }
            float d = rad * 2;
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddLine(r.Right, r.Y + rad, r.Right, r.Bottom);
            p.AddLine(r.Right, r.Bottom, r.X, r.Bottom);
            p.CloseFigure();
            return p;
        }

        float DrawLabel(Graphics g, string text, Brush brush, float x, float y, Font font = null)
        {
            var f = font ?? labelFont;
            float cx = x;
            foreach (char c in text)
            {
                g.DrawString(c.ToString(), f, brush, cx, y, StringFormat.GenericTypographic);
                cx += Advance(f, c) + Track;
            }
            return cx - x - Track;
        }

        void DrawRoll(Graphics g, Roll r, Font f, float anchor, bool right, float y, float h, Color c, DateTime now)
        {
            if (r.Text.Length == 0 && !r.Rolling(now)) return;
            float w = TextWidth(f, r.Text);
            float x = right ? anchor - w : anchor;
            bool rolling = Anim && r.Rolling(now);
            float wo = rolling ? TextWidth(f, r.Old) : 0, span = Math.Max(w, wo);
            var state = g.Save();
            g.SetClip(new RectangleF((right ? anchor - span : anchor) - 2, y, span + 4, h));
            using (var brush = new SolidBrush(c))
            {
                if (!rolling) DrawChars(g, f, r.Text, x, y, brush, null, 0, 1);
                else
                {
                    float e = (float)Ease((now - r.At).TotalMilliseconds / ROLL_MS);
                    float travel = motion == "fade" ? 0 : h * 0.8f;
                    bool perChar = r.Old.Length == r.Text.Length;
                    float xo = perChar ? x : (right ? anchor - wo : anchor);
                    using (var oldBrush = new SolidBrush(Color.FromArgb((int)(c.A * (1 - e)), c)))
                    using (var newBrush = new SolidBrush(Color.FromArgb((int)(c.A * e), c)))
                    {
                        DrawChars(g, f, r.Old, xo, y, oldBrush, perChar ? r.Text : null, -r.Dir * e * travel, 0);
                        DrawChars(g, f, r.Text, x, y, newBrush, perChar ? r.Old : null, r.Dir * (1 - e) * travel, 0);
                        if (perChar) DrawChars(g, f, r.Text, x, y, brush, r.Old, 0, 2);
                    }
                }
            }
            g.Restore(state);
        }

        void DrawChars(Graphics g, Font f, string text, float x, float y, Brush brush, string other, float dy, int mode)
        {
            float cx = x;
            for (int i = 0; i < text.Length; i++)
            {
                char c = text[i];
                bool same = other != null && i < other.Length && other[i] == c;
                bool draw = mode == 1 || (mode == 0 && !same) || (mode == 2 && same);
                if (draw) g.DrawString(c.ToString(), f, brush, cx, y + dy, StringFormat.GenericTypographic);
                cx += Advance(f, c);
            }
        }

        protected override void WndProc(ref Message m)
        {
            switch (m.Msg)
            {
                case WM_APP_DATA: Pull(); return;
                case WM_APP_STOP: Application.ExitThread(); return;
                case 0x0021: m.Result = (IntPtr)3; return;
                case 0x0020: SetCursor(LoadCursor(IntPtr.Zero, (IntPtr)32512)); m.Result = (IntPtr)1; return;
                case 0x0200:
                    if (flyState == 0 && !flySuppressed && (detail != null || swap != null) && !flyTimer.Enabled) { hoverAt = DateTime.Now; flyTimer.Interval = 30; flyTimer.Start(); }
                    if (!hover)
                    {
                        hover = true;
                        var tr = new TRACK { Size = Marshal.SizeOf(typeof(TRACK)), Flags = 2, Hwnd = Handle };
                        TrackMouseEvent(ref tr);
                        Render();
                    }
                    return;
                case 0x02A3: hover = false; down = false; flySuppressed = false; Render(); return;
                case 0x0201:
                case 0x0203:
                    if (swap != null && clickTimer.Enabled) { clickTimer.Stop(); SwapNow(); return; }
                    down = true;
                    if (swap == null) { flySuppressed = true; HideFlyNow(); }
                    Render();
                    return;
                case 0x0202:
                    if (!down) return;
                    down = false;
                    Render();
                    if (swap == null) onClick(open);
                    else { clickTimer.Interval = (int)Math.Max(200, Math.Min(CLICK_MAX_MS, GetDoubleClickTime())); clickTimer.Start(); }
                    return;
                case 0x0205: flySuppressed = true; HideFlyNow(); onMenu(); return;
            }
            base.WndProc(ref m);
        }

        float FlyPad { get { return (float)Math.Round(16 * scale); } }
        float FlyHeadH { get { return (float)Math.Round(40 * scale); } }
        float FlyTileH { get { return (float)Math.Round(106 * scale); } }
        float FlyGap { get { return (float)Math.Round(8 * scale); } }

        void SetPeek(bool on)
        {
            if (on == peekOn) return;
            peekOn = on;
            if (onPeek != null) { try { onPeek(on); } catch { } }
        }

        bool OverGauges(POINT p)
        {
            RECT r;
            return shown && Handle != IntPtr.Zero && GetWindowRect(Handle, out r) && p.x >= r.L && p.x < r.R && p.y >= r.T && p.y < r.B;
        }

        bool OverFly(POINT p)
        {
            if (p.x >= card.L && p.x < card.R && p.y >= card.T && p.y < card.B) return true;
            RECT g;
            if (Handle == IntPtr.Zero || !GetWindowRect(Handle, out g)) return false;
            int l = Math.Min(card.L, g.L), r = Math.Max(card.R, g.R);
            int t = flyBelow ? g.B : card.B, b = flyBelow ? card.T : g.T;
            return p.x >= l && p.x < r && p.y >= t - 1 && p.y <= b + 1;
        }

        void FlyTick()
        {
            var now = DateTime.Now;
            POINT p;
            if (!GetCursorPos(out p)) return;
            bool inside = OverGauges(p) || (flyState == 1 && OverFly(p));
            if (flyState == 0)
            {
                if (!inside || flySuppressed || (detail == null && swap == null)) { if (!StepHold(p, now)) flyTimer.Stop(); return; }
                StepHold(p, now);
                if (detail == null) return;
                if ((now - hoverAt).TotalMilliseconds >= FLY_DELAY_MS) OpenFly(now);
                return;
            }
            if (flyState == 1)
            {
                int hv = HitTile(p);
                var mp = new PointF(p.x - (card.L - flyM), p.y - (card.T - flyM));
                if (hv != flyHover)
                {
                    if (hv >= 0)
                    {
                        flyEnterAt = now;
                        if (!flyGlowOn || (flyHover < 0 && (now - flyLeftAt).TotalMilliseconds > 280)) { flyGlow = mp; flyGlowOn = true; }
                    }
                    else flyLeftAt = now;
                    flyHover = hv;
                    flyWheel = 0;
                    flyDirty = true;
                }
                if (hv >= 0 && (mp.X != flyMouse.X || mp.Y != flyMouse.Y)) flyDirty = true;
                flyMouse = mp;
                int seg = HitSeg(mp);
                if (seg != flySeg) { flySeg = seg; flyDirty = true; }
                int rt = -1, rj = -1;
                if (hv >= 0 && hv < flyFlipK.Length && flyFlipK[hv] >= 0.98 && hv < flyRowRc.Length && flyRowRc[hv] != null)
                {
                    var tr = FlyTileRect(hv, detail.Tiles.Length);
                    var rel = new PointF(mp.X - tr.X, mp.Y - tr.Y);
                    var rows = detail.Tiles[hv].More;
                    for (int j = 0; j < rows.Length && j < flyRowRc[hv].Length; j++)
                        if (rows[j].Id.Length > 0 && flyRowRc[hv][j].Contains(rel)) { rt = hv; rj = j; break; }
                }
                if (rt != flyRowTile || rj != flyRowIdx) { flyRowTile = rt; flyRowIdx = rj; flyDirty = true; }
                if (inside) outsideAt = DateTime.MinValue;
                else if (outsideAt == DateTime.MinValue) outsideAt = now;
                else if (holdFill <= 0 && (now - outsideAt).TotalMilliseconds >= FLY_GRACE_MS) CloseFly(now);
            }
            FlyFrame(now, StepHold(p, now));
        }

        void OpenFly(DateTime now)
        {
            if (detail == null || !shown || Handle == IntPtr.Zero) return;
            if (fly == null) fly = new FlyWindow(this);
            if (fly.Handle == IntPtr.Zero)
            {
                var cp = new CreateParams { Caption = "", Style = unchecked((int)0x80000000), ExStyle = WS_EX_LAYERED | WS_EX_NOACTIVATE | 0x80 | 0x8, X = 0, Y = 0, Width = 1, Height = 1 };
                try { fly.CreateHandle(cp); }
                catch (Exception e) { Log.Host("Taskbar: flyout (" + e.Message + ")"); flySuppressed = true; flyTimer.Stop(); return; }
            }
            flyRolls = detail.Tiles.Select(t => { var r = new Roll(); r.Set(t.Value, t.Num, false, now); return r; }).ToArray();
            if (!LayoutFly()) { flyTimer.Stop(); return; }
            flyHover = -1;
            flyHov = new double[flyRolls.Length];
            flyHovAt = DateTime.MinValue;
            ResetTiles(flyRolls.Length);
            flyFlipAt = DateTime.MinValue;
            flyGlowOn = false;
            flyRingOn = false;
            flyEnterAt = DateTime.MinValue;
            footKey = 0;
            footPrev = "";
            footAt = DateTime.MinValue;
            flyState = 1;
            flyAt = revealAt = now;
            flySeg = -1;
            holdAt = holdFill > 0 ? DateTime.MinValue : hoverAt;
            holdLeft = HOLD_TURNS;
            DropOld(ref flyOld);
            outsideAt = DateTime.MinValue;
            flyAlpha = -1;
            flyDy = int.MinValue;
            RenderFly(now);
            PushFly(Anim ? 0 : 255, Anim ? FlyOffset(0) : 0, true);
            ShowWindow(fly.Handle, 4);
            SetWindowPos(fly.Handle, (IntPtr)(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | SWP_NOACTIVATE);
            SetPeek(true);
        }

        void CloseFly(DateTime now)
        {
            if (flyState != 1) return;
            flyState = 2;
            flyAt = now;
            SetPeek(false);
            if (!Anim) HideFlyNow();
        }

        void HideFlyNow()
        {
            if (fly != null && fly.Handle != IntPtr.Zero) ShowWindow(fly.Handle, 0);
            flyState = 0;
            flyDown = false;
            DropOld(ref flyOld);
            SetPeek(false);
            hoverAt = DateTime.Now;
            if (flyTimer != null && holdFill <= 0) flyTimer.Stop();
        }

        void FlyData(bool swapped = false)
        {
            var now = DateTime.Now;
            if (swapped && flyState == 1 && Anim && flySurf.Bmp != null)
            {
                DropOld(ref flyOld);
                flyOld = flySurf.Copy();
                flyOldLow = !flyBelow;
            }
            if (swapped) revealAt = now;
            if (swapped || detail.Tiles.Length != flyRolls.Length)
            {
                flyRolls = detail.Tiles.Select(t => { var r = new Roll(); r.Set(t.Value, t.Num, false, now); return r; }).ToArray();
                if (!LayoutFly()) { HideFlyNow(); return; }
                flyHover = -1;
                flyHov = new double[flyRolls.Length];
                ResetTiles(flyRolls.Length);
                flyAlpha = -1;
                flyDy = int.MinValue;
            }
            else for (int i = 0; i < flyRolls.Length; i++) flyRolls[i].Set(detail.Tiles[i].Value, detail.Tiles[i].Num, Anim, now);
            flyDirty = true;
            if (flyState == 1 && !flyTimer.Enabled) flyTimer.Start();
        }

        void ResetTiles(int n)
        {
            flyFlip = new bool[n];
            flyFlipK = new double[n];
            flyHour = new bool[n];
            flyHourAt = new DateTime[n];
            flyRowRc = new RectangleF[n][];
            flyRowTile = flyRowIdx = -1;
            flyWheel = 0;
        }

        int FlyOffset(double e)
        {
            return (int)Math.Round(S(12) * (1 - e)) * (flyBelow ? -1 : 1);
        }

        bool LayoutFly()
        {
            RECT g, rt;
            if (detail == null || Handle == IntPtr.Zero || !GetWindowRect(Handle, out g) || !GetWindowRect(taskbar, out rt)) return false;
            var b = Screen.FromRectangle(Rectangle.FromLTRB(g.L, g.T, g.R, g.B)).Bounds;
            int n = detail.Tiles.Length, rowsN = (n + 1) / 2;
            int cw = (int)Math.Round(380 * scale);
            int ch = (int)Math.Round(FlyPad + FlyHeadH + S(12) + rowsN * FlyTileH + Math.Max(0, rowsN - 1) * FlyGap + S(12) + S(16) + FlyPad * 0.8f);
            flyM = (int)Math.Round(22 * scale);
            flyBelow = (rt.T + rt.B) / 2 < b.Top + b.Height / 2;
            int edge = (int)Math.Round(10 * scale);
            int right = Math.Min(g.R, b.Right - edge);
            int left = Math.Max(b.Left + edge, right - cw);
            int top = flyBelow ? rt.B + edge : rt.T - edge - ch;
            card = new RECT { L = left, T = top, R = left + cw, B = top + ch };
            flySurf.Ensure(cw + flyM * 2, ch + flyM * 2);
            PrepareArt(cw, ch, true);
            return flySurf.G != null;
        }

        void PushFly(int alpha, int dy, bool image)
        {
            if (fly == null || fly.Handle == IntPtr.Zero || flySurf.Dc == IntPtr.Zero) return;
            alpha = Math.Max(0, Math.Min(255, alpha));
            if (!image && alpha == flyAlpha && dy == flyDy) return;
            flyAlpha = alpha;
            flyDy = dy;
            var pt = new POINT { x = card.L - flyM, y = card.T - flyM + dy };
            var blend = new BLEND { Op = 0, Flags = 0, Alpha = (byte)alpha, Format = 1 };
            if (image)
            {
                var size = new SIZE { cx = flySurf.W, cy = flySurf.H };
                var src = new POINT();
                UpdateLayeredAt(fly.Handle, IntPtr.Zero, ref pt, ref size, flySurf.Dc, ref src, 0, ref blend, 2);
            }
            else UpdateLayeredMove(fly.Handle, IntPtr.Zero, ref pt, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, 0, ref blend, 2);
        }

        void FlyFrame(DateTime now, bool held)
        {
            if (fly == null || fly.Handle == IntPtr.Zero) return;
            double ms = (now - flyAt).TotalMilliseconds;
            bool anim = Anim;
            if (flyState == 2)
            {
                double t = anim ? ms / FLY_CLOSE_MS : 1;
                if (t >= 1)
                {
                    HideFlyNow();
                    POINT p;
                    if (flySuppressed || detail == null || !GetCursorPos(out p) || !OverGauges(p)) return;
                    hoverAt = now;
                    flyTimer.Interval = 30;
                    flyTimer.Start();
                    return;
                }
                double e = t * t;
                PushFly((int)Math.Round(255 * (1 - e)), (int)Math.Round(S(6) * e) * (flyBelow ? -1 : 1), false);
                return;
            }
            bool opening = anim && (now - revealAt).TotalMilliseconds < FLY_OPEN_MS + FLY_STAGGER_MS * flyRolls.Length + FLY_TILE_MS + 40;
            if (flyOld != null && (now - revealAt).TotalMilliseconds >= FLY_SWAP_MS) { DropOld(ref flyOld); flyDirty = true; }
            bool rolling = anim && flyRolls.Any(r => r.Rolling(now));
            bool hovering = StepHover(now, anim);
            bool flipping = StepFlip(now, anim);
            bool foot = StepFoot(now);
            bool ranging = anim && flyHourAt.Any(x => x != DateTime.MinValue && (now - x).TotalMilliseconds < FLY_RANGE_MS + 40);
            bool image = opening || rolling || hovering || flipping || ranging || foot || flyDirty;
            if (image || (held && segBase == null)) { RenderFly(now); flyDirty = false; }
            else if (held) RenderSegs();
            double a = anim ? Ease(ms / FLY_OPEN_MS) : 1;
            PushFly((int)Math.Round(255 * Math.Min(1, a * 1.35)), anim ? FlyOffset(a) : 0, image || held);
            int interval = held ? 10 : flipping || ranging || flyOld != null ? 16 : image || ms < FLY_OPEN_MS ? 30 : 60;
            if (flyTimer.Interval != interval) flyTimer.Interval = interval;
        }

        static Color Fade(Color c, double k) { return Color.FromArgb((int)Math.Round(c.A * Math.Max(0, Math.Min(1, k))), c); }

        RectangleF FlyTileRect(int i, int n)
        {
            float M = flyM, W = card.R - card.L, pad = FlyPad;
            float tw = (W - pad * 2 - FlyGap) / 2, y0 = M + pad + FlyHeadH + S(12);
            int col = i % 2, row = i / 2;
            bool wide = i == n - 1 && n % 2 == 1;
            return new RectangleF(M + pad + col * (tw + FlyGap), y0 + row * (FlyTileH + FlyGap), wide ? W - pad * 2 : tw, FlyTileH);
        }

        int HitTile(POINT p)
        {
            if (detail == null || flyState != 1) return -1;
            float x = p.x - (card.L - flyM), y = p.y - (card.T - flyM);
            int n = detail.Tiles.Length;
            for (int i = 0; i < n; i++) if (FlyTileRect(i, n).Contains(x, y)) return i;
            return -1;
        }

        bool StepHover(DateTime now, bool anim)
        {
            if (flyHov.Length != flyRolls.Length) flyHov = new double[flyRolls.Length];
            double dt = flyHovAt == DateTime.MinValue ? 1000 : (now - flyHovAt).TotalMilliseconds;
            flyHovAt = now;
            double step = anim ? dt / FLY_HOVER_MS : 1;
            bool moved = false;
            for (int i = 0; i < flyHov.Length; i++)
            {
                double target = i == flyHover ? 1 : 0;
                if (flyHov[i] == target) continue;
                flyHov[i] = target > flyHov[i] ? Math.Min(1, flyHov[i] + step) : Math.Max(0, flyHov[i] - step);
                moved = true;
            }
            if (flyGlowOn && flyHover >= 0)
            {
                double f = anim ? 1 - Math.Exp(-Math.Min(dt, 200) / 70.0) : 1;
                float nx = (float)(flyGlow.X + (flyMouse.X - flyGlow.X) * f), ny = (float)(flyGlow.Y + (flyMouse.Y - flyGlow.Y) * f);
                if (Math.Abs(nx - flyMouse.X) < 0.2f && Math.Abs(ny - flyMouse.Y) < 0.2f) { nx = flyMouse.X; ny = flyMouse.Y; }
                if (nx != flyGlow.X || ny != flyGlow.Y) moved = true;
                flyGlow = new PointF(nx, ny);
            }
            if (anim && flyHover >= 0)
            {
                double since = (now - flyEnterAt).TotalMilliseconds;
                bool ring = RingT(since) >= 0;
                if (since < FLY_SHEEN_MS + 40 || ring || ring != flyRingOn) moved = true;
                flyRingOn = ring;
            }
            else if (flyRingOn) { flyRingOn = false; moved = true; }
            return moved;
        }

        bool StepFlip(DateTime now, bool anim)
        {
            int n = detail == null ? 0 : Math.Min(detail.Tiles.Length, Math.Min(flyFlip.Length, flyFlipK.Length));
            double dt = flyFlipAt == DateTime.MinValue ? 1000 : (now - flyFlipAt).TotalMilliseconds;
            flyFlipAt = now;
            double step = anim ? dt / FLY_FLIP_MS : 1;
            bool moved = false;
            for (int i = 0; i < n; i++)
            {
                double target = flyFlip[i] && detail.Tiles[i].More.Length > 0 ? 1 : 0;
                if (flyFlipK[i] == target) continue;
                flyFlipK[i] = target > flyFlipK[i] ? Math.Min(1, flyFlipK[i] + step) : Math.Max(0, flyFlipK[i] - step);
                moved = true;
            }
            return moved;
        }

        int FootWant(DateTime now)
        {
            if (detail == null) return 0;
            if (flySeg >= 0 && swap != null && flySeg != swap.Active) return 4000 + flySeg;
            int n = detail.Tiles.Length, i = flyHover;
            if (i >= 0 && i < n)
            {
                var t = detail.Tiles[i];
                if (flyRowTile == i && flyRowIdx >= 0 && flyRowIdx < t.More.Length && t.More[flyRowIdx].Id.Length > 0) return 3000 + i * 10 + flyRowIdx;
                if (i < flyFlip.Length && flyFlip[i] && t.More.Length > 0) return 2000 + i;
                if (i < flyHour.Length && flyHour[i] && t.HintH.Length > 0) return 1100 + i;
                if (t.Hint.Length > 0 || t.More.Length > 0) return 1000 + i;
            }
            if (i < 0 && footKey >= 1000 && (now - flyLeftAt).TotalMilliseconds < 260) return footKey;
            return detail.Notes.Length > 0 ? 1 : 0;
        }

        string FootText(int key)
        {
            if (detail == null) return "";
            int n = detail.Tiles.Length;
            if (key >= 4000) return swap != null && key - 4000 < swap.Items.Length ? Lang.T("Pokaż {0}", swap.Items[key - 4000].Name) : detail.Hint;
            if (key >= 3000)
            {
                int i = (key - 3000) / 10, j = (key - 3000) % 10;
                if (i >= n || j >= detail.Tiles[i].More.Length) return detail.Hint;
                var r = detail.Tiles[i].More[j];
                return r.Tip.Length > 0 ? r.Tip : r.K;
            }
            if (key >= 2000) return Lang.T("Kliknij, aby wrócić");
            if (key >= 1100)
            {
                int i = key - 1100;
                return i < n && detail.Tiles[i].HintH.Length > 0 ? detail.Tiles[i].HintH : detail.Hint;
            }
            if (key >= 1000)
            {
                int i = key - 1000;
                if (i >= n) return detail.Hint;
                var t = detail.Tiles[i];
                return t.Hint.Length > 0 ? t.Hint : t.More.Length > 0 ? Lang.T("Kliknij, aby zobaczyć szczegóły") : detail.Hint;
            }
            return key == 1 && detail.Notes.Length > 0 ? detail.Notes[0] : detail.Hint;
        }

        Color FootDot(int key)
        {
            if (detail == null) return Color.Empty;
            if (key >= 4000) return swap != null && key - 4000 < swap.Items.Length ? swap.Items[key - 4000].Color : Color.Empty;
            if (key >= 3000) { int i = (key - 3000) / 10; return i < detail.Tiles.Length ? detail.Tiles[i].Color : Color.Empty; }
            if (key >= 2000) return Color.Empty;
            if (key >= 1100) { int i = key - 1100; return i < detail.Tiles.Length ? detail.Tiles[i].Color : Color.Empty; }
            if (key >= 1000)
            {
                int i = key - 1000;
                return i < detail.Tiles.Length && detail.Tiles[i].Hint.Length > 0 ? detail.Tiles[i].Color : Color.Empty;
            }
            return key == 1 && detail.Notes.Length > 0 ? Color.FromArgb(0xfb, 0x92, 0x3c) : Color.Empty;
        }

        bool StepFoot(DateTime now)
        {
            int want = FootWant(now);
            if (want != footKey)
            {
                footPrev = FootText(footKey);
                footPrevDot = FootDot(footKey);
                footKey = want;
                footAt = Anim ? now : DateTime.MinValue;
                return true;
            }
            return footAt != DateTime.MinValue && (now - footAt).TotalMilliseconds < FLY_FOOT_MS + 40;
        }

        void DrawFoot(Graphics g, string text, Color dotColor, RectangleF r, float dy, double alpha, int fg)
        {
            if (alpha <= 0.01 || string.IsNullOrEmpty(text)) return;
            bool note = !dotColor.IsEmpty;
            r.Offset(0, dy);
            {
                var f = FlyText;
                float dot = note ? S(5) : 0, gap = note ? S(7) : 0;
                float room = r.Width - dot - gap;
                float tw = Math.Min(room, g.MeasureString(text, flySubFont, new SizeF(room, r.Height), f).Width + 1);
                float x = r.X + (r.Width - (dot + gap + tw)) / 2;
                if (note)
                {
                    float lh = flySubFont.GetHeight(g);
                    using (var db = new SolidBrush(Fade(dotColor, alpha))) g.FillEllipse(db, x, r.Y + (lh - dot) / 2 + S(0.5), dot, dot);
                }
                var col = note ? FlySubColor(fg) : Color.FromArgb(light ? 130 : 150, fg, fg, fg);
                using (var b = new SolidBrush(Fade(col, alpha)))
                    g.DrawString(text, flySubFont, b, new RectangleF(x + dot + gap, r.Y, tw + 2, r.Height), f);
            }
        }

        public static Func<string> ArtDir;

        static string ArtDirOf()
        {
            try { var f = ArtDir; var d = f == null ? null : f(); return string.IsNullOrEmpty(d) ? null : d; }
            catch { return null; }
        }

        static Bitmap ReadArt(string name, out string stamp)
        {
            stamp = name;
            try
            {
                var dir = ArtDirOf();
                if (dir == null || string.IsNullOrEmpty(name)) return null;
                foreach (var ext in new[] { ".jpg", ".png" })
                {
                    var fi = new FileInfo(Path.Combine(dir, name + ext));
                    if (!fi.Exists) continue;
                    stamp = fi.FullName + "|" + fi.Length + "|" + fi.LastWriteTimeUtc.Ticks;
                    if (fi.Length > 8 * 1024 * 1024) return null;
                    using (var ms = new MemoryStream(File.ReadAllBytes(fi.FullName)))
                    using (var img = Image.FromStream(ms, false, true))
                    {
                        if (img.Width < 16 || img.Height < 16 || img.Width > 4096 || img.Height > 4096) return null;
                        return new Bitmap(img);
                    }
                }
            }
            catch (Exception e) { Log.Host("Taskbar: flyout background (" + e.Message + ")"); }
            return null;
        }

        static string ArtStamp(string name)
        {
            try
            {
                var dir = ArtDirOf();
                if (dir == null || string.IsNullOrEmpty(name)) return name ?? "";
                foreach (var ext in new[] { ".jpg", ".png" })
                {
                    var fi = new FileInfo(Path.Combine(dir, name + ext));
                    if (fi.Exists) return fi.FullName + "|" + fi.Length + "|" + fi.LastWriteTimeUtc.Ticks;
                }
            }
            catch { }
            return name ?? "";
        }

        void DropArt(bool source)
        {
            if (artCard != null) { artCard.Dispose(); artCard = null; }
            if (artBlur != null) { artBlur.Dispose(); artBlur = null; }
            if (source && artSrc != null) { artSrc.Dispose(); artSrc = null; }
        }

        void PrepareArt(int w, int h, bool check)
        {
            string name = detail == null ? "" : detail.Art ?? "";
            if (name.Length == 0)
            {
                if (artCard != null || artSrc != null) DropArt(true);
                artName = artSrcKey = artKey = "";
                return;
            }
            if (check || name != artName)
            {
                string stamp = ArtStamp(name);
                if (name != artName || stamp != artSrcKey)
                {
                    DropArt(true);
                    artSrc = ReadArt(name, out stamp);
                    artName = name;
                    artSrcKey = stamp;
                    artKey = "";
                }
            }
            if (artSrc == null || w < 16 || h < 16) { DropArt(false); return; }
            string key = artSrcKey + "|" + w + "x" + h + "|" + light;
            if (key == artKey && artCard != null) return;
            DropArt(false);
            artKey = key;
            var bg = light ? Color.FromArgb(255, 250, 250, 252) : Color.FromArgb(255, 27, 29, 35);
            using (var full = new Bitmap(w, h, PixelFormat.Format32bppPArgb))
            {
                using (var g = Graphics.FromImage(full))
                using (var ia = new ImageAttributes())
                {
                    g.Clear(bg);
                    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                    g.CompositingQuality = CompositingQuality.HighQuality;
                    ia.SetWrapMode(WrapMode.TileFlipXY);
                    float s = Math.Max(w / (float)artSrc.Width, h / (float)artSrc.Height);
                    int dw = (int)Math.Ceiling(artSrc.Width * s), dh = (int)Math.Ceiling(artSrc.Height * s);
                    g.DrawImage(artSrc, new Rectangle((w - dw) / 2, (h - dh) / 2, dw, dh), 0, 0, artSrc.Width, artSrc.Height, GraphicsUnit.Pixel, ia);
                    using (var lb = new LinearGradientBrush(new Rectangle(0, -1, w, h + 2), bg, bg, LinearGradientMode.Vertical))
                    {
                        var cb = new ColorBlend(4);
                        int top = light ? 232 : 140, mid = light ? 212 : 85, bottom = light ? 236 : 165;
                        cb.Colors = new[] { Color.FromArgb(top, bg), Color.FromArgb(mid, bg), Color.FromArgb(mid, bg), Color.FromArgb(bottom, bg) };
                        cb.Positions = new[] { 0f, 0.28f, 0.72f, 1f };
                        lb.InterpolationColors = cb;
                        g.FillRectangle(lb, 0, 0, w, h);
                    }
                }
                artCard = new TextureBrush(full, WrapMode.Clamp);
                int sw = Math.Max(2, w / 14), sh = Math.Max(2, h / 14);
                using (var small = new Bitmap(sw, sh, PixelFormat.Format32bppPArgb))
                {
                    using (var g = Graphics.FromImage(small))
                    {
                        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                        g.DrawImage(full, new Rectangle(0, 0, sw, sh));
                    }
                    artBlur = new Bitmap(w, h, PixelFormat.Format32bppPArgb);
                    using (var g = Graphics.FromImage(artBlur))
                    using (var ia = new ImageAttributes())
                    {
                        ia.SetWrapMode(WrapMode.TileFlipXY);
                        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                        g.DrawImage(small, new Rectangle(0, 0, w, h), 0, 0, sw, sh, GraphicsUnit.Pixel, ia);
                    }
                }
            }
        }

        void DrawGlass(Graphics g, RectangleF rc, double k)
        {
            if (artBlur == null || k <= 0.01) return;
            var gs = g.Save();
            using (var clip = Gfx.Round(rc, S(6))) g.SetClip(clip);
            g.InterpolationMode = InterpolationMode.NearestNeighbor;
            g.PixelOffsetMode = PixelOffsetMode.Half;
            var src = new RectangleF(rc.X - flyM, rc.Y - flyM, rc.Width, rc.Height);
            if (k >= 0.99) g.DrawImage(artBlur, rc, src, GraphicsUnit.Pixel);
            else
                using (var ia = new ImageAttributes())
                {
                    ia.SetColorMatrix(new ColorMatrix { Matrix33 = (float)k });
                    g.DrawImage(artBlur, new[] { rc.Location, new PointF(rc.Right, rc.Y), new PointF(rc.X, rc.Bottom) }, src, GraphicsUnit.Pixel, ia);
                }
            g.Restore(gs);
        }

        static double RingT(double since)
        {
            double s = since - 380;
            if (s < 0) return -1;
            double ph = s % FLY_PULSE_MS;
            return ph < FLY_RING_MS ? ph / FLY_RING_MS : -1;
        }

        void DrawRing(Graphics g, PointF c, Color col, double rt, double k)
        {
            if (rt < 0 || k < 0.99) return;
            double e = Ease(rt);
            float r = S(2.4) + S(7.5) * (float)e;
            int a = (int)Math.Round(200 * (1 - rt) * (1 - rt));
            using (var halo = new SolidBrush(Color.FromArgb((int)Math.Round(a * 0.22), col)))
                g.FillEllipse(halo, c.X - r, c.Y - r, r * 2, r * 2);
            using (var pen = new Pen(Color.FromArgb(a, col), Math.Max(1f, S(1.3))))
                g.DrawEllipse(pen, c.X - r, c.Y - r, r * 2, r * 2);
        }

        void RenderFly(DateTime now)
        {
            var g = flySurf.G;
            if (g == null || detail == null || flyTitleFont == null) return;
            g.Clear(Color.Transparent);
            g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.ClearTypeGridFit;
            int fg = light ? 0 : 255;
            float M = flyM, W = card.R - card.L, H = card.B - card.T, pad = FlyPad, rad = S(8);
            var cardR = new RectangleF(M, M, W, H);
            for (int i = 7; i >= 1; i--)
            {
                float sp = S(i * 2.6);
                using (var b = new SolidBrush(Color.FromArgb(light ? 6 : 11, 0, 0, 0)))
                using (var p = Gfx.Round(new RectangleF(cardR.X - sp, cardR.Y - sp + S(5), cardR.Width + sp * 2, cardR.Height + sp * 2), rad + sp))
                    g.FillPath(b, p);
            }
            var bg = light ? Color.FromArgb(255, 250, 250, 252) : Color.FromArgb(255, 27, 29, 35);
            PrepareArt((int)W, (int)H, false);
            using (var p = Gfx.Round(cardR, rad))
            {
                if (artCard != null)
                {
                    artCard.ResetTransform();
                    artCard.TranslateTransform(M, M);
                    g.FillPath(artCard, p);
                }
                else using (var b = new SolidBrush(bg)) g.FillPath(b, p);
            }
            using (var pen = new Pen(Color.FromArgb(light ? 28 : 26, fg, fg, fg), 1f))
            using (var p = Gfx.Round(new RectangleF(cardR.X + 0.5f, cardR.Y + 0.5f, cardR.Width - 1, cardR.Height - 1), rad))
                g.DrawPath(pen, p);

            double ms = (now - revealAt).TotalMilliseconds;
            bool anim = Anim;
            Func<double, double> reveal = delay => anim ? Ease((ms - delay) / FLY_TILE_MS) : 1;

            double kh = reveal(30);
            float hy = M + pad + (float)((1 - kh) * S(6));
            {
                var tf = FlyText;
                using (var tb = new SolidBrush(Fade(ValueColor(fg), kh)))
                    g.DrawString(detail.Title, flyTitleFont, tb, new RectangleF(M + pad, hy, W - pad * 2, flyTitleFont.GetHeight(g) + 2), tf);
                using (var sb = new SolidBrush(Fade(FlySubColor(fg), kh)))
                    g.DrawString(detail.Sub, flySubFont, sb, new RectangleF(M + pad, hy + flyTitleFont.GetHeight(g) + S(1), W - pad * 2, flySubFont.GetHeight(g) + 2), tf);
            }
            KeepSegBase(kh >= 1);
            DrawSegs(g, fg, revealAt == flyAt ? kh : 1);

            int n = detail.Tiles.Length;
            for (int i = 0; i < n; i++)
            {
                double k = reveal(70 + FLY_STAGGER_MS * i);
                float dy = (float)((1 - k) * S(10)) * (flyBelow ? -1 : 1);
                var rc = FlyTileRect(i, n);
                rc.Offset(0, dy);
                DrawFlyTile(g, detail.Tiles[i], i < flyRolls.Length ? flyRolls[i] : null, rc, k, fg, now, i < flyHov.Length ? flyHov[i] : 0, i == flyHover, i < flyFlipK.Length ? flyFlipK[i] : 0, i);
            }

            double kf = reveal(70 + FLY_STAGGER_MS * n);
            var footR = new RectangleF(M + pad, M + H - pad * 0.8f - S(16), W - pad * 2, S(16));
            double ft = footAt == DateTime.MinValue ? 1 : Math.Min(1, (now - footAt).TotalMilliseconds / FLY_FOOT_MS);
            double fe = Ease(ft);
            var fs = g.Save();
            g.SetClip(new RectangleF(footR.X, footR.Y - S(4), footR.Width, footR.Height + S(8)));
            if (ft < 1) DrawFoot(g, footPrev, footPrevDot, footR, -S(10) * (float)fe, Math.Max(0, 1 - ft * 1.8) * kf, fg);
            DrawFoot(g, FootText(footKey), FootDot(footKey), footR, S(10) * (float)(1 - fe), (ft < 1 ? Ease(Math.Max(0, ft * 1.3 - 0.3)) : 1) * kf, fg);
            g.Restore(fs);
            if (flyOld != null) DrawFaded(g, flyOld, 0, flyOldLow ? flySurf.H - flyOld.Height : 0, 1 - Ease(ms / FLY_SWAP_MS));
            g.Flush(System.Drawing.Drawing2D.FlushIntention.Sync);
        }

        void KeepSegBase(bool ready)
        {
            var rs = ready ? SegRects() : new RectangleF[0];
            if (rs.Length == 0) { DropOld(ref segBase); return; }
            var rc = Rectangle.Intersect(Rectangle.Ceiling(RectangleF.Inflate(RectangleF.FromLTRB(rs[0].Left, rs[0].Top, rs[rs.Length - 1].Right, rs[0].Bottom), S(5), S(5))), new Rectangle(0, 0, flySurf.W, flySurf.H));
            if (segBase == null || segBase.Width != rc.Width || segBase.Height != rc.Height)
            {
                DropOld(ref segBase);
                segBase = new Bitmap(rc.Width, rc.Height, PixelFormat.Format32bppPArgb);
            }
            segAt = rc.Location;
            flySurf.G.Flush(System.Drawing.Drawing2D.FlushIntention.Sync);
            using (var g = Graphics.FromImage(segBase)) CopyPixels(g, flySurf.Bmp, new Rectangle(Point.Empty, rc.Size), rc.Location);
        }

        static void CopyPixels(Graphics g, Bitmap from, Rectangle to, Point at)
        {
            g.CompositingMode = CompositingMode.SourceCopy;
            g.InterpolationMode = InterpolationMode.NearestNeighbor;
            g.PixelOffsetMode = PixelOffsetMode.Half;
            g.DrawImage(from, to, at.X, at.Y, to.Width, to.Height, GraphicsUnit.Pixel);
        }

        void RenderSegs()
        {
            var g = flySurf.G;
            var st = g.Save();
            CopyPixels(g, segBase, new Rectangle(segAt, segBase.Size), Point.Empty);
            g.Restore(st);
            DrawSegs(g, light ? 0 : 255, 1);
            g.Flush(System.Drawing.Drawing2D.FlushIntention.Sync);
        }

        void DrawHold(Graphics g, RectangleF rc, Color c)
        {
            float soft = S(16), x = rc.X - soft + (rc.Width + soft) * (float)holdFill;
            using (var b = new LinearGradientBrush(new RectangleF(x, rc.Y, soft, rc.Height), c, Color.FromArgb(0, c), 0f) { WrapMode = WrapMode.TileFlipX })
            using (var solid = new SolidBrush(c))
            using (var p = Gfx.Round(rc, S(6)))
            {
                var st = g.Save();
                float cut = (float)Math.Ceiling(x);
                if (cut > rc.X)
                {
                    g.SetClip(RectangleF.FromLTRB(rc.X - 1, rc.Y - 1, cut, rc.Bottom + 1));
                    g.FillPath(solid, p);
                    g.Restore(st);
                    st = g.Save();
                }
                g.SetClip(RectangleF.FromLTRB(Math.Max(rc.X - 1, cut), rc.Y - 1, (float)Math.Floor(x + soft), rc.Bottom + 1));
                g.FillPath(b, p);
                g.Restore(st);
            }
        }

        RectangleF[] SegRects()
        {
            if (swap == null || flySubFont == null) return new RectangleF[0];
            float h = (float)Math.Round(S(23)), padX = S(10), x = flyM + (card.R - card.L) - FlyPad, y = flyM + FlyPad - S(3);
            var rs = new RectangleF[swap.Items.Length];
            for (int i = rs.Length - 1; i >= 0; i--)
            {
                float w = (float)Math.Ceiling(TextWidth(flySubFont, swap.Items[i].Name) + padX * 2);
                x -= w;
                rs[i] = new RectangleF(x, y, w, h);
            }
            return rs;
        }

        int HitSeg(PointF p)
        {
            var rs = SegRects();
            for (int i = 0; i < rs.Length; i++) if (RectangleF.Inflate(rs[i], 0, S(5)).Contains(p)) return i;
            return -1;
        }

        int SegNow()
        {
            POINT p;
            return flyState == 1 && GetCursorPos(out p) ? HitSeg(new PointF(p.x - (card.L - flyM), p.y - (card.T - flyM))) : -1;
        }

        void DrawSegs(Graphics g, int fg, double k)
        {
            var rs = SegRects();
            if (rs.Length == 0) return;
            var all = RectangleF.Inflate(RectangleF.FromLTRB(rs[0].Left, rs[0].Top, rs[rs.Length - 1].Right, rs[0].Bottom), S(2), S(2));
            using (var b = new SolidBrush(Fade(Color.FromArgb(light ? 16 : 22, fg, fg, fg), k)))
            using (var p = Gfx.Round(all, S(8)))
                g.FillPath(b, p);
            for (int i = 0; i < rs.Length; i++)
            {
                var it = swap.Items[i];
                bool on = i == swap.Active, hot = i == flySeg && !on;
                if (on || hot)
                    using (var b = new SolidBrush(Fade(on ? Color.FromArgb(light ? 60 : 74, it.Color) : Color.FromArgb(light ? 14 : 18, fg, fg, fg), k)))
                    using (var p = Gfx.Round(rs[i], S(6)))
                        g.FillPath(b, p);
                double hold = !on && it.Id == swap.Next.Id ? holdFill : 0;
                if (hold > 0) DrawHold(g, rs[i], Fade(Color.FromArgb(light ? 60 : 74, it.Color), k));
                var ink = on || hot ? ValueColor(fg) : Gfx.Mix(FlySubColor(fg), ValueColor(fg), hold);
                float tw = TextWidth(flySubFont, it.Name), th = flySubFont.GetHeight(g);
                using (var b = new SolidBrush(Fade(ink, k)))
                    g.DrawString(it.Name, flySubFont, b, rs[i].X + (rs[i].Width - tw) / 2, rs[i].Y + (rs[i].Height - th) / 2, FlyText);
            }
        }

        static readonly StringFormat FlyText = MakeFlyText();

        static StringFormat MakeFlyText()
        {
            var f = (StringFormat)StringFormat.GenericTypographic.Clone();
            f.FormatFlags |= StringFormatFlags.NoWrap | StringFormatFlags.MeasureTrailingSpaces;
            f.Trimming = StringTrimming.EllipsisCharacter;
            return f;
        }

        Color FlySubColor(int fg) { return Color.FromArgb(light ? 170 : 190, fg, fg, fg); }

        void DrawFlyTile(Graphics g, FlyTile t, Roll r, RectangleF rc, double k, int fg, DateTime now, double hv, bool active, double fk, int idx)
        {
            if (k <= 0.01) return;
            double he = Ease(hv);
            DrawGlass(g, rc, k);
            var tileBg = Gfx.Mix(Color.FromArgb(light ? 14 : 20, fg, fg, fg), Color.FromArgb(light ? 9 : 34, light ? t.Color : Color.FromArgb(fg, fg, fg)), he);
            using (var b = new SolidBrush(Fade(tileBg, k)))
            using (var p = Gfx.Round(rc, S(6)))
                g.FillPath(b, p);
            if (light && he > 0)
                using (var b = new SolidBrush(Fade(Color.FromArgb((int)Math.Round(16 * he), t.Color), k)))
                using (var p = Gfx.Round(rc, S(6)))
                    g.FillPath(b, p);
            if (he > 0.01 && flyGlowOn) DrawTileLight(g, t, rc, k, he, active, now);
            var edge = Gfx.Mix(Color.FromArgb(light ? 20 : 16, fg, fg, fg), Color.FromArgb(light ? 170 : 150, t.Color), he);
            using (var pen = new Pen(Fade(edge, k), Math.Max(1f, S(1))))
            using (var p = Gfx.Round(new RectangleF(rc.X + 0.5f, rc.Y + 0.5f, rc.Width - 1, rc.Height - 1), S(6)))
                g.DrawPath(pen, p);
            if (he > 0.01 && flyGlowOn)
            {
                float rr = Math.Max(rc.Width, rc.Height) * 0.55f;
                using (var gp = new System.Drawing.Drawing2D.GraphicsPath())
                {
                    gp.AddEllipse(flyGlow.X - rr, flyGlow.Y - rr, rr * 2, rr * 2);
                    using (var pb = new System.Drawing.Drawing2D.PathGradientBrush(gp))
                    {
                        pb.CenterPoint = flyGlow;
                        pb.CenterColor = Fade(light ? t.Color : Gfx.Mix(t.Color, Color.White, 0.3), he * k);
                        pb.SurroundColors = new[] { Color.FromArgb(0, t.Color) };
                        using (var pen = new Pen(pb, Math.Max(1.2f, S(1.6))))
                        using (var p = Gfx.Round(new RectangleF(rc.X + 0.8f, rc.Y + 0.8f, rc.Width - 1.6f, rc.Height - 1.6f), S(6)))
                            g.DrawPath(pen, p);
                    }
                }
            }
            float px = rc.X + S(12), py = rc.Y + S(11), inner = rc.Width - S(24);
            float dot = S(6), lh = flyLabelFont.GetHeight(g);
            using (var db = new SolidBrush(Fade(t.Color, k))) g.FillEllipse(db, px, py + (lh - dot) / 2, dot, dot);
            float lw;
            using (var lb = new SolidBrush(Fade(Color.FromArgb(light ? 175 : 200, fg, fg, fg), k))) lw = DrawLabel(g, t.Label, lb, px + dot + S(6), py, flyLabelFont);
            float badgeRight = rc.Right - S(12);
            if (t.More.Length > 0)
            {
                float rr = S(1.3), step = S(4.4), cy = py + lh / 2, right = rc.Right - S(12);
                if (px + dot + S(6) + lw + S(5) < right - step * 2 - rr * 2)
                {
                    using (var mb = new SolidBrush(Fade(Gfx.Mix(Color.FromArgb(light ? 90 : 105, fg, fg, fg), t.Color, Math.Max(he, fk)), k)))
                        for (int d = 0; d < 3; d++) g.FillEllipse(mb, right - rr * 2 - d * step, cy - rr, rr * 2, rr * 2);
                    badgeRight = right - step * 2 - rr * 2 - S(7);
                }
            }
            double fo = fk <= 0 ? 0 : Ease(Math.Min(1, fk / 0.5));
            double kf = k * (1 - fo);
            bool hour = idx < flyHour.Length && flyHour[idx] && t.SparkH.Length >= 2;
            double rk = 1;
            if (Anim && idx < flyHourAt.Length && flyHourAt[idx] != DateTime.MinValue) rk = Math.Min(1, (now - flyHourAt[idx]).TotalMilliseconds / FLY_RANGE_MS);
            double badge = (hour ? Ease(rk) : 1 - Ease(rk)) * kf;
            if (badge > 0.01 && t.SparkH.Length >= 2)
                {
                    var sf = FlyText;
                    var txt = Lang.T("1 godz.");
                    float bw = g.MeasureString(txt, flySubFont, new SizeF(rc.Width, lh * 2), sf).Width + 1;
                    if (px + dot + S(6) + lw + S(8) < badgeRight - bw)
                        using (var bb = new SolidBrush(Fade(Gfx.Mix(FlySubColor(fg), t.Color, 0.6), badge)))
                            g.DrawString(txt, flySubFont, bb, new RectangleF(badgeRight - bw, py + (lh - flySubFont.GetHeight(g)) / 2 + (float)((1 - badge / Math.Max(0.01, kf)) * S(4)), bw + 2, lh + 2), sf);
                }
            if (kf > 0.01)
            {
                float vy = py + lh + S(3) - S(10) * (float)fo, vh = flyValueFont.GetHeight(g);
                if (t.Value.Length > 0 && r != null) DrawRoll(g, r, flyValueFont, px, false, vy, vh, Fade(ValueColor(fg), kf), now);
                else
                    using (var sb = new SolidBrush(Color.FromArgb((int)Math.Round(26 * kf), fg, fg, fg)))
                    using (var p = Gfx.Round(new RectangleF(px, vy + vh * 0.22f, S(70), vh * 0.56f), S(4)))
                        g.FillPath(sb, p);
                var subC = t.SubColor.IsEmpty ? FlySubColor(fg) : t.SubColor;
                using (var sb = new SolidBrush(Fade(subC, kf)))
                g.DrawString(t.Sub, flySubFont, sb, new RectangleF(px, vy + vh, inner, flySubFont.GetHeight(g) + 2), FlyText);
                var box = new RectangleF(px, rc.Bottom - S(9) - S(18), inner, S(18));
                double rt = active && Anim && fk <= 0 ? RingT((now - flyEnterAt).TotalMilliseconds) : -1;
                if (!double.IsNaN(t.Pct)) DrawFlyBar(g, t, box, kf, fg, he, rt);
                else if (hour) DrawFlySpark(g, t, t.SparkH, new double[0], box, kf, rk, fg, he, -1);
                else if (t.Spark.Length >= 2) DrawFlySpark(g, t, t.Spark, t.Spark2, box, kf, rk, fg, he, rk >= 1 ? rt : -1);
            }
            if (fk > 0.01 && t.More.Length > 0) DrawFlyBack(g, t, rc, px, py + lh, inner, k, fk, fg, idx);
        }

        void DrawFlyBack(Graphics g, FlyTile t, RectangleF rc, float px, float top, float inner, double k, double fk, int fg, int idx)
        {
            int n = t.More.Length;
            float y0 = top + S(6), rh = Math.Min(S(22), (rc.Bottom - S(9) - y0) / 3);
            float sh = flySubFont.GetHeight(g), vh = flyRowFont.GetHeight(g);
            if (idx >= 0 && idx < flyRowRc.Length)
            {
                var rects = new RectangleF[n];
                for (int j = 0; j < n; j++) rects[j] = new RectangleF(px - S(5) - rc.X, y0 + j * rh - rc.Y, inner + S(10), rh);
                flyRowRc[idx] = rects;
            }
            var f = FlyText;
            for (int j = 0; j < n; j++)
                {
                    double lj = Ease(Math.Max(0, Math.Min(1, (fk - 0.22 - 0.09 * j) / 0.6)));
                    if (lj <= 0.01) continue;
                    var row = t.More[j];
                    double a = k * lj;
                    float y = y0 + j * rh + (float)((1 - lj) * S(9));
                    bool act = row.Id.Length > 0, hot = act && idx == flyRowTile && j == flyRowIdx;
                    if (hot)
                        using (var hb = new SolidBrush(Fade(Color.FromArgb(light ? 30 : 34, t.Color), a)))
                        using (var hp = Gfx.Round(new RectangleF(px - S(5), y + S(1), inner + S(10), rh - S(2)), S(4)))
                            g.FillPath(hb, hp);
                    float arrow = act ? S(11) : 0;
                    float avail = inner - arrow;
                    float vw = Math.Min(avail * 0.62f, g.MeasureString(row.V, flyRowFont, new SizeF(avail, vh), f).Width + 1);
                    float kw = Math.Max(0, avail - vw - S(8));
                    using (var kb = new SolidBrush(Fade(hot ? ValueColor(fg) : FlySubColor(fg), a)))
                        g.DrawString(row.K, flySubFont, kb, new RectangleF(px, y + (rh - sh) / 2, kw, sh + 2), f);
                    using (var vb = new SolidBrush(Fade(row.C.IsEmpty ? ValueColor(fg) : row.C, a)))
                        g.DrawString(row.V, flyRowFont, vb, new RectangleF(px + avail - vw, y + (rh - vh) / 2, vw + 2, vh + 2), f);
                    if (act)
                    {
                        float cx = px + inner - S(3.2f), cy = y + rh / 2, d = S(3.2f);
                        using (var ap = new Pen(Fade(hot ? t.Color : Color.FromArgb(light ? 110 : 120, fg, fg, fg), a), Math.Max(1f, S(1.4f))) { StartCap = System.Drawing.Drawing2D.LineCap.Round, EndCap = System.Drawing.Drawing2D.LineCap.Round, LineJoin = System.Drawing.Drawing2D.LineJoin.Round })
                            g.DrawLines(ap, new[] { new PointF(cx - d * 0.55f, cy - d), new PointF(cx + d * 0.45f, cy), new PointF(cx - d * 0.55f, cy + d) });
                    }
                    if (j < n - 1)
                        using (var lp = new Pen(Color.FromArgb((int)Math.Round((light ? 18 : 20) * a), fg, fg, fg), 1f))
                            g.DrawLine(lp, px, y + rh - 0.5f, px + inner, y + rh - 0.5f);
                }
        }

        void DrawTileLight(Graphics g, FlyTile t, RectangleF rc, double k, double he, bool active, DateTime now)
        {
            var gs = g.Save();
            using (var clip = Gfx.Round(rc, S(6))) g.SetClip(clip);
            float rad = Math.Max(rc.Width, rc.Height) * 0.66f;
            using (var gp = new System.Drawing.Drawing2D.GraphicsPath())
            {
                gp.AddEllipse(flyGlow.X - rad, flyGlow.Y - rad, rad * 2, rad * 2);
                using (var pb = new System.Drawing.Drawing2D.PathGradientBrush(gp))
                {
                    pb.CenterPoint = flyGlow;
                    pb.CenterColor = Fade(Color.FromArgb(light ? 46 : 62, t.Color), he * k);
                    pb.SurroundColors = new[] { Color.FromArgb(0, t.Color) };
                    pb.SetSigmaBellShape(1f, 1f);
                    g.FillPath(pb, gp);
                }
            }
            double st = active && Anim ? (now - flyEnterAt).TotalMilliseconds / FLY_SHEEN_MS : 2;
            if (st < 1)
            {
                double e = st * st * (3 - 2 * st);
                float bw = Math.Max(S(40), rc.Width * 0.34f);
                float cx = rc.X - bw + (float)((rc.Width + bw * 2) * e);
                int a = (int)Math.Round((light ? 70 : 58) * Math.Pow(Math.Sin(Math.PI * st), 0.7));
                var mc = light ? Gfx.Mix(t.Color, Color.White, 0.35) : Gfx.Mix(Color.White, t.Color, 0.35);
                var mid = Color.FromArgb(Math.Max(0, a), mc.R, mc.G, mc.B);
                var band = new RectangleF(-bw / 2, -rc.Height * 1.2f, bw, rc.Height * 2.4f);
                g.TranslateTransform(cx, rc.Y + rc.Height / 2);
                g.RotateTransform(18);
                using (var lb = new System.Drawing.Drawing2D.LinearGradientBrush(new RectangleF(band.X - 1, band.Y, band.Width + 2, band.Height), Color.FromArgb(0, mc), Color.FromArgb(0, mc), System.Drawing.Drawing2D.LinearGradientMode.Horizontal))
                {
                    var cb = new System.Drawing.Drawing2D.ColorBlend(3);
                    cb.Colors = new[] { Color.FromArgb(0, mc), mid, Color.FromArgb(0, mc) };
                    cb.Positions = new[] { 0f, 0.5f, 1f };
                    lb.InterpolationColors = cb;
                    g.FillRectangle(lb, band);
                }
            }
            g.Restore(gs);
        }

        void DrawFlyBar(Graphics g, FlyTile t, RectangleF box, double k, int fg, double he, double rt)
        {
            float h = Math.Max(3f, S(5)), y = box.Bottom - h / 2 - S(2), x0 = box.X + h / 2, x1 = box.Right - h / 2;
            using (var track = new Pen(Color.FromArgb((int)Math.Round((light ? 30 : 34) * k), fg, fg, fg), h) { StartCap = System.Drawing.Drawing2D.LineCap.Round, EndCap = System.Drawing.Drawing2D.LineCap.Round })
                g.DrawLine(track, x0, y, x1, y);
            float len = (float)((x1 - x0) * t.Pct * Ease(k));
            if (len > 0.5f)
            {
                if (he > 0.01)
                    using (var glow = new Pen(Fade(Color.FromArgb(light ? 40 : 60, t.Color), he * k), h * 2.6f) { StartCap = System.Drawing.Drawing2D.LineCap.Round, EndCap = System.Drawing.Drawing2D.LineCap.Round })
                        g.DrawLine(glow, x0, y, x0 + len, y);
                using (var fill = new Pen(Fade(t.Color, k), h) { StartCap = System.Drawing.Drawing2D.LineCap.Round, EndCap = System.Drawing.Drawing2D.LineCap.Round })
                    g.DrawLine(fill, x0, y, x0 + len, y);
                DrawRing(g, new PointF(x0 + len, y), t.Color, rt, k);
            }
        }

        void DrawFlySpark(Graphics g, FlyTile t, double[] s1, double[] s2, RectangleF box, double k, double reveal, int fg, double he, double rt)
        {
            double peak = Math.Max(s1.Max(), s2.Length > 0 ? s2.Max() : 0);
            double top = peak <= 0.22 ? 0.25 : peak <= 0.45 ? 0.5 : 1;
            float lineW = Math.Max(1f, S(1.5));
            Func<double[], PointF[]> points = arr =>
            {
                var pts = new PointF[arr.Length];
                for (int i = 0; i < arr.Length; i++)
                    pts[i] = new PointF(box.X + box.Width * i / (arr.Length - 1), (float)(box.Bottom - lineW / 2 - Math.Min(1, arr[i] / top) * (box.Height - lineW)));
                return pts;
            };
            using (var basePen = new Pen(Color.FromArgb((int)Math.Round((light ? 26 : 30) * k), fg, fg, fg), Math.Max(1f, S(1))))
                g.DrawLine(basePen, box.X, box.Bottom - 0.5f, box.Right, box.Bottom - 0.5f);
            var state = g.Save();
            g.SetClip(new RectangleF(box.X - lineW, box.Y - lineW, (box.Width + lineW * 2) * (float)(Ease(k) * Ease(reveal)), box.Height + lineW * 2));
            var main = points(s1);
            var last = main[main.Length - 1];
            using (var line = new System.Drawing.Drawing2D.GraphicsPath())
            {
                line.AddCurve(main, 0.3f);
                using (var area = (System.Drawing.Drawing2D.GraphicsPath)line.Clone())
                {
                    area.AddLine(last.X, last.Y, last.X, box.Bottom);
                    area.AddLine(last.X, box.Bottom, main[0].X, box.Bottom);
                    area.CloseFigure();
                    using (var fill = new System.Drawing.Drawing2D.LinearGradientBrush(new RectangleF(box.X, box.Y - 1, box.Width, box.Height + 2), Fade(Color.FromArgb((light ? 90 : 110) + (int)Math.Round(60 * he), t.Color), k), Color.FromArgb(0, t.Color), System.Drawing.Drawing2D.LinearGradientMode.Vertical))
                        g.FillPath(fill, area);
                }
                if (s2.Length >= 2)
                    using (var line2 = new System.Drawing.Drawing2D.GraphicsPath())
                    using (var pen2 = new Pen(Fade(t.Color2.IsEmpty ? LabelColor(fg) : t.Color2, k), Math.Max(1f, S(1.1))) { LineJoin = System.Drawing.Drawing2D.LineJoin.Round })
                    {
                        line2.AddCurve(points(s2), 0.3f);
                        g.DrawPath(pen2, line2);
                    }
                using (var pen = new Pen(Fade(t.Color, k), lineW) { LineJoin = System.Drawing.Drawing2D.LineJoin.Round, StartCap = System.Drawing.Drawing2D.LineCap.Round, EndCap = System.Drawing.Drawing2D.LineCap.Round })
                    g.DrawPath(pen, line);
            }
            g.Restore(state);
            float rr = S(2.2);
            DrawRing(g, last, t.Color, rt, k);
            if (k >= 0.99 && reveal >= 0.99) using (var dot = new SolidBrush(t.Color)) g.FillEllipse(dot, last.X - rr, last.Y - rr, rr * 2, rr * 2);
        }

        internal bool FlyMessage(ref Message m)
        {
            switch (m.Msg)
            {
                case 0x0021: m.Result = (IntPtr)3; return true;
                case 0x0020: SetCursor(LoadCursor(IntPtr.Zero, (IntPtr)32649)); m.Result = (IntPtr)1; return true;
                case 0x0201: flyDown = true; return true;
                case 0x0202:
                    flySeg = SegNow();
                    if (flyDown && flySeg >= 0 && swap != null && onAct != null)
                    {
                        flyDown = false;
                        if (flySeg != swap.Active) onAct("agent:" + swap.Items[flySeg].Id);
                        return true;
                    }
                    if (flyDown)
                    {
                        var tile = detail != null && flyHover >= 0 && flyHover < detail.Tiles.Length ? detail.Tiles[flyHover] : null;
                        if (tile != null && onAct != null && flyRowTile == flyHover && flyRowIdx >= 0 && flyRowIdx < tile.More.Length && tile.More[flyRowIdx].Id.Length > 0)
                        {
                            var id = tile.More[flyRowIdx].Id;
                            flyDown = false;
                            flySuppressed = true;
                            HideFlyNow();
                            onAct(id);
                            return true;
                        }
                        if (tile != null && tile.More.Length > 0 && flyHover < flyFlip.Length)
                        {
                            flyDown = false;
                            flyFlip[flyHover] = !flyFlip[flyHover];
                            flyDirty = true;
                            return true;
                        }
                        var where = tile != null && tile.Open.Length > 0 ? tile.Open : open;
                        flyDown = false;
                        flySuppressed = true;
                        HideFlyNow();
                        onClick(where);
                    }
                    return true;
                case 0x0205: flySuppressed = true; HideFlyNow(); onMenu(); return true;
                case 0x020A:
                    {
                        int i = flyHover;
                        m.Result = IntPtr.Zero;
                        if (detail == null || i < 0 || i >= detail.Tiles.Length || i >= flyHour.Length || detail.Tiles[i].SparkH.Length < 2 || (i < flyFlipK.Length && flyFlipK[i] > 0)) { flyWheel = 0; return true; }
                        flyWheel += (short)((m.WParam.ToInt64() >> 16) & 0xFFFF);
                        if (Math.Abs(flyWheel) < 120) return true;
                        bool want = flyWheel < 0;
                        flyWheel = 0;
                        if (flyHour[i] != want)
                        {
                            flyHour[i] = want;
                            flyHourAt[i] = DateTime.Now;
                            flyDirty = true;
                            if (!flyTimer.Enabled) flyTimer.Start();
                        }
                        return true;
                    }
            }
            return false;
        }
    }
}
