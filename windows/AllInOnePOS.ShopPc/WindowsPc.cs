using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Runtime.Versioning;
using System.ServiceProcess;
using System.Text;
using AllInOnePOS.Core.Shop;

[assembly: SupportedOSPlatform("windows")]

namespace AllInOnePOS.ShopPc;

internal sealed class WindowsPc : IShopPc, IDisposable
{
    private static readonly TimeSpan ServiceTime = TimeSpan.FromSeconds(90);
    private readonly StreamWriter _log;
    private readonly string? _messageFile;

    public WindowsPc(string logFile, string? messageFile)
    {
        _messageFile = messageFile;
        Directory.CreateDirectory(Path.GetDirectoryName(logFile)!);
        _log = new StreamWriter(logFile, true) { AutoFlush = true };
        _log.WriteLine($"---- {DateTime.Now:yyyy-MM-dd HH:mm:ss} {string.Join(' ', Environment.GetCommandLineArgs().Skip(1))}");
    }

    public string UserName => $@"{Environment.UserDomainName}\{Environment.UserName}";

    public Ran Run(string file, IReadOnlyList<string> arguments, string? databasePassword = null)
    {
        var start = new ProcessStartInfo(file, arguments) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, RedirectStandardInput = true };
        if (databasePassword is not null) start.Environment["PGPASSWORD"] = databasePassword;
        using var process = Process.Start(start) ?? throw new InvalidOperationException($"{file} did not start");
        process.StandardInput.Close();
        var output = new StringBuilder();
        void Add(object sender, DataReceivedEventArgs e)
        {
            if (e.Data is null) return;
            lock (output) output.AppendLine(e.Data);
        }
        process.OutputDataReceived += Add;
        process.ErrorDataReceived += Add;
        process.BeginOutputReadLine();
        process.BeginErrorReadLine();
        process.WaitForExit();
        var ran = new Ran(process.ExitCode, output.ToString());
        // Never the arguments of a program that could hold a secret: only its name and what it said.
        _log.WriteLine($"{Path.GetFileName(file)} {arguments[0]} -> {ran.Code} {ran.Output.Trim()}");
        return ran;
    }

    public bool IsPortFree(int port)
    {
        try
        {
            using var listener = new TcpListener(IPAddress.Any, port) { ExclusiveAddressUse = true };
            listener.Start();
            return true;
        }
        catch (SocketException)
        {
            return false;
        }
    }

    public bool HasService(string name) => ServiceController.GetServices().Any(s => string.Equals(s.ServiceName, name, StringComparison.OrdinalIgnoreCase));

    public void SetService(string name, string title, string command, string? needs) => ServiceManager.Set(name, title, command, needs);

    public void RemoveService(string name) => ServiceManager.Remove(name);

    public void StartService(string name) => Reach(name, ServiceControllerStatus.Running, s => s.Start());

    public void StopService(string name)
    {
        if (HasService(name)) Reach(name, ServiceControllerStatus.Stopped, s => s.Stop());
    }

    private void Reach(string name, ServiceControllerStatus wanted, Action<ServiceController> act)
    {
        using var service = new ServiceController(name);
        try
        {
            if (service.Status != wanted)
            {
                // On its way to the other side (the PC was just switched on): let it arrive first.
                if (service.Status == ServiceControllerStatus.StartPending && wanted == ServiceControllerStatus.Stopped) service.WaitForStatus(ServiceControllerStatus.Running, ServiceTime);
                if (service.Status == ServiceControllerStatus.StopPending && wanted == ServiceControllerStatus.Running) service.WaitForStatus(ServiceControllerStatus.Stopped, ServiceTime);
                if (service.Status is not (ServiceControllerStatus.StartPending or ServiceControllerStatus.StopPending)) act(service);
                service.WaitForStatus(wanted, ServiceTime);
            }
            _log.WriteLine($"{name}: {wanted}");
        }
        catch (Exception e) when (e is System.ServiceProcess.TimeoutException or InvalidOperationException)
        {
            throw new ShopException($"The service {name} is not {(wanted == ServiceControllerStatus.Running ? "running" : "stopped")}: {(e.InnerException ?? e).Message}");
        }
    }

    public bool WaitForPos(string address, TimeSpan time)
    {
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(5) };
        for (var end = DateTime.UtcNow + time; DateTime.UtcNow < end; Thread.Sleep(1000))
        {
            try
            {
                using var answer = http.GetAsync(address + "/health/ready").GetAwaiter().GetResult();
                if (answer.IsSuccessStatusCode) return true;
            }
            catch (Exception e) when (e is HttpRequestException or TaskCanceledException)
            {
                // Not yet.
            }
        }
        return false;
    }

    public void Wait(TimeSpan time) => Thread.Sleep(time);

    public void Say(string text)
    {
        Console.WriteLine(text);
        _log.WriteLine(text);
        // The installer shows the last line when something went wrong.
        if (_messageFile is not null) File.WriteAllText(_messageFile, text);
    }

    public void Dispose() => _log.Dispose();
}
