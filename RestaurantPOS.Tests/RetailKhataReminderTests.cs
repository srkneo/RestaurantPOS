using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;
using POSSystem.Retail;
using Xunit;

namespace RestaurantPOS.Tests
{
    // KHR1 (owner, 23 Dec 2026): a reminder to a khata customer, with a link that shows only that customer's own khata.
    public class RetailKhataReminderTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailKhataReminderTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private WebApplicationFactory<Program> Build()
        {
            var dbName = Guid.NewGuid().ToString();
            return _factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            {
                services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
            }));
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string user, string? name = null, string outlet = "1")
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", "1");
            client.DefaultRequestHeaders.Add("X-Test-Outlet", outlet);
            client.DefaultRequestHeaders.Add("X-Test-User", user);
            if (name != null) client.DefaultRequestHeaders.Add("X-Test-Name", name);
            return client;
        }

        // Ramesh owes 150 (bill 200, paid 50); Suresh owes nothing.
        private static async Task<(int Ramesh, int Suresh)> Khata(WebApplicationFactory<Program> f, string? upiId = "shree@okaxis")
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.CurrentTenantId = 1;
            var outlet = await db.Outlets.SingleAsync(o => o.Id == 1);
            var settings = outlet.GetSettings();
            settings.UpiId = upiId;
            outlet.Settings = settings.ToJson();
            outlet.Phone = "0265 2345678";
            var ramesh = new RetailCustomer { Name = "Ramesh Patel", Phone = "9825012345", CreditLimit = 500m, Note = "Neighbour of Asha" };
            var suresh = new RetailCustomer { Name = "Suresh Shah", CreditLimit = 300m };
            db.RetailCustomers.AddRange(ramesh, suresh);
            await db.SaveChangesAsync();
            db.RetailKhataEntries.Add(new RetailKhataEntry { RetailCustomerId = ramesh.Id, Kind = RetailKhataEntry.Bill, Amount = 200m });
            await db.SaveChangesAsync();
            db.RetailKhataEntries.Add(new RetailKhataEntry { RetailCustomerId = ramesh.Id, Kind = RetailKhataEntry.Payment, Amount = 50m, Mode = "cash", Note = "Paid by his son" });
            await db.SaveChangesAsync();
            return (ramesh.Id, suresh.Id);
        }

        private static Task<HttpResponseMessage> Open(WebApplicationFactory<Program> f, string token, string what = "")
        {
            var guest = f.CreateClient();
            guest.DefaultRequestHeaders.Add("X-Test-Tenant", "2");
            return guest.GetAsync($"/api/public/khata/{Uri.EscapeDataString(token)}{what}");
        }

        [Fact]
        public async Task The_reminder_opens_the_customers_own_khata_with_pay_by_upi()
        {
            using var f = Build();
            var (ramesh, _) = await Khata(f);
            var owner = As(f, "admin", "owner-1", "Owner");
            var reminder = (await owner.GetFromJsonAsync<RetailReminderDto>($"/api/retail/khata/customers/{ramesh}/reminder"))!;
            Assert.Equal((150m, "shree@okaxis"), (reminder.Balance, reminder.UpiId));

            var answer = await Open(f, reminder.Token);
            var text = await answer.Content.ReadAsStringAsync();
            var khata = JsonSerializer.Deserialize<PublicKhataDto>(text, new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
            Assert.Equal(("Ramesh Patel", 150m, "0265 2345678"), (khata.Name, khata.Balance, khata.Phone));
            Assert.Equal(new[] { ("payment", 50m), ("bill", 200m) }, khata.Lines.Select(l => (l.Kind, l.Amount)));
            Assert.StartsWith("upi://pay?pa=shree@okaxis&", khata.UpiLink);
            Assert.Contains("&am=150.00&", khata.UpiLink);
            // Notes, the credit limit and other customers stay in the shop.
            // Without the times: the fraction of a second has a 500 in it now and then.
            var words = System.Text.RegularExpressions.Regex.Replace(text, @"\d{4}-\d\d-\d\dT[^""]*", "");
            foreach (var inside in new[] { "Asha", "son", "500", "Suresh" }) Assert.DoesNotContain(inside, words);
            var qr = await Open(f, reminder.Token, "/upi-qr.svg");
            Assert.Equal("image/svg+xml", qr.Content.Headers.ContentType?.MediaType);
        }

        [Fact]
        public async Task The_link_shows_the_khata_as_it_is_now()
        {
            using var f = Build();
            var (ramesh, _) = await Khata(f);
            var owner = As(f, "admin", "owner-1", "Owner");
            var token = (await owner.GetFromJsonAsync<RetailReminderDto>($"/api/retail/khata/customers/{ramesh}/reminder"))!.Token;
            Assert.True((await owner.PostAsJsonAsync($"/api/retail/khata/customers/{ramesh}/payments", new { amount = 150m, mode = "upi" })).IsSuccessStatusCode);
            var khata = (await (await Open(f, token)).Content.ReadFromJsonAsync<PublicKhataDto>())!;
            Assert.Equal(0m, khata.Balance);
            Assert.Null(khata.UpiLink);
            Assert.Equal(HttpStatusCode.NotFound, (await Open(f, token, "/upi-qr.svg")).StatusCode);
        }

        [Fact]
        public async Task Opening_the_message_writes_down_the_day()
        {
            using var f = Build();
            var (ramesh, _) = await Khata(f);
            var manager = As(f, "manager", "manager-1", "Meena");
            Assert.Empty((await manager.GetFromJsonAsync<List<RetailRemindedDto>>("/api/retail/khata/reminders"))!);
            Assert.Equal(HttpStatusCode.OK, (await manager.PostAsync($"/api/retail/khata/customers/{ramesh}/reminded", null)).StatusCode);
            var row = Assert.Single((await manager.GetFromJsonAsync<List<RetailRemindedDto>>("/api/retail/khata/reminders"))!);
            Assert.Equal(ramesh, row.CustomerId);
            Assert.True(DateTime.UtcNow - row.At < TimeSpan.FromMinutes(1));
        }

        [Fact]
        public async Task Nobody_is_reminded_who_owes_nothing_and_cashiers_remind_nobody()
        {
            using var f = Build();
            var (ramesh, suresh) = await Khata(f, upiId: null);
            var owner = As(f, "admin", "owner-1", "Owner");
            Assert.Equal(HttpStatusCode.BadRequest, (await owner.GetAsync($"/api/retail/khata/customers/{suresh}/reminder")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await owner.GetAsync("/api/retail/khata/customers/999/reminder")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await owner.PostAsync("/api/retail/khata/customers/999/reminded", null)).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier", "cashier-1").GetAsync($"/api/retail/khata/customers/{ramesh}/reminder")).StatusCode);

            // No UPI ID: the khata shows without a way to pay.
            var token = (await owner.GetFromJsonAsync<RetailReminderDto>($"/api/retail/khata/customers/{ramesh}/reminder"))!.Token;
            Assert.Null((await (await Open(f, token)).Content.ReadFromJsonAsync<PublicKhataDto>())!.UpiLink);
        }

        [Fact]
        public async Task Any_other_link_opens_nothing()
        {
            using var f = Build();
            var (ramesh, _) = await Khata(f);
            var protection = f.Services.GetRequiredService<IDataProtectionProvider>();
            var token = RetailKhataReminders.TokenFor(protection, 1, ramesh);
            foreach (var wrong in new[] { $"{ramesh}", token[..^4] + "AAAA", new string('A', 500), RetailPublicBillEndpoints.TokenFor(protection, 1, ramesh), RetailKhataReminders.TokenFor(protection, 2, ramesh), RetailKhataReminders.TokenFor(protection, 1, 999) })
                Assert.Equal(HttpStatusCode.NotFound, (await Open(f, wrong)).StatusCode);
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                (await db.Tenants.SingleAsync(t => t.Id == 1)).IsActive = false;
                await db.SaveChangesAsync();
            }
            f.Services.GetRequiredService<TenantStatus>().Forget(1);
            Assert.Equal(HttpStatusCode.NotFound, (await Open(f, token)).StatusCode);
        }
    }
}
