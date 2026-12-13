using System;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Integrations;
using RestaurantPOS.Tests.Integrations;
using Xunit;

namespace RestaurantPOS.Tests
{
    // QA4a: outbox, adapter policy (timeout, retries) and the rule that business code never calls an adapter.
    public class IntegrationOutboxTests
    {
        // Messages are queued at the real time, so every run looks a little ahead of it.
        private static DateTime Now => DateTime.UtcNow;

        private static AppDbContext Db(string name, int tenant = 1)
        {
            var options = new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(name).Options;
            return new AppDbContext(options) { CurrentTenantId = tenant };
        }

        private static AdapterPolicy Policy(int maxTries = 3) =>
            new() { Timeout = TimeSpan.FromMilliseconds(200), MaxTries = maxTries, FirstDelay = TimeSpan.FromSeconds(30) };

        private static async Task<IntegrationMessage> Queue(string dbName, string key, int tenant = 1, string kind = "fake")
        {
            using var db = Db(dbName, tenant);
            var message = await new IntegrationOutbox(db).Enqueue(kind, "send-text", new { phone = "9825012345", text = "Bill INV/1" }, key);
            await db.SaveChangesAsync();
            return message;
        }

        private static IntegrationMessage Stored(string dbName, long id)
        {
            using var db = Db(dbName);
            return db.IntegrationMessages.IgnoreQueryFilters().AsNoTracking().Single(m => m.Id == id);
        }

        private static string RepoRoot()
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "RestaurantPOS.csproj")))
                dir = dir.Parent;
            Assert.NotNull(dir);
            return dir!.FullName;
        }

        [Fact]
        public async Task Enqueue_StoresAPendingMessageWithCamelCasePayload()
        {
            var name = Guid.NewGuid().ToString();
            var message = await Queue(name, "bill-7-whatsapp");
            var stored = Stored(name, message.Id);
            Assert.Equal(IntegrationStatus.Pending, stored.Status);
            Assert.Equal("fake", stored.Kind);
            Assert.Equal("send-text", stored.Action);
            Assert.Equal(0, stored.Tries);
            Assert.Equal(1, stored.TenantId);
            using var doc = JsonDocument.Parse(stored.PayloadJson);
            Assert.Equal("9825012345", doc.RootElement.GetProperty("phone").GetString());
        }

        [Fact]
        public async Task Enqueue_SameKeyTwice_GivesOneMessage()
        {
            var name = Guid.NewGuid().ToString();
            var first = await Queue(name, "bill-7-whatsapp");
            var second = await Queue(name, "bill-7-whatsapp");
            Assert.Equal(first.Id, second.Id);
            using var db = Db(name);
            Assert.Equal(1, db.IntegrationMessages.Count());
        }

        [Fact]
        public async Task Enqueue_SameKeyTwiceBeforeSaving_GivesOneMessage()
        {
            using var db = Db(Guid.NewGuid().ToString());
            var outbox = new IntegrationOutbox(db);
            var a = await outbox.Enqueue("fake", "send-text", new { n = 1 }, "k1");
            var b = await outbox.Enqueue("fake", "send-text", new { n = 2 }, "k1");
            Assert.Same(a, b);
            await db.SaveChangesAsync();
            Assert.Equal(1, db.IntegrationMessages.Count());
        }

        [Fact]
        public async Task Enqueue_SameKeyInAnotherBusiness_IsItsOwnMessage()
        {
            var name = Guid.NewGuid().ToString();
            var mine = await Queue(name, "bill-7-whatsapp", tenant: 1);
            var theirs = await Queue(name, "bill-7-whatsapp", tenant: 2);
            Assert.NotEqual(mine.Id, theirs.Id);
            using var db = Db(name, 2);
            Assert.Equal(theirs.Id, db.IntegrationMessages.Single().Id);
        }

        [Theory]
        [InlineData("", "send-text", "k", "Kind must be 1 to 30 characters.")]
        [InlineData("fake", " ", "k", "Action must be 1 to 50 characters.")]
        [InlineData("fake", "send-text", "", "Idempotency key must be 1 to 100 characters.")]
        public async Task Enqueue_BadInput_IsRefused(string kind, string action, string key, string error)
        {
            using var db = Db(Guid.NewGuid().ToString());
            var ex = await Assert.ThrowsAsync<ArgumentException>(() => new IntegrationOutbox(db).Enqueue(kind, action, new { }, key));
            Assert.Equal(error, ex.Message);
        }

        [Fact]
        public async Task Enqueue_TooLongKind_IsRefused()
        {
            using var db = Db(Guid.NewGuid().ToString());
            var ex = await Assert.ThrowsAsync<ArgumentException>(() => new IntegrationOutbox(db).Enqueue(new string('k', 31), "send-text", new { }, "k"));
            Assert.Equal("Kind must be 1 to 30 characters.", ex.Message);
        }

        [Fact]
        public async Task Dispatcher_SendsADueMessage()
        {
            var name = Guid.NewGuid().ToString();
            var message = await Queue(name, "k-ok");
            var fake = new FakeAdapter();
            using (var db = Db(name))
                Assert.Equal(1, await new IntegrationDispatcher(db, new[] { fake }, Policy()).RunOnce(Now.AddMinutes(1)));
            var stored = Stored(name, message.Id);
            Assert.Equal(IntegrationStatus.Sent, stored.Status);
            Assert.Equal(1, stored.Tries);
            Assert.NotNull(stored.SentUtc);
            Assert.Null(stored.LastError);
            Assert.Single(fake.Calls);
            Assert.Equal("send-text", fake.Calls[0].Action);
        }

        [Fact]
        public async Task Dispatcher_SentMessageIsNotSentAgain()
        {
            var name = Guid.NewGuid().ToString();
            await Queue(name, "k-once");
            var fake = new FakeAdapter();
            using (var db = Db(name)) await new IntegrationDispatcher(db, new[] { fake }, Policy()).RunOnce(Now.AddMinutes(1));
            using (var db = Db(name)) Assert.Equal(0, await new IntegrationDispatcher(db, new[] { fake }, Policy()).RunOnce(Now.AddMinutes(2)));
            Assert.Single(fake.Calls);
        }

        [Fact]
        public async Task Dispatcher_RetryableFailure_WaitsLongerEachTime_ThenFails()
        {
            var name = Guid.NewGuid().ToString();
            var message = await Queue(name, "k-retry");
            var fake = new FakeAdapter();
            for (var i = 0; i < 3; i++) fake.Results.Enqueue(AdapterResult.Retry("Service is down."));

            var at = Now.AddMinutes(1);
            using (var db = Db(name)) await new IntegrationDispatcher(db, new[] { fake }, Policy()).RunOnce(at);
            var first = Stored(name, message.Id);
            Assert.Equal(IntegrationStatus.Pending, first.Status);
            Assert.Equal(at.AddSeconds(30), first.NextTryUtc);
            Assert.Equal("Service is down.", first.LastError);

            using (var db = Db(name)) Assert.Equal(0, await new IntegrationDispatcher(db, new[] { fake }, Policy()).RunOnce(at.AddSeconds(10)));

            at = first.NextTryUtc;
            using (var db = Db(name)) await new IntegrationDispatcher(db, new[] { fake }, Policy()).RunOnce(at);
            var second = Stored(name, message.Id);
            Assert.Equal(at.AddSeconds(60), second.NextTryUtc);

            using (var db = Db(name)) await new IntegrationDispatcher(db, new[] { fake }, Policy()).RunOnce(second.NextTryUtc);
            var last = Stored(name, message.Id);
            Assert.Equal(IntegrationStatus.Failed, last.Status);
            Assert.Equal(3, last.Tries);
            Assert.Equal(3, fake.Calls.Count);
        }

        [Fact]
        public async Task Dispatcher_FinalFailure_IsNotRetried()
        {
            var name = Guid.NewGuid().ToString();
            var message = await Queue(name, "k-final");
            var fake = new FakeAdapter();
            fake.Results.Enqueue(AdapterResult.Fail("Phone number is not on WhatsApp."));
            using (var db = Db(name)) await new IntegrationDispatcher(db, new[] { fake }, Policy()).RunOnce(Now.AddMinutes(1));
            var stored = Stored(name, message.Id);
            Assert.Equal(IntegrationStatus.Failed, stored.Status);
            Assert.Equal("Phone number is not on WhatsApp.", stored.LastError);
        }

        [Fact]
        public async Task Dispatcher_SlowAdapter_TimesOutAndIsRetried()
        {
            var name = Guid.NewGuid().ToString();
            var message = await Queue(name, "k-slow");
            var fake = new FakeAdapter { Delay = TimeSpan.FromSeconds(5) };
            using (var db = Db(name)) await new IntegrationDispatcher(db, new[] { fake }, Policy()).RunOnce(Now.AddMinutes(1));
            var stored = Stored(name, message.Id);
            Assert.Equal(IntegrationStatus.Pending, stored.Status);
            Assert.Equal("Timed out.", stored.LastError);
            Assert.Equal(1, stored.Tries);
        }

        [Fact]
        public async Task Dispatcher_AdapterException_KeepsNoSecretText()
        {
            var name = Guid.NewGuid().ToString();
            var message = await Queue(name, "k-throw");
            var fake = new FakeAdapter { Throw = new InvalidOperationException("token=SECRET-123 rejected") };
            using (var db = Db(name)) await new IntegrationDispatcher(db, new[] { fake }, Policy()).RunOnce(Now.AddMinutes(1));
            var stored = Stored(name, message.Id);
            Assert.Equal(IntegrationStatus.Pending, stored.Status);
            Assert.Equal("InvalidOperationException in the adapter.", stored.LastError);
            Assert.DoesNotContain("SECRET", stored.LastError);
        }

        [Fact]
        public async Task Dispatcher_LongError_IsCutTo300()
        {
            var name = Guid.NewGuid().ToString();
            var message = await Queue(name, "k-long");
            var fake = new FakeAdapter();
            fake.Results.Enqueue(AdapterResult.Fail(new string('e', 400)));
            using (var db = Db(name)) await new IntegrationDispatcher(db, new[] { fake }, Policy()).RunOnce(Now.AddMinutes(1));
            Assert.Equal(IntegrationDispatcher.ErrorLength, Stored(name, message.Id).LastError!.Length);
        }

        [Fact]
        public async Task Dispatcher_NoAdapterForKind_FailsTheMessage()
        {
            var name = Guid.NewGuid().ToString();
            var message = await Queue(name, "k-none", kind: "tally");
            using (var db = Db(name)) await new IntegrationDispatcher(db, new[] { new FakeAdapter() }, Policy()).RunOnce(Now.AddMinutes(1));
            var stored = Stored(name, message.Id);
            Assert.Equal(IntegrationStatus.Failed, stored.Status);
            Assert.Equal("No adapter for tally.", stored.LastError);
        }

        [Fact]
        public async Task Dispatcher_SendsEveryBusinessesMessages()
        {
            var name = Guid.NewGuid().ToString();
            var a = await Queue(name, "k-a", tenant: 1);
            var b = await Queue(name, "k-b", tenant: 2);
            var fake = new FakeAdapter();
            using (var db = Db(name)) Assert.Equal(2, await new IntegrationDispatcher(db, new[] { fake }, Policy()).RunOnce(Now.AddMinutes(1)));
            Assert.Equal(IntegrationStatus.Sent, Stored(name, a.Id).Status);
            Assert.Equal(IntegrationStatus.Sent, Stored(name, b.Id).Status);
            Assert.Equal(2, Stored(name, b.Id).TenantId);
        }

        [Fact]
        public void Policy_DelayDoublesUpToTheLimit()
        {
            var policy = new AdapterPolicy();
            Assert.Equal(TimeSpan.FromSeconds(30), policy.DelayAfter(1));
            Assert.Equal(TimeSpan.FromSeconds(60), policy.DelayAfter(2));
            Assert.Equal(TimeSpan.FromSeconds(120), policy.DelayAfter(3));
            Assert.Equal(TimeSpan.FromHours(1), policy.DelayAfter(40));
            Assert.Equal(TimeSpan.FromSeconds(30), policy.DelayAfter(0));
        }

        [Fact]
        public void BusinessModules_NeverCallAnAdapterOrTheDispatcher()
        {
            var modules = Path.Combine(RepoRoot(), "Modules");
            var offenders = Directory.GetFiles(modules, "*.cs", SearchOption.AllDirectories)
                .Where(f => { var t = File.ReadAllText(f); return t.Contains("IIntegrationAdapter") || t.Contains("IntegrationDispatcher"); })
                .Select(f => Path.GetRelativePath(RepoRoot(), f))
                .ToList();
            Assert.True(offenders.Count == 0, "QA4a: only IntegrationOutbox.Enqueue may be used in Modules/: " + string.Join(", ", offenders));
        }
    }
}
