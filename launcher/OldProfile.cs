using System;
using System.IO;

namespace AppHost
{
    public static class OldProfile
    {
        public const int UnusedDays = 14;
        const string Leaving = ".del";

        public static bool Remove(string profile, string replacement, DateTime now)
        {
            var leaving = profile + Leaving;
            var removed = false;
            if (Real(leaving)) removed = Delete(leaving);
            if (!Unneeded(profile, replacement, now)) return removed;
            try { Directory.Move(profile, leaving); }
            catch { return removed; }
            return Delete(leaving);
        }

        public static bool Unneeded(string profile, string replacement, DateTime now)
        {
            try
            {
                if (!Real(profile) || !Directory.Exists(replacement)) return false;
                var state = Path.Combine(profile, "Local State");
                var main = Path.Combine(profile, "Default");
                if (!File.Exists(state) || !Directory.Exists(main)) return false;
                var used = File.GetLastWriteTime(state);
                foreach (var dir in new[] { profile, main })
                    if (Directory.GetLastWriteTime(dir) > used) used = Directory.GetLastWriteTime(dir);
                return (now - used).TotalDays >= UnusedDays;
            }
            catch { return false; }
        }

        static bool Real(string dir)
        {
            return Directory.Exists(dir) && (File.GetAttributes(dir) & FileAttributes.ReparsePoint) == 0;
        }

        static bool Delete(string dir)
        {
            try { Directory.Delete(dir, true); return true; }
            catch { return false; }
        }
    }
}
