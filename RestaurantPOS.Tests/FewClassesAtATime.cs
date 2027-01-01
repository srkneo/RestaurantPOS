using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using Xunit.Abstractions;
using Xunit.Sdk;

[assembly: Xunit.TestFramework("RestaurantPOS.Tests.FewClassesAtATime", "RestaurantPOS.Tests")]

namespace RestaurantPOS.Tests
{
    // TESTMEM1 (1 Jan 2027): xUnit begins every test class at once and runs their tests in turns. The servers of a class are closed when its last test
    // is done, so nearly all servers of a round stayed open: 3 GB after 150 tests. Here a class begins only when another one is done.
    public sealed class FewClassesAtATime : XunitTestFramework
    {
        public FewClassesAtATime(IMessageSink messageSink) : base(messageSink) { }

        protected override ITestFrameworkExecutor CreateExecutor(AssemblyName assemblyName) => new Executor(assemblyName, SourceInformationProvider, DiagnosticMessageSink);

        private sealed class Executor : XunitTestFrameworkExecutor
        {
            public Executor(AssemblyName assemblyName, ISourceInformationProvider source, IMessageSink diagnostics) : base(assemblyName, source, diagnostics) { }

            protected override async void RunTestCases(IEnumerable<IXunitTestCase> testCases, IMessageSink executionMessageSink, ITestFrameworkExecutionOptions executionOptions)
            {
                using var runner = new Runner(TestAssembly, testCases, DiagnosticMessageSink, executionMessageSink, executionOptions);
                await runner.RunAsync();
            }
        }

        private sealed class Runner : XunitTestAssemblyRunner
        {
            // One class for each processor, but also only one for each 3 GB of memory, and never less than two.
            private static readonly int AtATime = Math.Clamp((int)(GC.GetGCMemoryInfo().TotalAvailableMemoryBytes / (3L << 30)), 2, Math.Max(2, Environment.ProcessorCount));
            private readonly SemaphoreSlim _classes = new(AtATime);

            public Runner(ITestAssembly testAssembly, IEnumerable<IXunitTestCase> testCases, IMessageSink diagnostics, IMessageSink execution, ITestFrameworkExecutionOptions options)
                : base(testAssembly, testCases, diagnostics, execution, options) { }

            protected override async Task<RunSummary> RunTestCollectionAsync(IMessageBus messageBus, ITestCollection testCollection, IEnumerable<IXunitTestCase> testCases, CancellationTokenSource cancellationTokenSource)
            {
                await _classes.WaitAsync(cancellationTokenSource.Token);
                try { return await base.RunTestCollectionAsync(messageBus, testCollection, testCases, cancellationTokenSource); }
                finally { _classes.Release(); }
            }
        }
    }
}
