using System.Threading;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

namespace POSSystem.Data
{
    // TESTMEM1 (1 Jan 2027): the server tests start thousands of servers in one program. Two timers of .NET go on after a server is closed and keep all
    // of it in memory: the one of the rate limiter and the one that changes the connections of HttpClient. The tests switch both off with the setting
    // TestServers:Small. In Production this setting does nothing.
    public static class TestServers
    {
        private static bool Small(IConfiguration config, IHostEnvironment environment) => !environment.IsProduction() && config["TestServers:Small"] == "true";

        // what: "RateLimits". A test of a limit switches it on again with the setting TestServers:RateLimits.
        public static bool Without(string what, IConfiguration config, IHostEnvironment environment) => Small(config, environment) && config["TestServers:" + what] != "true";

        public static void KeepSmall(IServiceCollection services, IConfiguration config, IHostEnvironment environment)
        {
            if (Small(config, environment)) services.ConfigureHttpClientDefaults(client => client.SetHandlerLifetime(Timeout.InfiniteTimeSpan));
        }
    }
}
