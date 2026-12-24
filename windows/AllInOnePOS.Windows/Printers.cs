using System.Drawing.Printing;
using AllInOnePOS.Core;

namespace AllInOnePOS.Shell;

// The printers installed in Windows, receipt printers first.
internal static class Printers
{
    public static List<PrinterInfo> List()
    {
        try
        {
            return PrinterInfo.Order(PrinterSettings.InstalledPrinters.Cast<string>(), new PrinterSettings().PrinterName);
        }
        catch (System.ComponentModel.Win32Exception)
        {
            // The print spooler of Windows is off.
            return [];
        }
    }
}
