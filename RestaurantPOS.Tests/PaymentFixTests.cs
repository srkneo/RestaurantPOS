using System;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    public class PaymentFixTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string GoodPassword = "Staff#2026x";
        private readonly WebApplicationFactory<Program> _factory;

        public PaymentFixTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private record Setup(WebApplicationFactory<Program> Factory, int TableId, int PaneerId, int ColaId);

        // Regular GST restaurant; 2 x Paneer Tikka 220 (5%) + Cola 60 (18%) = bill of 533.
        private Setup Build()
        {
            var dbName = Guid.NewGuid().ToString();
            var f = _factory.WithWebHostBuilder(builder =>
            {
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                    services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                    services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
                });
            });
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var outlet = db.Outlets.Single(o => o.Id == 1);
            var settings = outlet.GetSettings();
            settings.TaxMode = TaxMode.Regular;
            outlet.Settings = settings.ToJson();
            outlet.BusinessDayStartHour = TestBusinessDay.SafeStartHour(outlet.TimeZone, DateTime.UtcNow);
            outlet.Gstin = "24ABCDE1234F1Z5";
            var category = new MenuCategory { Name = "Mains", SortOrder = 1 };
            db.MenuCategories.Add(category);
            var table = new RestaurantTable { TableNumber = "5", QRCodeString = "t1-5", SortOrder = 5 };
            db.RestaurantTables.Add(table);
            db.SaveChanges();
            var paneer = new MenuItem { Name = "Paneer Tikka", Price = 220m, Category = "Mains", CategoryId = category.Id, TaxRate = 5m };
            var cola = new MenuItem { Name = "Cola", Price = 60m, Category = "Mains", CategoryId = category.Id, TaxRate = 18m };
            db.MenuItems.AddRange(paneer, cola);
            db.SaveChanges();
            return new Setup(f, table.Id, paneer.Id, cola.Id);
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role)
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", "1");
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        private static async Task<int> BilledOrder(Setup s, HttpClient client)
        {
            var order = await client.PostAsync("/api/orders", Json(new
            {
                table = s.TableId,
                items = new object[] { new { menuItemId = s.PaneerId, quantity = 2 }, new { menuItemId = s.ColaId, quantity = 1 } },
                clientOrderId = Guid.NewGuid()
            }));
            Assert.Equal(HttpStatusCode.OK, order.StatusCode);
            var orderId = (await Read(order)).GetProperty("orderId").GetInt32();
            var bill = await client.PostAsync($"/api/orders/{orderId}/bill", Json(new { }));
            Assert.Equal(HttpStatusCode.Created, bill.StatusCode);
            return (await Read(bill)).GetProperty("id").GetInt32();
        }

        private static async Task<string> AddStaff(WebApplicationFactory<Program> f, string email, string name, string role)
        {
            var response = await As(f, "admin").PostAsync("/api/staff", Json(new { email, displayName = name, role, password = GoodPassword, isDevice = false }));
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            return (await Read(response)).GetProperty("id").GetString()!;
        }

        private static Task<HttpResponseMessage> SetPin(WebApplicationFactory<Program> f, string id, string pin) =>
            As(f, "admin").PutAsync($"/api/staff/{id}/pin", Json(new { pin }));

        private static Task<HttpResponseMessage> Fix(HttpClient c, int bill, int payment, string? method, int version, string? pin = null) =>
            c.PostAsync($"/api/bills/{bill}/payments/{payment}/method", Json(new { method, version, approverPin = pin }));

        private static async Task<string> Refused(HttpResponseMessage res, HttpStatusCode status)
        {
            Assert.Equal(status, res.StatusCode);
            return (await Read(res)).GetProperty("message").GetString()!;
        }

        [Fact]
        public async Task Cash_becomes_upi_with_the_manager_pin_and_the_drawer_and_the_log_know_it()
        {
            var s = Build();
            using var f = s.Factory;
            await SetPin(f, await AddStaff(f, "meena@test.local", "Meena", "manager"), "4321");
            var cashier = As(f, "cashier");
            await cashier.PostAsync("/api/shifts/open", Json(new { openingCash = 1000 }));
            var id = await BilledOrder(s, cashier);
            var paid = await Read(await cashier.PostAsync($"/api/bills/{id}/payments", Json(new { method = "cash", amount = 533, tendered = 600, version = 1 })));
            var payment = paid.GetProperty("payments")[0].GetProperty("id").GetInt32();
            var version = paid.GetProperty("version").GetInt32();

            Assert.Equal(HttpStatusCode.Forbidden, (await Fix(cashier, id, payment, "Upi", version)).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await Fix(cashier, id, payment, "Upi", version, "9999")).StatusCode);
            var res = await Fix(cashier, id, payment, "Upi", version, "4321");
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var bill = await Read(res);
            Assert.Equal("Paid", bill.GetProperty("status").GetString());
            Assert.Equal("Upi", bill.GetProperty("payments")[0].GetProperty("method").GetString());
            Assert.Equal(533m, bill.GetProperty("amountPaid").GetDecimal());
            Assert.Equal(JsonValueKind.Null, bill.GetProperty("payments")[0].GetProperty("change").ValueKind);
            Assert.Equal(1000m, (await Read(await cashier.GetAsync("/api/shifts/current"))).GetProperty("shift").GetProperty("expectedCash").GetDecimal());

            // Back again by a manager, without a PIN; an old version of the bill is refused.
            var manager = As(f, "manager");
            Assert.Equal("This bill was changed on another screen.", await Refused(await Fix(manager, id, payment, "Cash", version), HttpStatusCode.Conflict));
            Assert.Equal("This payment is UPI already.", await Refused(await Fix(manager, id, payment, "upi", version + 1), HttpStatusCode.BadRequest));
            Assert.Equal(HttpStatusCode.OK, (await Fix(manager, id, payment, "Cash", version + 1)).StatusCode);
            Assert.Equal(1533m, (await Read(await cashier.GetAsync("/api/shifts/current"))).GetProperty("shift").GetProperty("expectedCash").GetDecimal());

            using var scope = f.Services.CreateScope();
            var logs = scope.ServiceProvider.GetRequiredService<AppDbContext>().AuditLogs.IgnoreQueryFilters().Where(a => a.Action == "Approve").ToList();
            Assert.Contains(logs, a => a.Details!.Contains("Payment of 533.00 changed from Cash to UPI, allowed by Meena"));
            Assert.Contains(logs, a => a.Details!.Contains("changed from UPI to Cash"));
            var changes = scope.ServiceProvider.GetRequiredService<AppDbContext>().PaymentChanges.IgnoreQueryFilters().OrderBy(c => c.Id).ToList();
            Assert.Equal(new[] { ("bill", id, 533m, true, "Meena"), ("bill", id, 533m, false, changes[1].ApprovedBy) },
                changes.Select(c => (c.Kind, c.DocumentId, c.Amount, c.ToUpi, c.ApprovedBy)));
        }

        [Fact]
        public async Task A_wrong_method_payment_day_or_role_is_refused()
        {
            var s = Build();
            using var f = s.Factory;
            var manager = As(f, "manager");
            var id = await BilledOrder(s, manager);
            var paid = await Read(await manager.PostAsync($"/api/bills/{id}/payments", Json(new { method = "upi", amount = 533, version = 1 })));
            var payment = paid.GetProperty("payments")[0].GetProperty("id").GetInt32();
            var version = paid.GetProperty("version").GetInt32();
            foreach (var method in new[] { null, "Card", "Points", "Waived", "Advance", "0" })
                Assert.Equal("Choose Cash or UPI.", await Refused(await Fix(manager, id, payment, method, version), HttpStatusCode.BadRequest));
            Assert.Equal("This payment was not found.", await Refused(await Fix(manager, id, 9999, "Cash", version), HttpStatusCode.NotFound));
            Assert.Equal(HttpStatusCode.Forbidden, (await Fix(As(f, "waiter"), id, payment, "Cash", version)).StatusCode);
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.BillPayments.IgnoreQueryFilters().Single(p => p.Id == payment).ReceivedAt = DateTime.UtcNow.AddDays(-1);
                db.SaveChanges();
            }
            Assert.StartsWith("Only a payment of today", await Refused(await Fix(manager, id, payment, "Cash", version), HttpStatusCode.BadRequest));
        }
    }
}
