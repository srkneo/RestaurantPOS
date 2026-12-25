namespace AllInOnePOS.Core.Shop;

public sealed record Ran(int Code, string Output);

// The parts of Windows the shop PC set-up touches. The tests play them; the real ones are in AllInOnePOS.ShopPc.
public interface IShopPc
{
    Ran Run(string file, IReadOnlyList<string> arguments, string? databasePassword = null);
    bool IsPortFree(int port);
    bool HasService(string name);
    // Makes the service, or changes it: started with Windows, as NetworkService (few rights), after the service it needs.
    void SetService(string name, string title, string command, string? needs);
    void RemoveService(string name);
    void StartService(string name);
    void StopService(string name);
    // True when the POS answers and can reach its database, within the time.
    bool WaitForPos(string address, TimeSpan time);
    void Wait(TimeSpan time);
    string UserName { get; }
    void Say(string text);
}
