namespace AllInOnePOS.Shell;

// Keeps one running copy for each edition and Windows user.
internal sealed class SingleApp : IDisposable
{
    private readonly Mutex _mutex;
    private readonly EventWaitHandle _show;
    private readonly CancellationTokenSource _stop = new();

    public bool IsFirst { get; }
    public Action? OnShow { get; set; }

    public SingleApp(string name)
    {
        _mutex = new Mutex(true, $"Local\\{name}", out var first);
        IsFirst = first;
        _show = new EventWaitHandle(false, EventResetMode.AutoReset, $"Local\\{name}.show");
        if (first) new Thread(Listen) { IsBackground = true, Name = "show" }.Start();
    }

    public void ShowFirst() => _show.Set();

    private void Listen()
    {
        while (WaitHandle.WaitAny([_show, _stop.Token.WaitHandle]) == 0) OnShow?.Invoke();
    }

    public void Dispose()
    {
        _stop.Cancel();
        if (IsFirst) _mutex.ReleaseMutex();
        _mutex.Dispose();
    }
}
