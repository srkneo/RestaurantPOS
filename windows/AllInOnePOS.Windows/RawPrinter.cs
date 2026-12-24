using System.ComponentModel;
using System.Runtime.InteropServices;
using AllInOnePOS.Core;

namespace AllInOnePOS.Shell;

// WIN1b: sends ESC/POS bytes to a printer installed in Windows, through the Windows print spooler, untouched by the driver.
internal static class RawPrinter
{
    private const int DriverV4 = 4;
    private const int AttributeWorkOffline = 0x400;
    private const int StatusOffline = 0x80;
    private const int StatusNotAvailable = 0x1000;

    public static void Print(string printer, byte[] bytes, string title)
    {
        if (!OpenPrinter(printer, out var handle, nint.Zero)) throw new PrintException(PrintMessage.NoPrinter, new Win32Exception().Message);
        try
        {
            if (IsOffline(handle)) throw new PrintException(PrintMessage.Offline, "The printer is offline");
            // A new-style (v4) driver takes untouched bytes under another name.
            var document = new DocInfo { Name = title, DataType = DriverVersion(handle) == DriverV4 ? "XPS_PASS" : "RAW" };
            Check(StartDocPrinter(handle, 1, document) > 0);
            try
            {
                Check(StartPagePrinter(handle));
                Check(WritePrinter(handle, bytes, bytes.Length, out var written) && written == bytes.Length);
                Check(EndPagePrinter(handle));
            }
            finally
            {
                EndDocPrinter(handle);
            }
        }
        finally
        {
            ClosePrinter(handle);
        }
    }

    // Windows knows a USB printer is unplugged or switched off; without this the bill would wait in the queue unseen.
    public static bool IsOffline(string printer)
    {
        if (!OpenPrinter(printer, out var handle, nint.Zero)) return false;
        try
        {
            return IsOffline(handle);
        }
        finally
        {
            ClosePrinter(handle);
        }
    }

    private static bool IsOffline(nint handle)
    {
        // PRINTER_INFO_2: 13 pointers, then Attributes, Priority, DefaultPriority, StartTime, UntilTime, Status.
        var info = Read((nint buffer, int size, out int needed) => GetPrinter(handle, 2, buffer, size, out needed),
            buffer => (Marshal.ReadInt32(buffer, 13 * nint.Size), Marshal.ReadInt32(buffer, (13 * nint.Size) + (5 * sizeof(int)))));
        return (info.Item1 & AttributeWorkOffline) != 0 || (info.Item2 & (StatusOffline | StatusNotAvailable)) != 0;
    }

    // The first number of DRIVER_INFO_2 is the driver's version.
    private static int DriverVersion(nint handle) =>
        Read((nint buffer, int size, out int needed) => GetPrinterDriver(handle, null, 2, buffer, size, out needed), buffer => Marshal.ReadInt32(buffer));

    private delegate bool Ask(nint buffer, int size, out int needed);

    private static T? Read<T>(Ask ask, Func<nint, T> take)
    {
        ask(nint.Zero, 0, out var size);
        if (size <= 0) return default;
        var buffer = Marshal.AllocHGlobal(size);
        try
        {
            return ask(buffer, size, out _) ? take(buffer) : default;
        }
        finally
        {
            Marshal.FreeHGlobal(buffer);
        }
    }

    private static void Check(bool ok)
    {
        if (!ok) throw new PrintException(PrintMessage.Failed, new Win32Exception().Message);
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private sealed class DocInfo
    {
        [MarshalAs(UnmanagedType.LPWStr)] public string Name = "";
        [MarshalAs(UnmanagedType.LPWStr)] public string? OutputFile;
        [MarshalAs(UnmanagedType.LPWStr)] public string DataType = "RAW";
    }

    [DllImport("winspool.drv", EntryPoint = "OpenPrinterW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool OpenPrinter(string printer, out nint handle, nint defaults);

    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool ClosePrinter(nint handle);

    [DllImport("winspool.drv", EntryPoint = "GetPrinterW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool GetPrinter(nint handle, int level, nint buffer, int size, out int needed);

    [DllImport("winspool.drv", EntryPoint = "GetPrinterDriverW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool GetPrinterDriver(nint handle, string? environment, int level, nint buffer, int size, out int needed);

    [DllImport("winspool.drv", EntryPoint = "StartDocPrinterW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern int StartDocPrinter(nint handle, int level, [In] DocInfo document);

    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool EndDocPrinter(nint handle);

    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool StartPagePrinter(nint handle);

    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool EndPagePrinter(nint handle);

    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool WritePrinter(nint handle, byte[] bytes, int size, out int written);
}
