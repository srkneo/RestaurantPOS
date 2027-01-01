using System;
using System.Runtime.CompilerServices;

namespace RestaurantPOS.Tests
{
    // TESTMEM1: see Shared/TestServers.cs. A test of a limit needs UseSetting("TestServers:RateLimits", "true").
    internal static class SmallTestServers
    {
        [ModuleInitializer]
        internal static void Use() => Environment.SetEnvironmentVariable("TestServers__Small", "true");
    }
}
