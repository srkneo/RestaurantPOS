using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;
using POSSystem.Alerts;
using POSSystem.Tests.AlertHelpers;
using Xunit;

namespace POSSystem.Tests.AlertHelpers
{
    internal static class FakePosThrower
    {
        [MethodImpl(MethodImplOptions.NoInlining)]
        public static void ThrowViaSystem()
        {
            Action inner = ThrowDeep;
            new[] { inner }.ToList().ForEach(a => a());
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static void ThrowDeep() => InnerMost();

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static void InnerMost() => int.Parse("not-a-number");
    }

    internal static class DeepChainThrower
    {
        [MethodImpl(MethodImplOptions.NoInlining)]
        public static void One() => Two();

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static void Two() => Three();

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static void Three() => Four();

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static void Four() => throw new InvalidOperationException("deep-boom");
    }

    internal static class WrappedThrower
    {
        [MethodImpl(MethodImplOptions.NoInlining)]
        public static void OuterWrap()
        {
            try
            {
                MiddleWrap();
            }
            catch (Exception ex)
            {
                throw new ApplicationException("outer-wrap-msg", ex);
            }
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static void MiddleWrap()
        {
            try
            {
                InnerCaller();
            }
            catch (Exception ex)
            {
                throw new InvalidDataException("middle-wrap-msg", ex);
            }
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static void InnerCaller() => InnerRealBug();

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static void InnerRealBug() => throw new InvalidOperationException("inner-root-boom");

        [MethodImpl(MethodImplOptions.NoInlining)]
        public static void ThrowWithUnthrownInner() =>
            throw new ApplicationException("outer-caught", new InvalidCastException("unthrown-inner"));

        [MethodImpl(MethodImplOptions.NoInlining)]
        public static async Task FailingTaskAsync()
        {
            await Task.Yield();
            InnerAsyncBug();
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static void InnerAsyncBug() => throw new InvalidOperationException("whenall-boom");
    }
}

namespace RestaurantPOS.Tests
{
    public class ErrorAlertsTests
    {
        [Fact]
        public void Exception_From_PosSystem_Includes_Where_With_File_Line_Method_And_Skips_System_Frames()
        {
            var queue = new ErrorAlertQueue();
            var logger = new ErrorAlertLogger("POSSystem.Modules.Billing.BillService", queue);

            Exception? caught = null;
            try { FakePosThrower.ThrowViaSystem(); }
            catch (Exception ex) { caught = ex; }

            logger.Log(LogLevel.Error, new EventId(1), "Could not save bill", caught, (s, _) => s);

            var item = Assert.Single(queue.Take(10).Items);
            var whereLine = item.Split('\n').FirstOrDefault(l => l.Contains("where:"));
            Assert.NotNull(whereLine);
            Assert.Contains("RestaurantPOS.Tests/ErrorAlertsTests.cs:", whereLine!);
            Assert.Contains("InnerMost", whereLine);
            Assert.Contains("ThrowDeep", whereLine);
            Assert.Contains("ThrowViaSystem", whereLine);
            Assert.DoesNotContain("System.", whereLine);
            Assert.DoesNotContain("Microsoft.", whereLine);
        }

        [Fact]
        public void Where_Caps_At_Three_PosSystem_Frames()
        {
            var queue = new ErrorAlertQueue();
            var logger = new ErrorAlertLogger("POSSystem.Modules.Billing.BillService", queue);

            Exception? caught = null;
            try { DeepChainThrower.One(); }
            catch (Exception ex) { caught = ex; }

            logger.Log(LogLevel.Error, new EventId(1), "Chain failed", caught, (s, _) => s);

            var item = Assert.Single(queue.Take(10).Items);
            var whereLine = item.Split('\n').Single(l => l.Contains("where:"));
            Assert.Equal(3, whereLine.Split(" < ").Length);
            Assert.Contains("Four", whereLine);
            Assert.DoesNotContain(" One", whereLine);
        }

        [Fact]
        public void Without_Line_Info_Writes_Type_Dot_Method()
        {
            MethodBase method = typeof(FakePosThrower).GetMethod(nameof(FakePosThrower.ThrowViaSystem))!;
            var formatted = ErrorAlertLogger.FormatFrame(typeof(FakePosThrower), method, null, 0);
            Assert.Equal("FakePosThrower.ThrowViaSystem", formatted);
        }

        [Fact]
        public void Request_Line_Omitted_When_No_HttpContext()
        {
            var queue = new ErrorAlertQueue();
            var logger = new ErrorAlertLogger("POSSystem.Modules.Billing.BillService", queue, new HttpContextAccessor(), "2.5.6");

            logger.Log(LogLevel.Error, new EventId(1), "Background error", new InvalidOperationException("oops"), (s, _) => s);

            var item = Assert.Single(queue.Take(10).Items);
            Assert.DoesNotContain("request:", item);
        }

        [Fact]
        public void Request_Line_Includes_Method_Path_TraceId_Version_Without_QueryString_Or_Extra_Data()
        {
            var ctx = new DefaultHttpContext();
            ctx.Request.Method = "POST";
            ctx.Request.Path = "/api/bills/12/pay";
            ctx.Request.QueryString = new QueryString("?phone=9876543210&token=secret123");
            ctx.Request.Headers.Authorization = "Bearer super-secret-jwt";
            ctx.TraceIdentifier = "0HN8ABC123";

            var accessor = new HttpContextAccessor { HttpContext = ctx };
            var queue = new ErrorAlertQueue();
            var logger = new ErrorAlertLogger("POSSystem.Modules.Billing.BillService", queue, accessor, "2.5.6");

            logger.Log(LogLevel.Error, new EventId(1), "Payment failed", new InvalidOperationException("db down"), (s, _) => s);

            var item = Assert.Single(queue.Take(10).Items);
            Assert.Contains("request: POST /api/bills/12/pay  id: 0HN8ABC123  v2.5.6", item);
            Assert.DoesNotContain("9876543210", item);
            Assert.DoesNotContain("secret123", item);
            Assert.DoesNotContain("super-secret-jwt", item);
            Assert.DoesNotContain("?", item);
        }

        [Fact]
        public void Long_Message_Capped_At_400_Without_Cutting_Where_And_Total_Message_Under_3900()
        {
            var ctx = new DefaultHttpContext();
            ctx.Request.Method = "GET";
            ctx.Request.Path = "/api/orders";
            ctx.TraceIdentifier = "req-1";
            var accessor = new HttpContextAccessor { HttpContext = ctx };

            var queue = new ErrorAlertQueue();
            var logger = new ErrorAlertLogger("POSSystem.Modules.Billing.BillService", queue, accessor, "2.5.6");

            Exception? caught = null;
            try { DeepChainThrower.One(); }
            catch (Exception ex) { caught = ex; }

            var hugeMsg = new string('X', 600);
            for (var i = 0; i < 10; i++)
                logger.Log(LogLevel.Error, new EventId(1), hugeMsg, caught, (s, _) => s);

            var (items, dropped) = queue.Take(10);
            var firstHead = items[0].Split('\n')[0];
            Assert.True(firstHead.Length <= 403);
            Assert.EndsWith("...", firstHead);
            Assert.Contains("where: RestaurantPOS.Tests/ErrorAlertsTests.cs:", items[0]);
            Assert.Contains("Four", items[0]);
            Assert.Contains("Three", items[0]);
            Assert.Contains("Two", items[0]);

            var composed = ErrorAlertSender.Compose("AllInOne POS", items, dropped + 3);
            Assert.True(composed.Length <= 3900);
        }

        [Fact]
        public void Wrapped_Exception_Uses_Deepest_PosSystem_Frame_Type_Message_And_WrappedIn()
        {
            var queue = new ErrorAlertQueue();
            var logger = new ErrorAlertLogger("POSSystem.Modules.Billing.BillService", queue);

            Exception? caught = null;
            try { WrappedThrower.OuterWrap(); }
            catch (Exception ex) { caught = ex; }

            logger.Log(LogLevel.Error, new EventId(1), "Save failed", caught, (s, _) => s);

            var item = Assert.Single(queue.Take(10).Items);
            var lines = item.Split('\n');
            Assert.Contains("InvalidOperationException: inner-root-boom", lines[0]);
            Assert.DoesNotContain("outer-wrap-msg", lines[0]);
            Assert.DoesNotContain("middle-wrap-msg", lines[0]);

            var whereLine = lines.Single(l => l.Contains("where:"));
            Assert.Contains("RestaurantPOS.Tests/ErrorAlertsTests.cs:", whereLine);
            Assert.StartsWith("  where: RestaurantPOS.Tests/ErrorAlertsTests.cs:", whereLine);
            Assert.Contains("InnerRealBug", whereLine);
            Assert.Contains("InnerCaller", whereLine);
            Assert.Contains("MiddleWrap", whereLine);
            Assert.Contains("wrapped in: ApplicationException", item);
        }

        [Fact]
        public async Task AggregateException_From_TaskWhenAll_Points_To_Inner_Failure()
        {
            var queue = new ErrorAlertQueue();
            var logger = new ErrorAlertLogger("POSSystem.Modules.Billing.BillService", queue);

            AggregateException? caught = null;
            var all = Task.WhenAll(WrappedThrower.FailingTaskAsync());
            try { await all; }
            catch { caught = all.Exception; }

            Assert.NotNull(caught);
            logger.Log(LogLevel.Error, new EventId(1), "Batch failed", caught, (s, _) => s);

            var item = Assert.Single(queue.Take(10).Items);
            Assert.Contains("InvalidOperationException: whenall-boom", item.Split('\n')[0]);
            var whereLine = item.Split('\n').Single(l => l.Contains("where:"));
            Assert.Contains("RestaurantPOS.Tests/ErrorAlertsTests.cs:", whereLine);
            Assert.Contains("InnerAsyncBug", whereLine);
            Assert.Contains("FailingTaskAsync", whereLine);
            Assert.Contains("wrapped in: AggregateException", item);
        }

        [Fact]
        public void Unwrapped_Exception_Has_No_WrappedIn_And_Outer_With_NoPosInner_Keeps_Outer()
        {
            var queue = new ErrorAlertQueue();
            var logger = new ErrorAlertLogger("POSSystem.Modules.Billing.BillService", queue);

            Exception? caught = null;
            try { DeepChainThrower.One(); }
            catch (Exception ex) { caught = ex; }

            logger.Log(LogLevel.Error, new EventId(1), "Plain failure", caught, (s, _) => s);
            var plain = Assert.Single(queue.Take(10).Items);
            Assert.DoesNotContain("wrapped in:", plain);
            Assert.Contains("InvalidOperationException: deep-boom", plain);

            Exception? wrappedNoStackInner = null;
            try { WrappedThrower.ThrowWithUnthrownInner(); }
            catch (Exception ex) { wrappedNoStackInner = ex; }

            logger.Log(LogLevel.Error, new EventId(1), "Wrapped no inner frames", wrappedNoStackInner, (s, _) => s);
            var item = Assert.Single(queue.Take(10).Items);
            Assert.Contains("ApplicationException: outer-caught", item);
            Assert.DoesNotContain("wrapped in:", item);
            Assert.Contains("where: RestaurantPOS.Tests/ErrorAlertsTests.cs:", item);
            Assert.Contains("ThrowWithUnthrownInner", item);
        }

        [Fact]
        public void BrowserErrors_Headline_CappedAt400_KeepsRawStackFrames_AndRequestVersion()
        {
            var ctx = new DefaultHttpContext();
            ctx.Request.Method = "POST";
            ctx.Request.Path = "/api/client-errors";
            ctx.TraceIdentifier = "br-1";
            var accessor = new HttpContextAccessor { HttpContext = ctx };

            var queue = new ErrorAlertQueue();
            var logger = new ErrorAlertLogger("BrowserErrors", queue, accessor, "2.5.8");

            var msg = new string('B', 450) + " on /pos (error) v2.5.8\n  at addItem (https://pos/assets/index-x.js:1:23456)\n  at onClick (https://pos/assets/index-x.js:1:24000)";
            logger.Log(LogLevel.Error, new EventId(1), msg, null, (s, _) => s);

            var item = Assert.Single(queue.Take(10).Items);
            var lines = item.Split('\n');
            Assert.True(lines[0].Length <= 403);
            Assert.EndsWith("...", lines[0]);
            Assert.Contains("at addItem (https://pos/assets/index-x.js:1:23456)", item);
            Assert.Contains("at onClick (https://pos/assets/index-x.js:1:24000)", item);
            Assert.Contains("request: POST /api/client-errors  id: br-1  v2.5.8", item);
        }
    }
}
