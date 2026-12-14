using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace DeckAudio
{
    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator
    {
        int EnumAudioEndpoints(int dataFlow, int stateMask, out IntPtr devices);
        int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
    }

    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    class MMDeviceEnumeratorCo { }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice
    {
        int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
        int OpenPropertyStore(int access, out IntPtr store);
        int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
        int GetState(out int state);
    }

    [ComImport, Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioClient
    {
        int Initialize(int shareMode, int streamFlags, long bufferDuration, long periodicity, IntPtr format, IntPtr sessionGuid);
        int GetBufferSize(out uint frames);
        int GetStreamLatency(out long latency);
        int GetCurrentPadding(out uint padding);
        int IsFormatSupported(int shareMode, IntPtr format, out IntPtr closest);
        int GetMixFormat(out IntPtr format);
        int GetDevicePeriod(out long defaultPeriod, out long minimumPeriod);
        int Start();
        int Stop();
        int Reset();
        int SetEventHandle(IntPtr handle);
        int GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object service);
    }

    [ComImport, Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioCaptureClient
    {
        int GetBuffer(out IntPtr data, out uint frames, out uint flags, out ulong devicePosition, out ulong qpcPosition);
        int ReleaseBuffer(uint frames);
        int GetNextPacketSize(out uint frames);
    }

    static class Program
    {
        const int N = 4096;
        const int RING = 16384;
        const int AUDCLNT_SHAREMODE_SHARED = 0, AUDCLNT_STREAMFLAGS_LOOPBACK = 0x00020000, CLSCTX_ALL = 23;
        const uint SILENT = 0x2;

        static readonly object gate = new object();
        static readonly float[] ring = new float[RING];
        static int ringPos;
        static int lastPacket = Environment.TickCount - 1000;
        static volatile int sampleRate = 48000;
        static volatile bool running = true;
        static TextWriter output;
        static readonly object sayGate = new object();

        [MTAThread]
        static int Main(string[] args)
        {
            int bands = Arg(args, "--bands", 48, 8, 128);
            int fps = Arg(args, "--fps", 30, 10, 60);
            output = new StreamWriter(Console.OpenStandardOutput(), new ASCIIEncoding()) { AutoFlush = true, NewLine = "\n" };
            new Thread(() =>
            {
                try
                {
                    var input = Console.OpenStandardInput();
                    var buf = new byte[64];
                    while (input.Read(buf, 0, buf.Length) > 0) { }
                }
                catch { }
                running = false;
                Environment.Exit(0);
            }) { IsBackground = true, Name = "stdin" }.Start();
            new Thread(Capture) { IsBackground = true, Name = "capture" }.Start();
            Analyze(bands, fps);
            return 0;
        }

        static int Arg(string[] args, string name, int def, int min, int max)
        {
            for (int i = 0; i + 1 < args.Length; i++)
            {
                int v;
                if (args[i] == name && int.TryParse(args[i + 1], out v)) return Math.Max(min, Math.Min(max, v));
            }
            return def;
        }

        static void Say(string line)
        {
            try { lock (sayGate) output.WriteLine(line); }
            catch { running = false; Environment.Exit(0); }
        }

        static void Check(int hr)
        {
            if (hr < 0) Marshal.ThrowExceptionForHR(hr);
        }

        static void Capture()
        {
            string lastError = "";
            while (running)
            {
                try
                {
                    CaptureDevice();
                    continue;
                }
                catch (Exception e)
                {
                    var msg = e.Message.Replace('\r', ' ').Replace('\n', ' ');
                    if (msg != lastError) Say("e " + (msg.Length > 160 ? msg.Substring(0, 160) : msg));
                    lastError = msg;
                }
                Thread.Sleep(2000);
            }
        }

        static void CaptureDevice()
        {
            var en = (IMMDeviceEnumerator)new MMDeviceEnumeratorCo();
            IMMDevice dev;
            Check(en.GetDefaultAudioEndpoint(0, 1, out dev));
            string id;
            Check(dev.GetId(out id));
            object o;
            var iidClient = typeof(IAudioClient).GUID;
            Check(dev.Activate(ref iidClient, CLSCTX_ALL, IntPtr.Zero, out o));
            var client = (IAudioClient)o;
            IntPtr fmt;
            Check(client.GetMixFormat(out fmt));
            int channels, bits;
            bool isFloat;
            try
            {
                int tag = Marshal.ReadInt16(fmt, 0) & 0xFFFF;
                channels = Marshal.ReadInt16(fmt, 2);
                sampleRate = Marshal.ReadInt32(fmt, 4);
                bits = Marshal.ReadInt16(fmt, 14);
                isFloat = tag == 3;
                if (tag == 0xFFFE)
                {
                    var bytes = new byte[16];
                    Marshal.Copy(new IntPtr(fmt.ToInt64() + 24), bytes, 0, 16);
                    isFloat = new Guid(bytes) == new Guid("00000003-0000-0010-8000-00aa00389b71");
                }
                Check(client.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, 1000000, 0, fmt, IntPtr.Zero));
            }
            finally { Marshal.FreeCoTaskMem(fmt); }
            if (channels < 1 || (!isFloat && bits != 16 && bits != 24 && bits != 32)) throw new Exception("Nieobsługiwany format dźwięku");
            object s;
            var iidCapture = typeof(IAudioCaptureClient).GUID;
            Check(client.GetService(ref iidCapture, out s));
            var capture = (IAudioCaptureClient)s;
            Check(client.Start());
            int bytesPer = bits / 8, frameBytes = bytesPer * channels;
            var buf = new byte[0];
            int checkAt = Environment.TickCount;
            try
            {
                while (running)
                {
                    Thread.Sleep(10);
                    uint packet;
                    Check(capture.GetNextPacketSize(out packet));
                    while (packet > 0)
                    {
                        IntPtr data;
                        uint frames, flags;
                        ulong p1, p2;
                        Check(capture.GetBuffer(out data, out frames, out flags, out p1, out p2));
                        int need = (int)frames * frameBytes;
                        if ((flags & SILENT) == 0 && need > 0)
                        {
                            if (buf.Length < need) buf = new byte[need];
                            Marshal.Copy(data, buf, 0, need);
                            Push(buf, (int)frames, channels, bytesPer, isFloat);
                        }
                        Check(capture.ReleaseBuffer(frames));
                        Check(capture.GetNextPacketSize(out packet));
                    }
                    if (Environment.TickCount - checkAt > 2000)
                    {
                        checkAt = Environment.TickCount;
                        IMMDevice now;
                        if (en.GetDefaultAudioEndpoint(0, 1, out now) >= 0)
                        {
                            string nowId;
                            bool other = now.GetId(out nowId) >= 0 && nowId != id;
                            Marshal.ReleaseComObject(now);
                            if (other) return;
                        }
                    }
                }
            }
            finally
            {
                try { client.Stop(); } catch { }
                Marshal.ReleaseComObject(capture);
                Marshal.ReleaseComObject(client);
                Marshal.ReleaseComObject(dev);
                Marshal.ReleaseComObject(en);
            }
        }

        static void Push(byte[] buf, int frames, int channels, int bytesPer, bool isFloat)
        {
            bool loud = false;
            lock (gate)
            {
                for (int f = 0; f < frames; f++)
                {
                    float sum = 0;
                    int at = f * channels * bytesPer;
                    for (int c = 0; c < channels; c++, at += bytesPer)
                    {
                        float v;
                        if (isFloat) v = BitConverter.ToSingle(buf, at);
                        else if (bytesPer == 2) v = BitConverter.ToInt16(buf, at) / 32768f;
                        else if (bytesPer == 3) v = ((buf[at] << 8 | buf[at + 1] << 16 | buf[at + 2] << 24) >> 8) / 8388608f;
                        else v = BitConverter.ToInt32(buf, at) / 2147483648f;
                        sum += v;
                    }
                    float m = sum / channels;
                    if (m > 1e-5f || m < -1e-5f) loud = true;
                    ring[ringPos] = m;
                    ringPos = (ringPos + 1) % RING;
                }
                if (loud) lastPacket = Environment.TickCount;
            }
        }

        static void Analyze(int bands, int fps)
        {
            var window = new float[N];
            for (int i = 0; i < N; i++) window[i] = (float)(0.5 - 0.5 * Math.Cos(2 * Math.PI * i / (N - 1)));
            var re = new double[N];
            var im = new double[N];
            var mag = new double[N / 2 + 1];
            var level = new double[bands];
            var shown = new double[bands];
            var line = new StringBuilder(2 + bands * 2);
            const string HEX = "0123456789abcdef";
            double peak = -30;
            bool silent = true;
            int frameMs = 1000 / fps;
            var clock = System.Diagnostics.Stopwatch.StartNew();
            long next = 0;
            while (running)
            {
                next += frameMs;
                long wait = next - clock.ElapsedMilliseconds;
                if (wait > 0) Thread.Sleep((int)wait);
                else if (wait < -200) next = clock.ElapsedMilliseconds;

                bool quiet;
                lock (gate)
                {
                    quiet = unchecked(Environment.TickCount - lastPacket) > 150;
                    if (!quiet)
                        for (int i = 0; i < N; i++)
                        {
                            re[i] = ring[(ringPos - N + i + RING) % RING] * window[i];
                            im[i] = 0;
                        }
                }
                if (quiet)
                {
                    bool any = false;
                    for (int b = 0; b < bands; b++)
                    {
                        shown[b] *= 0.78;
                        if (shown[b] < 0.01) shown[b] = 0;
                        if (shown[b] > 0) any = true;
                    }
                    if (!any)
                    {
                        if (!silent) Say("z");
                        silent = true;
                        continue;
                    }
                }
                else
                {
                    silent = false;
                    Fft(re, im);
                    double norm = 4.0 / N;
                    for (int k = 0; k <= N / 2; k++) mag[k] = Math.Sqrt(re[k] * re[k] + im[k] * im[k]) * norm;
                    double sr = sampleRate, bw = sr / N;
                    double lo = 40, hi = Math.Min(16000, sr * 0.45), ratio = Math.Pow(hi / lo, 1.0 / bands);
                    double frameMax = -120;
                    for (int b = 0; b < bands; b++)
                    {
                        double f0 = lo * Math.Pow(ratio, b), f1 = f0 * ratio, fc = Math.Sqrt(f0 * f1);
                        double a = f0 / bw, z = f1 / bw, m = 0;
                        if (z - a < 1.5)
                        {
                            double x = fc / bw;
                            int i0 = (int)Math.Floor(x);
                            double t = x - i0;
                            m = mag[Math.Min(N / 2, i0)] * (1 - t) + mag[Math.Min(N / 2, i0 + 1)] * t;
                        }
                        else
                        {
                            for (int k = (int)Math.Ceiling(a); k <= (int)Math.Floor(z) && k <= N / 2; k++) m = Math.Max(m, mag[k]);
                        }
                        double db = 20 * Math.Log10(m + 1e-9) + 3.0 * Math.Log(fc / 1000.0, 2);
                        level[b] = db;
                        if (db > frameMax) frameMax = db;
                    }
                    peak = Math.Max(frameMax, peak - 0.12);
                    double top = Math.Max(peak, -42), floor = top - 48;
                    for (int b = 0; b < bands; b++)
                    {
                        double v = Math.Max(0, Math.Min(1, (level[b] - floor) / (top - floor)));
                        v = Math.Pow(v, 1.35);
                        shown[b] += (v - shown[b]) * (v > shown[b] ? 0.7 : 0.24);
                    }
                }
                line.Length = 0;
                line.Append("b ");
                for (int b = 0; b < bands; b++)
                {
                    int v = (int)Math.Round(Math.Max(0, Math.Min(1, shown[b])) * 255);
                    line.Append(HEX[v >> 4]).Append(HEX[v & 15]);
                }
                Say(line.ToString());
            }
        }

        static void Fft(double[] re, double[] im)
        {
            int n = re.Length;
            for (int i = 1, j = 0; i < n; i++)
            {
                int bit = n >> 1;
                for (; (j & bit) != 0; bit >>= 1) j ^= bit;
                j ^= bit;
                if (i < j)
                {
                    double t = re[i]; re[i] = re[j]; re[j] = t;
                    t = im[i]; im[i] = im[j]; im[j] = t;
                }
            }
            for (int len = 2; len <= n; len <<= 1)
            {
                double ang = -2 * Math.PI / len, wr = Math.Cos(ang), wi = Math.Sin(ang);
                for (int i = 0; i < n; i += len)
                {
                    double cr = 1, ci = 0;
                    int half = len >> 1;
                    for (int k = 0; k < half; k++)
                    {
                        int a = i + k, b = a + half;
                        double xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
                        re[b] = re[a] - xr; im[b] = im[a] - xi;
                        re[a] += xr; im[a] += xi;
                        double nr = cr * wr - ci * wi;
                        ci = cr * wi + ci * wr;
                        cr = nr;
                    }
                }
            }
        }
    }
}
