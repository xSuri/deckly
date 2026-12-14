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
    sealed class MenuStyle
    {
        public readonly bool Dark;
        readonly float s;
        public readonly Color Back, Border, Text, Dim, Hint, Accent, Hover, HoverLine, Sep, Off, Ok, Warn, Bad;
        public readonly Font Font, Bold, Small, Icons, IconsSmall;

        public MenuStyle(bool dark)
        {
            Dark = dark;
            s = 1f;
            try { using (var g = Graphics.FromHwnd(IntPtr.Zero)) s = Math.Max(1f, g.DpiX / 96f); } catch { }
            if (dark)
            {
                Back = Color.FromArgb(22, 25, 33); Border = Color.FromArgb(58, 64, 79); Text = Color.FromArgb(236, 240, 255);
                Dim = Color.FromArgb(108, 116, 134); Hint = Color.FromArgb(136, 146, 166); Accent = Color.FromArgb(34, 211, 238);
                Hover = Color.FromArgb(30, 34, 211, 238); HoverLine = Color.FromArgb(84, 34, 211, 238); Sep = Color.FromArgb(40, 45, 57);
                Off = Color.FromArgb(66, 73, 90);
            }
            else
            {
                Back = Color.FromArgb(250, 251, 253); Border = Color.FromArgb(212, 217, 227); Text = Color.FromArgb(18, 22, 32);
                Dim = Color.FromArgb(150, 156, 170); Hint = Color.FromArgb(100, 108, 124); Accent = Color.FromArgb(8, 145, 178);
                Hover = Color.FromArgb(24, 8, 145, 178); HoverLine = Color.FromArgb(70, 8, 145, 178); Sep = Color.FromArgb(226, 230, 237);
                Off = Color.FromArgb(192, 198, 210);
            }
            Ok = Color.FromArgb(74, 222, 128); Warn = Color.FromArgb(251, 191, 36); Bad = Color.FromArgb(251, 113, 133);
            Font = new Font("Segoe UI", 9.75f);
            Bold = new Font("Segoe UI Semibold", 9.75f);
            Small = new Font("Segoe UI", 8.5f);
            Icons = IconFont(11.25f);
            IconsSmall = IconFont(7.5f);
        }

        public int P(float v) { return (int)Math.Round(v * s); }

        static Font IconFont(float size)
        {
            foreach (var name in new[] { "Segoe Fluent Icons", "Segoe MDL2 Assets" })
            {
                try
                {
                    var f = new Font(name, size);
                    if (f.Name == name) return f;
                    f.Dispose();
                }
                catch { }
            }
            return null;
        }

        static readonly Dictionary<string, char> Glyphs = new Dictionary<string, char>
        {
            { "window", '\uE737' }, { "open", '\uE8A7' }, { "qr", '\uED14' }, { "phone", '\uE8EA' }, { "copy", '\uE8C8' },
            { "link", '\uE71B' }, { "chart", '\uE9D2' }, { "pulse", '\uE9D9' }, { "power", '\uE7E8' }, { "shield", '\uEA18' },
            { "temp", '\uE9CA' }, { "bolt", '\uE945' }, { "refresh", '\uE72C' }, { "update", '\uE896' }, { "log", '\uE9F9' },
            { "warning", '\uE7BA' }, { "settings", '\uE713' }, { "monitor", '\uE7F4' }, { "home", '\uE80F' }, { "apps", '\uF0E2' },
            { "close", '\uE711' }, { "play", '\uE768' }, { "history", '\uE81C' }, { "layers", '\uE81E' }, { "bulb", '\uEA80' },
            { "game", '\uE7FC' }, { "check", '\uE73E' }, { "prev", '\uE892' }, { "next", '\uE893' }, { "pause", '\uE769' },
            { "bot", '\uE99A' }, { "eye", '\uE890' }, { "heart", '\uEB51' },
        };
        public const string Chevron = "\uE76C";

        public static string Glyph(string name)
        {
            char c;
            return name != null && Glyphs.TryGetValue(name, out c) ? c.ToString() : null;
        }

    }

    sealed class MenuInfo
    {
        public string Glyph, Hint;
        public bool Toggle, Default;
        public DateTime Flip = DateTime.MinValue;
        public const double FlipMs = 180;

        public float Knob(bool on)
        {
            double t = (DateTime.Now - Flip).TotalMilliseconds / FlipMs;
            if (t >= 1 || t < 0) return on ? 1f : 0f;
            float e = (float)Gfx.EaseOut(t);
            return on ? e : 1 - e;
        }
    }

    sealed class MenuRenderer : ToolStripRenderer
    {
        readonly MenuStyle st;
        public bool Rounded;
        const TextFormatFlags Line = TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix;

        public MenuRenderer(MenuStyle style) { st = style; }

        protected override void OnRenderToolStripBackground(ToolStripRenderEventArgs e)
        {
            using (var b = new SolidBrush(st.Back)) e.Graphics.FillRectangle(b, new Rectangle(Point.Empty, e.ToolStrip.Size));
        }

        protected override void OnRenderToolStripBorder(ToolStripRenderEventArgs e)
        {
            if (Rounded) return;
            using (var p = new Pen(st.Border)) e.Graphics.DrawRectangle(p, 0, 0, e.ToolStrip.Width - 1, e.ToolStrip.Height - 1);
        }

        protected override void OnRenderImageMargin(ToolStripRenderEventArgs e) { }
        protected override void OnRenderItemCheck(ToolStripItemImageRenderEventArgs e) { }
        protected override void OnRenderItemImage(ToolStripItemImageRenderEventArgs e) { }

        protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e)
        {
            if (!(e.Item is ToolStripMenuItem)) base.OnRenderItemText(e);
        }

        protected override void OnRenderSeparator(ToolStripSeparatorRenderEventArgs e)
        {
            int y = e.Item.Height / 2;
            using (var p = new Pen(st.Sep)) e.Graphics.DrawLine(p, st.P(12), y, e.Item.Width - st.P(12), y);
        }

        protected override void OnRenderArrow(ToolStripArrowRenderEventArgs e)
        {
            if (st.IconsSmall == null) { base.OnRenderArrow(e); return; }
            var r = new Rectangle(e.Item.Width - st.P(32), 0, st.P(20), e.Item.Height);
            TextRenderer.DrawText(e.Graphics, MenuStyle.Chevron, st.IconsSmall, r, e.Item.Enabled ? st.Hint : st.Dim, Line | TextFormatFlags.HorizontalCenter);
        }

        protected override void OnRenderMenuItemBackground(ToolStripItemRenderEventArgs e)
        {
            var mi = e.Item as ToolStripMenuItem;
            if (mi == null) return;
            var info = mi.Tag as MenuInfo ?? new MenuInfo();
            var g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            bool hot = mi.Enabled && (mi.Selected || mi.Pressed);
            if (hot)
            {
                var r = new RectangleF(st.P(5), st.P(1), mi.Width - st.P(10) - 1, mi.Height - st.P(2) - 1);
                using (var path = Gfx.Round(r, st.P(6)))
                using (var b = new SolidBrush(st.Hover))
                using (var p = new Pen(st.HoverLine))
                {
                    g.FillPath(b, path);
                    g.DrawPath(p, path);
                }
            }
            int x = st.P(14);
            if (info.Glyph != null && st.Icons != null)
                TextRenderer.DrawText(g, info.Glyph, st.Icons, new Rectangle(x, 0, st.P(20), mi.Height), mi.Enabled ? st.Accent : st.Dim, Line | TextFormatFlags.HorizontalCenter);
            x += st.P(32);
            int right = mi.Width - st.P(16);
            if (info.Toggle)
            {
                int w = st.P(34), h = st.P(18);
                var box = new RectangleF(right - w, (mi.Height - h) / 2f, w, h);
                DrawSwitch(g, box, info.Knob(mi.Checked), mi.Enabled);
                right -= w + st.P(14);
            }
            else if (mi.HasDropDownItems) right -= st.P(22);
            if (!string.IsNullOrEmpty(info.Hint))
            {
                int hw = TextRenderer.MeasureText(g, info.Hint, st.Small, Size.Empty, Line).Width;
                TextRenderer.DrawText(g, info.Hint, st.Small, new Rectangle(right - hw, 0, hw, mi.Height), st.Hint, Line);
                right -= hw + st.P(18);
            }
            TextRenderer.DrawText(g, mi.Text, info.Default ? st.Bold : st.Font, new Rectangle(x, 0, Math.Max(0, right - x), mi.Height), mi.Enabled ? st.Text : st.Dim, Line | TextFormatFlags.EndEllipsis);
        }

        void DrawSwitch(Graphics g, RectangleF box, float k, bool enabled)
        {
            var track = Gfx.Mix(st.Off, st.Accent, k);
            if (!enabled) track = Color.FromArgb(110, track);
            using (var path = Gfx.Round(box, box.Height / 2))
            using (var b = new SolidBrush(track)) g.FillPath(b, path);
            float pad = st.P(3);
            float d = box.Height - pad * 2;
            float kx = box.X + pad + (box.Width - pad * 2 - d) * k;
            var knob = k > 0.5f ? (st.Dark ? st.Back : Color.White) : (st.Dark ? Color.FromArgb(200, 206, 220) : Color.White);
            using (var b = new SolidBrush(knob)) g.FillEllipse(b, kx, box.Y + pad, d, d);
        }
    }

    sealed class MenuHeader : ToolStripItem
    {
        readonly MenuStyle st;
        readonly Image logo;
        public string Title = "", Status = "";
        public Color Dot;

        public MenuHeader(MenuStyle style, Image logo)
        {
            st = style;
            this.logo = logo;
            AutoSize = false;
            Margin = Padding.Empty;
            Padding = Padding.Empty;
        }

        public override bool CanSelect { get { return false; } }

        public int Measure()
        {
            int t = Math.Max(TextRenderer.MeasureText(Title, st.Bold).Width, TextRenderer.MeasureText(Status, st.Small).Width + st.P(14));
            return st.P(14) + st.P(30) + st.P(12) + t + st.P(20);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            int x = st.P(14) - Bounds.X, ic = st.P(30);
            int mid = (Height - st.P(6)) / 2;
            if (logo != null) g.DrawImage(logo, new Rectangle(x, mid - ic / 2, ic, ic));
            x += ic + st.P(12);
            var f = TextFormatFlags.NoPadding | TextFormatFlags.SingleLine | TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis;
            int h1 = TextRenderer.MeasureText(g, "Ag", st.Bold, Size.Empty, f).Height;
            int h2 = TextRenderer.MeasureText(g, "Ag", st.Small, Size.Empty, f).Height;
            int top = mid - (h1 + h2 + st.P(2)) / 2;
            TextRenderer.DrawText(g, Title, st.Bold, new Rectangle(x, top, Width - x - st.P(12), h1), st.Text, f);
            int y2 = top + h1 + st.P(2);
            float dd = st.P(7);
            using (var b = new SolidBrush(Dot)) g.FillEllipse(b, x, y2 + (h2 - dd) / 2f, dd, dd);
            TextRenderer.DrawText(g, Status, st.Small, new Rectangle(x + st.P(13), y2, Width - x - st.P(25), h2), st.Hint, f);
            using (var p = new Pen(st.Sep)) g.DrawLine(p, st.P(12) - Bounds.X, Height - st.P(3), Width - st.P(12), Height - st.P(3));
        }
    }

    sealed class MenuSection : ToolStripItem
    {
        readonly MenuStyle st;

        public MenuSection(MenuStyle style, string text)
        {
            st = style;
            Text = text.ToUpper(new System.Globalization.CultureInfo("pl-PL"));
            AutoSize = false;
            Margin = Padding.Empty;
            Padding = Padding.Empty;
        }

        public override bool CanSelect { get { return false; } }

        public int Measure() { return st.P(14) + TextRenderer.MeasureText(Text, st.Small).Width + st.P(14); }

        protected override void OnPaint(PaintEventArgs e)
        {
            var f = TextFormatFlags.Bottom | TextFormatFlags.SingleLine | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis;
            int x = st.P(14) - Bounds.X;
            TextRenderer.DrawText(e.Graphics, Text, st.Small, new Rectangle(x, 0, Math.Max(0, Width - st.P(14) - x), Height - st.P(4)), st.Dim, f);
        }
    }

    sealed class TrayMenu
    {
        [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int value, int size);

        public readonly ContextMenuStrip Strip = new ContextMenuStrip();
        readonly Func<Image> logo;
        readonly System.Windows.Forms.Timer anim = new System.Windows.Forms.Timer { Interval = 15 };
        readonly List<ToolStripItem> animating = new List<ToolStripItem>();
        MenuStyle st;
        MenuRenderer rend;
        Image logoImg;
        ToolStripItem lastClicked;
        public Func<bool> Theme = Win.DarkTheme;

        public TrayMenu(Func<Image> logo)
        {
            this.logo = logo;
            Style(Theme());
            Setup(Strip);
            Strip.ItemClicked += (s, e) => lastClicked = e.ClickedItem;
            Strip.Closing += (s, e) =>
            {
                if (e.CloseReason == ToolStripDropDownCloseReason.ItemClicked && KeepOpen(lastClicked)) e.Cancel = true;
                lastClicked = null;
            };
            anim.Tick += (s, e) =>
            {
                bool any = false;
                foreach (var it in animating.ToArray())
                {
                    var info = it.Tag as MenuInfo;
                    if (info == null || (DateTime.Now - info.Flip).TotalMilliseconds > MenuInfo.FlipMs + 20) animating.Remove(it);
                    else any = true;
                    it.Invalidate();
                }
                if (!any) anim.Stop();
            };
        }

        static bool KeepOpen(ToolStripItem it)
        {
            if (it is MenuHeader || it is MenuSection) return true;
            var info = it == null ? null : it.Tag as MenuInfo;
            return info != null && info.Toggle && it.Enabled;
        }

        void Style(bool dark)
        {
            if (st != null && st.Dark == dark) return;
            st = new MenuStyle(dark);
            rend = new MenuRenderer(st);
            Strip.Renderer = rend;
        }

        void Setup(ToolStripDropDownMenu dd)
        {
            dd.Renderer = rend;
            dd.ShowImageMargin = false;
            dd.ShowCheckMargin = false;
            dd.HandleCreated += (s, e) => Dwm(((Control)s).Handle);
            if (dd.IsHandleCreated) Dwm(dd.Handle);
        }

        void Dwm(IntPtr h)
        {
            try
            {
                int round = 2;
                if (DwmSetWindowAttribute(h, 33, ref round, 4) != 0) return;
                rend.Rounded = true;
                int color = st.Border.R | (st.Border.G << 8) | (st.Border.B << 16);
                DwmSetWindowAttribute(h, 34, ref color, 4);
            }
            catch { }
        }

        public void Clear()
        {
            Style(Theme());
            if (logoImg == null) try { logoImg = logo(); } catch { }
            Strip.Renderer = rend;
            var old = Strip.Items.Cast<ToolStripItem>().ToArray();
            Strip.Items.Clear();
            foreach (var it in old) it.Dispose();
            animating.Clear();
        }

        public void Header(string title, string status, Color dot)
        {
            var hd = new MenuHeader(st, logoImg) { Title = title, Status = status, Dot = dot };
            hd.Size = new Size(hd.Measure(), st.P(56));
            Strip.Items.Add(hd);
        }

        public Color Ok { get { return st.Ok; } }
        public Color Warn { get { return st.Warn; } }
        public Color Bad { get { return st.Bad; } }

        public ToolStripMenuItem Item(string text, string icon, Action onClick, string hint = null)
        {
            var mi = Make(text, icon, hint);
            if (onClick != null) mi.Click += (s, e) => onClick();
            Strip.Items.Add(mi);
            return mi;
        }

        public ToolStripMenuItem Make(string text, string icon, string hint)
        {
            var mi = new ToolStripMenuItem(text) { AutoSize = false, Margin = Padding.Empty, Padding = Padding.Empty };
            mi.Tag = new MenuInfo { Glyph = MenuStyle.Glyph(icon), Hint = string.IsNullOrEmpty(hint) ? null : T.Clip(hint, 40) };
            mi.CheckedChanged += (s, e) =>
            {
                var info = mi.Tag as MenuInfo;
                if (info == null || !info.Toggle || !Strip.Visible) return;
                info.Flip = DateTime.Now;
                if (!animating.Contains(mi)) animating.Add(mi);
                anim.Start();
            };
            return mi;
        }

        public static void Toggle(ToolStripMenuItem mi, bool on)
        {
            var info = (MenuInfo)mi.Tag;
            info.Toggle = true;
            mi.Checked = on;
        }

        public static void Default(ToolStripMenuItem mi) { ((MenuInfo)mi.Tag).Default = true; }

        public void Add(ToolStripItem it) { Strip.Items.Add(it); }

        public void Section(string text) { Strip.Items.Add(new MenuSection(st, text)); }

        public void Sep() { Sep(Strip.Items); }

        public void Sep(ToolStripItemCollection items)
        {
            int n = items.Count;
            if (n > 0 && !(items[n - 1] is ToolStripSeparator) && !(items[n - 1] is MenuHeader))
                items.Add(new ToolStripSeparator { AutoSize = false, Height = st.P(9), Margin = Padding.Empty });
        }

        public void Sub(ToolStripMenuItem parent)
        {
            var dd = parent.DropDown as ToolStripDropDownMenu;
            if (dd != null) Setup(dd);
        }

        public void Done() { Fit(Strip, true); }

        void Fit(ToolStripDropDown dd, bool top)
        {
            var items = dd.Items;
            int w = st.P(top ? 250 : 200);
            foreach (ToolStripItem it in items)
            {
                var hd = it as MenuHeader;
                if (hd != null) { w = Math.Max(w, hd.Measure()); continue; }
                var sec = it as MenuSection;
                if (sec != null) { w = Math.Max(w, sec.Measure()); continue; }
                var mi = it as ToolStripMenuItem;
                if (mi == null) continue;
                var info = mi.Tag as MenuInfo ?? new MenuInfo();
                int tw = TextRenderer.MeasureText(mi.Text, info.Default ? st.Bold : st.Font).Width;
                int need = st.P(46) + tw + st.P(16);
                if (!string.IsNullOrEmpty(info.Hint)) need += TextRenderer.MeasureText(info.Hint, st.Small).Width + st.P(18);
                if (info.Toggle) need += st.P(48);
                if (mi.HasDropDownItems)
                {
                    need += st.P(22);
                    Fit(mi.DropDown, false);
                }
                w = Math.Max(w, need);
            }
            w = Math.Min(w, st.P(460));
            var pad = dd.Padding;
            int h = pad.Vertical;
            foreach (ToolStripItem it in items)
            {
                if (it is ToolStripSeparator) it.Width = w;
                else if (it is MenuHeader) it.Width = w - pad.Left;
                else if (it is MenuSection) it.Size = new Size(w - pad.Left, st.P(22));
                else it.Size = new Size(w, st.P(34));
                if (it.Available) h += it.Height;
            }
            dd.MinimumSize = new Size(w, 0);
            bool fits = h <= Screen.FromPoint(Cursor.Position).WorkingArea.Height;
            dd.AutoSize = !fits;
            if (fits) dd.Size = new Size(w, h);
        }
    }

    static class GlyphArt
    {
        static string family;
        static bool looked;

        static string Family()
        {
            if (looked) return family;
            looked = true;
            foreach (var name in new[] { "Segoe Fluent Icons", "Segoe MDL2 Assets" })
            {
                try
                {
                    using (var f = new Font(name, 10f))
                        if (f.Name == name) { family = name; break; }
                }
                catch { }
            }
            return family;
        }

        public static Bitmap Render(string glyph, int px, Color color)
        {
            var bmp = new Bitmap(px, px, PixelFormat.Format32bppArgb);
            var fam = Family();
            if (fam == null || string.IsNullOrEmpty(glyph)) return bmp;
            var em = px * 0.8f;
            using (var g = Graphics.FromImage(bmp))
            using (var ff = new FontFamily(fam))
            using (var path = new GraphicsPath())
            using (var f = new Font(ff, em, GraphicsUnit.Pixel))
            using (var b = new SolidBrush(color))
            {
                g.Clear(Color.Transparent);
                g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
                path.AddString(glyph, ff, 0, em, PointF.Empty, StringFormat.GenericTypographic);
                var bb = path.GetBounds();
                var x = (float)Math.Round((px - bb.Width) / 2f - bb.X);
                var y = (float)Math.Round((px - bb.Height) / 2f - bb.Y);
                g.DrawString(glyph, f, b, x, y, StringFormat.GenericTypographic);
            }
            return bmp;
        }

        public static Bitmap Media(string name, int px, Color color)
        {
            if (name != "play" && name != "pause" && name != "prev" && name != "next") return null;
            var bmp = new Bitmap(px, px, PixelFormat.Format32bppArgb);
            float s = px / 16f;
            using (var g = Graphics.FromImage(bmp))
            using (var b = new SolidBrush(color))
            using (var pen = new Pen(color, 1.6f * s) { LineJoin = LineJoin.Round })
            {
                g.Clear(Color.Transparent);
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                switch (name)
                {
                    case "play": Tri(g, b, pen, s, 5f, 3.3f, 5f, 12.7f, 12.6f, 8f); break;
                    case "pause":
                        Bar(g, b, s, 4f, 3f, 3f, 10f, 0.9f);
                        Bar(g, b, s, 9f, 3f, 3f, 10f, 0.9f);
                        break;
                    case "next":
                        Tri(g, b, pen, s, 3.4f, 3.8f, 3.4f, 12.2f, 10.2f, 8f);
                        Bar(g, b, s, 11f, 3f, 2f, 10f, 0.8f);
                        break;
                    case "prev":
                        Tri(g, b, pen, s, 12.6f, 3.8f, 12.6f, 12.2f, 5.8f, 8f);
                        Bar(g, b, s, 3f, 3f, 2f, 10f, 0.8f);
                        break;
                }
            }
            return bmp;
        }

        static void Tri(Graphics g, Brush b, Pen pen, float s, float x1, float y1, float x2, float y2, float x3, float y3)
        {
            var pts = new[] { new PointF(x1 * s, y1 * s), new PointF(x2 * s, y2 * s), new PointF(x3 * s, y3 * s) };
            g.FillPolygon(b, pts);
            g.DrawPolygon(pen, pts);
        }

        static void Bar(Graphics g, Brush b, float s, float x, float y, float w, float h, float r)
        {
            using (var p = Gfx.Round(new RectangleF(x * s, y * s, w * s, h * s), r * s)) g.FillPath(b, p);
        }

        public static void WriteIco(string file, string glyph, Color color)
        {
            var sizes = new[] { 16, 20, 24, 32, 40, 48 };
            var images = new List<byte[]>();
            foreach (var px in sizes)
                using (var bmp = Render(glyph, px, color)) images.Add(Dib(bmp));
            using (var ms = new MemoryStream())
            {
                var w = new BinaryWriter(ms);
                w.Write((short)0); w.Write((short)1); w.Write((short)sizes.Length);
                int offset = 6 + 16 * sizes.Length;
                for (int i = 0; i < sizes.Length; i++)
                {
                    w.Write((byte)sizes[i]); w.Write((byte)sizes[i]); w.Write((byte)0); w.Write((byte)0);
                    w.Write((short)1); w.Write((short)32); w.Write(images[i].Length); w.Write(offset);
                    offset += images[i].Length;
                }
                foreach (var img in images) w.Write(img);
                w.Flush();
                var tmp = file + ".tmp";
                File.WriteAllBytes(tmp, ms.ToArray());
                if (File.Exists(file)) File.Delete(file);
                File.Move(tmp, file);
            }
        }

        static byte[] Dib(Bitmap bmp)
        {
            int w = bmp.Width, h = bmp.Height, stride = w * 4, maskRow = ((w + 31) / 32) * 4;
            var px = new byte[stride * h];
            var data = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
            try
            {
                for (int y = 0; y < h; y++) Marshal.Copy(IntPtr.Add(data.Scan0, y * data.Stride), px, y * stride, stride);
            }
            finally { bmp.UnlockBits(data); }
            using (var ms = new MemoryStream())
            {
                var bw = new BinaryWriter(ms);
                bw.Write(40); bw.Write(w); bw.Write(h * 2); bw.Write((short)1); bw.Write((short)32);
                bw.Write(0); bw.Write(stride * h + maskRow * h); bw.Write(0); bw.Write(0); bw.Write(0); bw.Write(0);
                for (int y = h - 1; y >= 0; y--) bw.Write(px, y * stride, stride);
                bw.Write(new byte[maskRow * h]);
                bw.Flush();
                return ms.ToArray();
            }
        }
    }
}
