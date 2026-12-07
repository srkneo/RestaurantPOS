using System;
using System.Linq;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Npgsql;
using POSSystem.Data;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    // ANA1a on real PostgreSQL: verifies all DB GroupBy queries (BusinessDate, IssuedAt parts, BillLine ItemName, Category, PaymentMethod) translate cleanly.
    [Collection("Postgres")]
    public class SalesAnalysisPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public SalesAnalysisPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
        {
            _pg = pg;
            _factory = factory;
        }

        private bool DockerMissing()
        {
            if (_pg.Container != null) return false;
            Assert.True(string.IsNullOrEmpty(Environment.GetEnvironmentVariable("CI")), "Docker is required in CI: " + _pg.DockerError);
            return true;
        }

        private WebApplicationFactory<Program> CreateFactory()
        {
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container!.GetConnectionString()) { Database = "ana1a_" + Guid.NewGuid().ToString("N") }.ConnectionString;
            return _factory.WithWebHostBuilder(builder =>
            {
                builder.UseEnvironment("Development");
                builder.UseSetting("Admin:Email", "admin@test.local");
                builder.UseSetting("Admin:Password", "Test-Passw0rd!");
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseNpgsql(cs));
                });
            });
        }

        [Fact]
        public async Task Analysis_TranslatesGroupByQueries_OnRealPostgreSql()
        {
            if (DockerMissing()) return;
            using var factory = CreateFactory();
            var client = factory.CreateClient();
            var login = await client.PostAsJsonAsync("/api/auth/login", new { email = "admin@test.local", password = "Test-Passw0rd!" });
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);

            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var outlet = await db.Outlets.IgnoreQueryFilters().SingleAsync(o => o.Id == 1);
                outlet.TimeZone = "Asia/Kolkata";

                var cat = new MenuCategory { Name = "Snacks", SortOrder = 1 };
                db.MenuCategories.Add(cat);
                await db.SaveChangesAsync();

                var item = new MenuItem { Name = "Samosa", Price = 30m, Category = "Snacks", CategoryId = cat.Id };
                db.MenuItems.Add(item);
                await db.SaveChangesAsync();

                var sat = new DateOnly(2026, 11, 28);
                var order = new KitchenOrder
                {
                    OrderType = OrderType.Takeaway,
                    CustomerName = "Pg Guest",
                    Status = OrderStatus.Completed,
                    TokenNumber = 1,
                    BusinessDate = sat,
                    ClientOrderId = Guid.NewGuid(),
                    Items = { new OrderItem { MenuItemId = item.Id, ItemName = "Samosa", UnitPrice = 30m, Quantity = 5 } },
                };
                db.KitchenOrders.Add(order);
                await db.SaveChangesAsync();

                var bill = new Bill
                {
                    KitchenOrderId = order.Id,
                    InvoiceNumber = "INV/26/9001",
                    FinancialYear = 2026,
                    Sequence = 9001,
                    BusinessDate = sat,
                    IssuedAt = new DateTime(2026, 11, 28, 8, 30, 0, DateTimeKind.Utc), // 14:00 IST
                    TaxMode = TaxMode.None,
                    ItemsTotal = 150m,
                    TaxableValue = 150m,
                    Total = 150m,
                    Status = BillStatus.Paid,
                    OrderLabel = "Takeaway",
                    TokenNumber = 1,
                    RestaurantName = "Pg Biz",
                    OutletName = "Main",
                    Lines = { new BillLine { ItemName = "Samosa", Quantity = 5, UnitPrice = 30m, Amount = 150m, TaxableValue = 150m } },
                    Payments = { new BillPayment { Method = PaymentMethod.Upi, Amount = 150m, ReceivedAt = new DateTime(2026, 11, 28, 8, 30, 0, DateTimeKind.Utc) } },
                };
                db.Bills.Add(bill);
                await db.SaveChangesAsync();

                db.CreditNotes.Add(new CreditNote
                {
                    BillId = bill.Id,
                    Number = "CN/26/9001",
                    FinancialYear = 2026,
                    Sequence = 9001,
                    BusinessDate = new DateOnly(2026, 11, 29),
                    IssuedAt = new DateTime(2026, 11, 29, 9, 0, 0, DateTimeKind.Utc),
                    Reason = "Return",
                    TaxableValue = 30m,
                    Total = 30m,
                    RefundMethod = PaymentMethod.Upi,
                    RefundAmount = 30m,
                });
                await db.SaveChangesAsync();
            }

            foreach (var groupBy in new[] { "day", "week", "month", "year" })
            {
                var res = await client.GetAsync($"/api/reports/analysis?from=2026-11-23&to=2026-11-29&groupBy={groupBy}");
                Assert.Equal(HttpStatusCode.OK, res.StatusCode);
                using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync());
                var root = doc.RootElement;
                Assert.Equal(120m, root.GetProperty("totals").GetProperty("sales").GetDecimal());
                Assert.Equal(1, root.GetProperty("totals").GetProperty("bills").GetInt32());
                Assert.Equal(5, root.GetProperty("totals").GetProperty("itemsSold").GetInt32());
                Assert.Equal(1, root.GetProperty("hours").EnumerateArray().First(h => h.GetProperty("hour").GetInt32() == 14).GetProperty("bills").GetInt32());
            }
        }
    }
}
