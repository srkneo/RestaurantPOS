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
using POSSystem.Billing;
using POSSystem.Data;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    public class BillFinderTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public BillFinderTests(WebApplicationFactory<Program> factory)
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

        private static async Task<List<string>> Find(HttpClient c, string q)
        {
            var res = await c.GetAsync("/api/bills/find?q=" + Uri.EscapeDataString(q));
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            return (await Read(res)).EnumerateArray().Select(b => b.GetProperty("invoiceNumber").GetString()!).ToList();
        }

        [Fact]
        public async Task A_bill_of_another_day_is_found_by_number_and_by_mobile()
        {
            var s = Build();
            using var f = s.Factory;
            var cashier = As(f, "cashier");
            var first = await BilledOrder(s, cashier);
            string number;
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var bill = db.Bills.IgnoreQueryFilters().Single(b => b.Id == first);
                bill.BusinessDate = bill.BusinessDate.AddDays(-40);
                bill.CustomerName = "Ramesh";
                bill.CustomerPhone = "98250 11223";
                number = bill.InvoiceNumber;
                db.SaveChanges();
            }

            Assert.Equal(new[] { number }, await Find(cashier, "1"));
            Assert.Equal(new[] { number }, await Find(cashier, number.ToLowerInvariant()));
            Assert.Equal(new[] { number }, await Find(cashier, "1223"));
            Assert.Equal(new[] { number }, await Find(cashier, "+91 98250-11223"));
            var row = (await Read(await cashier.GetAsync("/api/bills/find?q=1")))[0];
            Assert.Equal("Ramesh", row.GetProperty("customerName").GetString());
            Assert.True(row.GetProperty("orderId").GetInt32() > 0);

            // Negative: another number, too few digits of a mobile, another shop, no text, a waiter.
            Assert.Empty(await Find(cashier, "2"));
            Assert.Empty(await Find(cashier, "223"));
            Assert.Empty(await Find(cashier, "9999911223"));
            var other = As(f, "cashier");
            other.DefaultRequestHeaders.Add("X-Test-Outlet", "2");
            Assert.Empty(await Find(other, "1"));
            Assert.Equal(HttpStatusCode.BadRequest, (await cashier.GetAsync("/api/bills/find?q=%20")).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await cashier.GetAsync("/api/bills/find?q=" + new string('1', 25))).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "waiter").GetAsync("/api/bills/find?q=1")).StatusCode);
        }

        [Theory]
        [InlineData("5", 5, null)]
        [InlineData("0005", 5, "0005")]
        [InlineData("98250 11223", null, "9825011223")]
        [InlineData("919825011223", null, "9825011223")]
        [InlineData("INV/26-27/5", null, null)]
        [InlineData("--", null, null)]
        public void Text_is_read_as_a_count_or_a_mobile(string text, int? count, string? phone) => Assert.Equal((count, phone), BillFinder.Read(text));
    }
}
