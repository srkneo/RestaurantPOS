using System.ComponentModel;
using System.Runtime.InteropServices;
using AllInOnePOS.Core.Shop;

namespace AllInOnePOS.ShopPc;

// Registers services with Windows itself (advapi32), so no text of a command line tool has to be read.
internal static class ServiceManager
{
    private const uint AllAccess = 0xF003F;
    private const uint ServiceAll = 0xF01FF;
    private const uint OwnProcess = 0x10;
    private const uint AutoStart = 2;
    private const uint ErrorNormal = 1;
    private const int DoesNotExist = 1060;
    private const string Account = @"NT AUTHORITY\NetworkService";

    public static void Set(string name, string title, string command, string? needs) => With(manager =>
    {
        // Each name ends with a zero, and the list with one more.
        var list = needs is null ? "\0" : needs + "\0";
        var service = OpenService(manager, name, ServiceAll);
        if (service == nint.Zero && Marshal.GetLastWin32Error() == DoesNotExist)
            service = CreateService(manager, name, title, ServiceAll, OwnProcess, AutoStart, ErrorNormal, command, null, nint.Zero, list, Account, "");
        else if (service != nint.Zero)
            Check(ChangeServiceConfig(service, OwnProcess, AutoStart, ErrorNormal, command, null, nint.Zero, list, Account, "", title), name);
        Check(service != nint.Zero, name);
        CloseServiceHandle(service);
    });

    public static void Remove(string name) => With(manager =>
    {
        var service = OpenService(manager, name, ServiceAll);
        Check(service != nint.Zero, name);
        var done = DeleteService(service);
        var error = Marshal.GetLastWin32Error();
        CloseServiceHandle(service);
        if (!done) throw new ShopException($"The service {name} could not be removed: {new Win32Exception(error).Message}");
    });

    private static void With(Action<nint> act)
    {
        var manager = OpenSCManager(null, null, AllAccess);
        if (manager == nint.Zero) throw new ShopException("Windows does not allow this. Run the installer as administrator.");
        try
        {
            act(manager);
        }
        finally
        {
            CloseServiceHandle(manager);
        }
    }

    private static void Check(bool ok, string name)
    {
        if (!ok) throw new ShopException($"The service {name} could not be registered: {new Win32Exception().Message}");
    }

    [DllImport("advapi32.dll", EntryPoint = "OpenSCManagerW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern nint OpenSCManager(string? machine, string? database, uint access);

    [DllImport("advapi32.dll", EntryPoint = "OpenServiceW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern nint OpenService(nint manager, string name, uint access);

    [DllImport("advapi32.dll", EntryPoint = "CreateServiceW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern nint CreateService(nint manager, string name, string title, uint access, uint type, uint start, uint error, string command,
        string? group, nint tag, string dependencies, string account, string password);

    [DllImport("advapi32.dll", EntryPoint = "ChangeServiceConfigW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool ChangeServiceConfig(nint service, uint type, uint start, uint error, string command,
        string? group, nint tag, string dependencies, string account, string password, string title);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool DeleteService(nint service);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool CloseServiceHandle(nint handle);
}
