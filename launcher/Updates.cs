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
    static class Updates
    {
        public static string Prepare(Layout L, InstallState st, out string message)
        {
            message = null;
            var M = L.M;
            var rel = Fetch(M.Channel, "release.json", 256 * 1024);
            byte[] sig;
            try { sig = Convert.FromBase64String(Encoding.ASCII.GetString(Fetch(M.Channel, "release.json.sig", 8192)).Trim()); }
            catch (FormatException) { throw new InvalidDataException(Lang.T("Podpis wydania jest uszkodzony.")); }
            if (!Verify(rel, sig, M.KeyN, M.KeyE)) throw new InvalidDataException(Lang.T("Podpis wydania się nie zgadza, więc go nie instaluję."));
            var r = J.Parse(new UTF8Encoding(false).GetString(rel));
            var v = J.Str(r, "version");
            var file = J.Str(r, "file") ?? "";
            var sha = (J.Str(r, "sha256") ?? "").ToLowerInvariant();
            var size = J.Long(r, "size", 0);
            if (J.Str(r, "id") != M.Id) throw new InvalidDataException(Lang.T("Wydanie należy do innej aplikacji."));
            if (!Ver.Valid(v) || !Regex.IsMatch(file, @"^[A-Za-z0-9._-]{1,100}\.zip$") || !Regex.IsMatch(sha, "^[0-9a-f]{64}$") || size <= 0 || size > 1024L * 1024 * 1024)
                throw new InvalidDataException(Lang.T("Opis wydania jest niepoprawny."));
            if (Ver.Compare(v, st.Version) <= 0) { message = Lang.T("Masz najnowszą wersję ({0}).", st.Version); return null; }
            if (st.Bad.Contains(v)) { message = Lang.T("Wersja {0} wcześniej się nie uruchomiła, więc ją pomijam.", v); return null; }

            var dest = Path.Combine(L.AppsDir, v);
            if (File.Exists(Path.Combine(dest, ".complete"))) return v;
            var dir = Path.Combine(L.DataDir, "updates");
            Directory.CreateDirectory(dir);
            var zip = Path.Combine(dir, file);
            var part = zip + ".part";
            Download(M.Channel, file, part, size);
            if (new FileInfo(part).Length != size || Sha256(part) != sha)
            {
                File.Delete(part);
                throw new InvalidDataException(Lang.T("Pobrany plik jest uszkodzony."));
            }
            if (File.Exists(zip)) File.Delete(zip);
            File.Move(part, zip);
            var tmp = dest + ".part";
            try
            {
                if (Directory.Exists(tmp)) Directory.Delete(tmp, true);
                Extract(zip, tmp);
                var m = Manifest.Load(Path.Combine(tmp, "app.json"));
                if (m.Id != M.Id) throw new InvalidDataException(Lang.T("Paczka należy do innej aplikacji."));
                File.WriteAllText(Path.Combine(tmp, ".complete"), v);
                if (Directory.Exists(dest)) Directory.Delete(dest, true);
                Directory.Move(tmp, dest);
            }
            catch
            {
                try { Directory.Delete(tmp, true); } catch { }
                throw;
            }
            finally { try { File.Delete(zip); } catch { } }
            Log.Host("Version " + v + " is ready to install");
            return v;
        }

        public static bool Verify(byte[] data, byte[] sig, string n, string e)
        {
            try
            {
                using (var rsa = new RSACng())
                {
                    rsa.ImportParameters(new RSAParameters { Modulus = B64Url(n), Exponent = B64Url(e) });
                    if (rsa.KeySize < 2048) return false;
                    return rsa.VerifyData(data, sig, HashAlgorithmName.SHA384, RSASignaturePadding.Pkcs1);
                }
            }
            catch { return false; }
        }

        static byte[] B64Url(string s)
        {
            s = (s ?? "").Replace('-', '+').Replace('_', '/');
            switch (s.Length % 4) { case 2: s += "=="; break; case 3: s += "="; break; }
            return Convert.FromBase64String(s);
        }

        static bool IsHttp(string channel)
        {
            if (channel.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) return true;
            Uri u;
            return Uri.TryCreate(channel, UriKind.Absolute, out u) && u.Scheme == "http" && (u.Host == "localhost" || u.Host == "127.0.0.1");
        }

        static Stream Open(string channel, string name)
        {
            if (IsHttp(channel))
            {
                var req = (HttpWebRequest)WebRequest.Create(channel.TrimEnd('/') + "/" + Uri.EscapeDataString(name));
                req.UserAgent = "AppHost";
                req.Timeout = 30000;
                req.ReadWriteTimeout = 120000;
                req.AllowAutoRedirect = true;
                return req.GetResponse().GetResponseStream();
            }
            if (!Path.IsPathRooted(channel)) throw new InvalidDataException(Lang.T("Kanał aktualizacji musi być adresem https albo folderem."));
            return File.OpenRead(Path.Combine(channel, name));
        }

        static byte[] Fetch(string channel, string name, int max)
        {
            using (var s = Open(channel, name))
            using (var ms = new MemoryStream())
            {
                var buf = new byte[8192];
                int n;
                while ((n = s.Read(buf, 0, buf.Length)) > 0)
                {
                    if (ms.Length + n > max) throw new InvalidDataException(Lang.T("Plik {0} jest za duży.", name));
                    ms.Write(buf, 0, n);
                }
                return ms.ToArray();
            }
        }

        static void Download(string channel, string name, string dest, long size)
        {
            using (var src = Open(channel, name))
            using (var dst = File.Create(dest))
            {
                var buf = new byte[81920];
                long total = 0;
                int n;
                while ((n = src.Read(buf, 0, buf.Length)) > 0)
                {
                    total += n;
                    if (total > size) throw new InvalidDataException(Lang.T("Pobrany plik jest większy, niż podaje opis wydania."));
                    dst.Write(buf, 0, n);
                }
            }
        }

        public static string Sha256(string file)
        {
            using (var sha = SHA256.Create())
            using (var f = File.OpenRead(file))
                return BitConverter.ToString(sha.ComputeHash(f)).Replace("-", "").ToLowerInvariant();
        }

        static void Extract(string zip, string dest)
        {
            var root = Path.GetFullPath(dest).TrimEnd('\\') + "\\";
            Directory.CreateDirectory(root);
            using (var z = ZipFile.OpenRead(zip))
            {
                foreach (var e in z.Entries)
                {
                    var name = e.FullName.Replace('/', '\\');
                    while (name.StartsWith(".\\")) name = name.Substring(2);
                    if (name.Length == 0) continue;
                    var full = Path.GetFullPath(Path.Combine(root, name));
                    if (!full.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException(Lang.T("Paczka zawiera niedozwoloną ścieżkę."));
                    if (name.EndsWith("\\")) { Directory.CreateDirectory(full); continue; }
                    Directory.CreateDirectory(Path.GetDirectoryName(full));
                    e.ExtractToFile(full, true);
                }
            }
        }

        public static string Human(Exception e)
        {
            if (e is InvalidDataException) return e.Message;
            if (e is WebException) return Lang.T("Brak połączenia z kanałem aktualizacji.");
            if (e is FileNotFoundException || e is DirectoryNotFoundException) return Lang.T("W kanale aktualizacji nie ma opisu wydania.");
            return Lang.T("Coś poszło nie tak, szczegóły są w dzienniku.");
        }
    }
}
