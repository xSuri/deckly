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
    static class JumpList
    {
        public sealed class Item { public string Id, Title, Desc, Icon, Window; }

        public static readonly Regex IdRe = new Regex("^[a-z0-9][a-z0-9:_-]{0,39}$");

        [ComImport, Guid("6332DEBF-87B5-4670-90C0-5E57B408A49E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface ICustomDestinationList
        {
            void SetAppID([MarshalAs(UnmanagedType.LPWStr)] string id);
            void BeginList(out uint minSlots, ref Guid riid, [MarshalAs(UnmanagedType.Interface)] out object removed);
            void AppendCategory([MarshalAs(UnmanagedType.LPWStr)] string category, [MarshalAs(UnmanagedType.Interface)] IObjectArray items);
            void AppendKnownCategory(int category);
            void AddUserTasks([MarshalAs(UnmanagedType.Interface)] IObjectArray items);
            void CommitList();
            void GetRemovedDestinations(ref Guid riid, [MarshalAs(UnmanagedType.Interface)] out object removed);
            void DeleteList([MarshalAs(UnmanagedType.LPWStr)] string id);
            void AbortList();
        }

        [ComImport, Guid("92CA9DCD-5622-4BBA-A805-5E9F541BD8C9"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IObjectArray
        {
            void GetCount(out uint count);
            void GetAt(uint i, ref Guid riid, [MarshalAs(UnmanagedType.Interface)] out object item);
        }

        [ComImport, Guid("5632B1A4-E38A-400A-928A-D4CD63230295"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IObjectCollection
        {
            void GetCount(out uint count);
            void GetAt(uint i, ref Guid riid, [MarshalAs(UnmanagedType.Interface)] out object item);
            void AddObject([MarshalAs(UnmanagedType.Interface)] object item);
            void AddFromArray([MarshalAs(UnmanagedType.Interface)] IObjectArray source);
            void RemoveObjectAt(uint i);
            void Clear();
        }

        [ComImport, Guid("000214F9-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IShellLinkW
        {
            void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder file, int max, IntPtr fd, uint flags);
            void GetIDList(out IntPtr pidl);
            void SetIDList(IntPtr pidl);
            void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder name, int max);
            void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string name);
            void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder dir, int max);
            void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string dir);
            void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder args, int max);
            void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string args);
            void GetHotkey(out short key);
            void SetHotkey(short key);
            void GetShowCmd(out int cmd);
            void SetShowCmd(int cmd);
            void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder path, int max, out int index);
            void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string path, int index);
            void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string path, uint reserved);
            void Resolve(IntPtr hwnd, uint flags);
            void SetPath([MarshalAs(UnmanagedType.LPWStr)] string file);
        }

        [StructLayout(LayoutKind.Sequential)]
        struct PropertyKey
        {
            public Guid Fmt;
            public uint Pid;
        }

        [StructLayout(LayoutKind.Sequential)]
        struct PropVariant
        {
            public ushort Vt;
            ushort r1, r2, r3;
            public IntPtr Ptr;
            IntPtr pad;
        }

        [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IPropertyStore
        {
            void GetCount(out uint count);
            void GetAt(uint i, out PropertyKey key);
            void GetValue(ref PropertyKey key, out PropVariant value);
            void SetValue(ref PropertyKey key, ref PropVariant value);
            void Commit();
        }

        [ComImport, Guid("77F10CF0-3DB5-4966-B520-B7C54FD35ED6"), ClassInterface(ClassInterfaceType.None)] class CDestinationList { }
        [ComImport, Guid("2D3468C1-36A7-43B6-AC24-D3F02FD9607A"), ClassInterface(ClassInterfaceType.None)] class CEnumerableObjectCollection { }
        [ComImport, Guid("00021401-0000-0000-C000-000000000046"), ClassInterface(ClassInterfaceType.None)] class CShellLink { }

        [DllImport("ole32.dll")] static extern int PropVariantClear(ref PropVariant pv);

        public static void Apply(string exe, List<Item> tasks, string groupTitle, List<Item> group, string iconDir, bool dark)
        {
            var list = (ICustomDestinationList)new CDestinationList();
            var iid = typeof(IObjectArray).GUID;
            uint slots;
            object removed;
            list.BeginList(out slots, ref iid, out removed);
            try
            {
                if (group != null && group.Count > 0 && !string.IsNullOrEmpty(groupTitle))
                {
                    var g = (IObjectCollection)new CEnumerableObjectCollection();
                    foreach (var it in group.Take((int)Math.Max(1, slots))) g.AddObject(Link(exe, it, iconDir, dark));
                    try { list.AppendCategory(groupTitle, (IObjectArray)g); } catch { }
                }
                var t = (IObjectCollection)new CEnumerableObjectCollection();
                foreach (var it in tasks) t.AddObject(Link(exe, it, iconDir, dark));
                list.AddUserTasks((IObjectArray)t);
                list.CommitList();
            }
            catch
            {
                try { list.AbortList(); } catch { }
                throw;
            }
        }

        static object Link(string exe, Item it, string iconDir, bool dark)
        {
            var link = (IShellLinkW)new CShellLink();
            link.SetPath(exe);
            link.SetArguments("--jump=" + it.Id);
            link.SetWorkingDirectory(Path.GetDirectoryName(exe));
            if (!string.IsNullOrEmpty(it.Desc)) link.SetDescription(it.Desc);
            var ico = IconFile(iconDir, it.Icon, dark);
            link.SetIconLocation(ico ?? exe, 0);
            var key = new PropertyKey { Fmt = new Guid("F29F85E0-4FF9-1068-AB91-08002B27B3D9"), Pid = 2 };
            var pv = new PropVariant { Vt = 31, Ptr = Marshal.StringToCoTaskMemUni(it.Title) };
            try
            {
                var store = (IPropertyStore)link;
                store.SetValue(ref key, ref pv);
                store.Commit();
            }
            finally { PropVariantClear(ref pv); }
            return link;
        }

        static string IconFile(string dir, string name, bool dark)
        {
            var glyph = MenuStyle.Glyph(name);
            if (glyph == null || string.IsNullOrEmpty(dir)) return null;
            try
            {
                Directory.CreateDirectory(dir);
                var file = Path.Combine(dir, name + (dark ? "-ciemny" : "-jasny") + "-1.ico");
                if (!File.Exists(file)) GlyphArt.WriteIco(file, glyph, dark ? Color.FromArgb(34, 211, 238) : Color.FromArgb(8, 145, 178));
                return file;
            }
            catch { return null; }
        }
    }

    sealed class ThumbBar : IDisposable
    {
        public sealed class Item { public string Id, Icon, Tip; public bool Enabled; }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct ThumbButton
        {
            public uint Mask, Id, Image;
            public IntPtr Icon;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string Tip;
            public uint Flags;
        }

        [ComImport, Guid("EA1AFB91-9E28-4B86-90E9-9E9F8A5EEFAF"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface ITaskbarList3
        {
            void HrInit();
            void AddTab(IntPtr h);
            void DeleteTab(IntPtr h);
            void ActivateTab(IntPtr h);
            void SetActiveAlt(IntPtr h);
            void MarkFullscreenWindow(IntPtr h, [MarshalAs(UnmanagedType.Bool)] bool full);
            void SetProgressValue(IntPtr h, ulong done, ulong total);
            void SetProgressState(IntPtr h, int flags);
            void RegisterTab(IntPtr tab, IntPtr mdi);
            void UnregisterTab(IntPtr tab);
            void SetTabOrder(IntPtr tab, IntPtr before);
            void SetTabActive(IntPtr tab, IntPtr mdi, uint reserved);
            [PreserveSig] int ThumbBarAddButtons(IntPtr h, uint count, [MarshalAs(UnmanagedType.LPArray)] ThumbButton[] buttons);
            [PreserveSig] int ThumbBarUpdateButtons(IntPtr h, uint count, [MarshalAs(UnmanagedType.LPArray)] ThumbButton[] buttons);
            void ThumbBarSetImageList(IntPtr h, IntPtr list);
            void SetOverlayIcon(IntPtr h, IntPtr icon, [MarshalAs(UnmanagedType.LPWStr)] string text);
            void SetThumbnailTooltip(IntPtr h, [MarshalAs(UnmanagedType.LPWStr)] string tip);
            void SetThumbnailClip(IntPtr h, IntPtr rect);
        }

        [ComImport, Guid("56FDF344-FD6D-11D0-958A-006097C9A090"), ClassInterface(ClassInterfaceType.None)] class CTaskbarList { }

        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern uint RegisterWindowMessage(string name);
        [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr h);

        public static readonly uint CreatedMessage = RegisterWindowMessage("TaskbarButtonCreated");
        public const int Slots = 5;
        const uint THB_ICON = 2, THB_TOOLTIP = 4, THB_FLAGS = 8, THBF_DISABLED = 1, THBF_HIDDEN = 8;

        readonly IntPtr hwnd;
        readonly Dictionary<string, IntPtr> icons = new Dictionary<string, IntPtr>();
        List<Item> items = new List<Item>();
        ITaskbarList3 bar;
        bool buttonReady, added;

        public ThumbBar(IntPtr hwnd) { this.hwnd = hwnd; }

        public void Set(List<Item> list)
        {
            items = (list ?? new List<Item>()).Take(Slots).ToList();
            Apply();
        }

        public void ButtonCreated()
        {
            buttonReady = true;
            added = false;
            Apply();
        }

        public void ThemeChanged()
        {
            Clear();
            Apply();
        }

        public string IdAt(int slot)
        {
            return slot >= 0 && slot < items.Count && items[slot].Enabled ? items[slot].Id : null;
        }

        void Apply()
        {
            if (!buttonReady) return;
            try
            {
                if (bar == null)
                {
                    bar = (ITaskbarList3)new CTaskbarList();
                    bar.HrInit();
                }
                var dark = Win.DarkTheme();
                var btns = new ThumbButton[Slots];
                for (int i = 0; i < Slots; i++)
                {
                    var it = i < items.Count ? items[i] : null;
                    btns[i] = new ThumbButton
                    {
                        Mask = THB_ICON | THB_TOOLTIP | THB_FLAGS,
                        Id = (uint)i,
                        Icon = it != null ? IconFor(it.Icon, dark) : IntPtr.Zero,
                        Tip = it != null ? T.Clip(it.Tip ?? "", 120) : "",
                        Flags = it == null ? THBF_HIDDEN : it.Enabled ? 0u : THBF_DISABLED,
                    };
                }
                var hr = added ? bar.ThumbBarUpdateButtons(hwnd, Slots, btns) : bar.ThumbBarAddButtons(hwnd, Slots, btns);
                if (hr >= 0) added = true;
            }
            catch (Exception e) { Log.Host("Przyciski w podglądzie okna: " + e.Message); }
        }

        IntPtr IconFor(string name, bool dark)
        {
            var glyph = MenuStyle.Glyph(name);
            if (glyph == null) return IntPtr.Zero;
            var key = name + (dark ? ":d" : ":l");
            IntPtr h;
            if (icons.TryGetValue(key, out h)) return h;
            var px = SystemInformation.SmallIconSize.Width;
            var color = dark ? Color.White : Color.FromArgb(28, 28, 30);
            using (var bmp = GlyphArt.Media(name, px, color) ?? GlyphArt.Render(glyph, px, color)) h = bmp.GetHicon();
            icons[key] = h;
            return h;
        }

        void Clear()
        {
            foreach (var h in icons.Values) DestroyIcon(h);
            icons.Clear();
        }

        public void Dispose()
        {
            Clear();
            if (bar != null)
            {
                try { Marshal.ReleaseComObject(bar); } catch { }
                bar = null;
            }
        }
    }
}
