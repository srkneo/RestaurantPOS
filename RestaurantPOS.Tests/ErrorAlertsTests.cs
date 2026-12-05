using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Runtime.CompilerServices;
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
    }
}
