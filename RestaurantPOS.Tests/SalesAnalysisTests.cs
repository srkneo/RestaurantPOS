using System;
using System.Collections.Generic;
using System.Globalization;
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
    // Owner/manager sales analysis endpoint: totals, periods, items, categories, payments, weekday/weekend, hours, movers.
    public class SalesAnalysisTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public SalesAnalysisTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private record Setup(WebApplicationFactory<Program> Factory, int Outlet1Id, int Outlet2Id, int TableId, List<int> MenuItemIds);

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
            var outlet1 = db.Outlets.Single(o => o.Id == 1);
            outlet1.TimeZone = "Asia/Kolkata";
            var settings = outlet1.GetSettings();
            settings.TaxMode = TaxMode.None;
            outlet1.Settings = settings.ToJson();

            var outlet2 = new Outlet { TenantId = 1, Name = "Branch 2", TimeZone = "Asia/Kolkata" };
            db.Outlets.Add(outlet2);

            var cats = Enumerable.Range(1, 7)
                .Select(i => new MenuCategory { Name = $"Cat{i}", SortOrder = i })
                .ToList();
            db.MenuCategories.AddRange(cats);

            var table = new RestaurantTable { TableNumber = "T1", QRCodeString = "t1-ana", SortOrder = 1 };
            db.RestaurantTables.Add(table);
            db.SaveChanges();

            var items = new List<MenuItem>();
            for (var i = 1; i <= 12; i++)
            {
                var cat = i <= 7 ? cats[i - 1] : cats[0];
                items.Add(new MenuItem
                {
                    Name = $"Dish {i:D2}",
                    Price = 100m + i * 10m,
                    Category = cat.Name,
                    CategoryId = cat.Id,
                    TaxRate = 0m,
                });
            }
            db.MenuItems.AddRange(items);
            db.SaveChanges();

            return new Setup(f, outlet1.Id, outlet2.Id, table.Id, items.Select(x => x.Id).ToList());
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1", string outlet = "1")
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            client.DefaultRequestHeaders.Add("X-Test-Outlet", outlet);
            return client;
        }

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        private static int SeedBill(
            AppDbContext db,
            int tenantId,
            int outletId,
            int seq,
            DateOnly businessDate,
            DateTime issuedAtUtc,
            BillStatus billStatus,
            OrderStatus orderStatus,
            IReadOnlyList<(MenuItem Item, int Qty)> lines,
            IReadOnlyList<(PaymentMethod Method, decimal Amount)> payments)
        {
            var prevTenant = db.CurrentTenantId;
            var prevOutlet = db.CurrentOutletId;
            db.CurrentTenantId = tenantId;
            db.CurrentOutletId = outletId;
            try
            {
                var order = new KitchenOrder
                {
                    TenantId = tenantId,
                    OutletId = outletId,
                    OrderType = OrderType.Takeaway,
                    CustomerName = $"Guest {seq}",
                    Status = orderStatus,
                    TokenNumber = seq,
                    BusinessDate = businessDate,
                    ClientOrderId = Guid.NewGuid(),
                    Items = lines.Select(x => new OrderItem
                    {
                        TenantId = tenantId,
                        MenuItemId = x.Item.Id,
                        ItemName = x.Item.Name,
                        UnitPrice = x.Item.Price,
                        Quantity = x.Qty,
                    }).ToList(),
                };
                db.KitchenOrders.Add(order);
                db.SaveChanges();

                var total = lines.Sum(x => x.Item.Price * x.Qty);
                var bill = new Bill
                {
                    TenantId = tenantId,
                    OutletId = outletId,
                    KitchenOrderId = order.Id,
                    InvoiceNumber = $"INV/26/{tenantId:D2}{outletId:D2}{seq:D4}",
                    FinancialYear = 2026,
                    Sequence = seq,
                    BusinessDate = businessDate,
                    IssuedAt = issuedAtUtc,
                    TaxMode = TaxMode.None,
                    PricesIncludeTax = false,
                    ItemsTotal = total,
                    Discount = 0m,
                    TaxableValue = total,
                    Cgst = 0m,
                    Sgst = 0m,
                    RoundOff = 0m,
                    Total = total,
                    Status = billStatus,
                    OrderLabel = "Takeaway",
                    TokenNumber = seq,
                    RestaurantName = "Test Biz",
                    OutletName = "Main",
                    Lines = lines.Select(x => new BillLine
                    {
                        TenantId = tenantId,
                        ItemName = x.Item.Name,
                        Quantity = x.Qty,
                        UnitPrice = x.Item.Price,
                        TaxRate = 0m,
                        Amount = x.Item.Price * x.Qty,
                        Discount = 0m,
                        TaxableValue = x.Item.Price * x.Qty,
                    }).ToList(),
                    Payments = payments.Select(p => new BillPayment
                    {
                        TenantId = tenantId,
                        Method = p.Method,
                        Amount = p.Amount,
                        ReceivedAt = issuedAtUtc,
                    }).ToList(),
                };
                db.Bills.Add(bill);
                db.SaveChanges();
                return bill.Id;
            }
            finally
            {
                db.CurrentTenantId = prevTenant;
                db.CurrentOutletId = prevOutlet;
            }
        }

        [Fact]
        public async Task Analysis_MatchesSalesReport_AndSplitsWeekdayWeekendHoursAndCreditNotes()
        {
            var s = Build();
            using var f = s.Factory;

            // Fixed week: Mon 2026-11-23 .. Sun 2026-11-29 (previous week: Mon 2026-11-16 .. Sun 2026-11-22)
            var mon = new DateOnly(2026, 11, 23);
            var wed = new DateOnly(2026, 11, 25);
            var sat = new DateOnly(2026, 11, 28);
            var sun = new DateOnly(2026, 11, 29);

            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var items = db.MenuItems.OrderBy(m => m.Id).ToList();

                // 18:45 UTC on 2026-11-22 is 00:15 IST on 2026-11-23 -> hour 0 in Asia/Kolkata!
                var monBillId = SeedBill(db, 1, s.Outlet1Id, 1, mon, new DateTime(2026, 11, 22, 18, 45, 0, DateTimeKind.Utc),
                    BillStatus.Paid, OrderStatus.Completed,
                    new[] { (items[0], 2), (items[1], 1) },
                    new[] { (PaymentMethod.Cash, items[0].Price * 2 + items[1].Price) });

                // Saturday bill at 08:30 UTC (14:00 IST -> hour 14)
                SeedBill(db, 1, s.Outlet1Id, 2, sat, new DateTime(2026, 11, 28, 8, 30, 0, DateTimeKind.Utc),
                    BillStatus.Paid, OrderStatus.Completed,
                    new[] { (items[0], 3), (items[2], 1) },
                    new[] { (PaymentMethod.Upi, items[0].Price * 3 + items[2].Price) });

                // Sunday bill at 08:40 UTC (14:10 IST -> hour 14)
                SeedBill(db, 1, s.Outlet1Id, 3, sun, new DateTime(2026, 11, 29, 8, 40, 0, DateTimeKind.Utc),
                    BillStatus.Paid, OrderStatus.Completed,
                    new[] { (items[0], 1) },
                    new[] { (PaymentMethod.Cash, items[0].Price) });

                // Voided bill on Wednesday (must NOT count)
                SeedBill(db, 1, s.Outlet1Id, 4, wed, new DateTime(2026, 11, 25, 6, 0, 0, DateTimeKind.Utc),
                    BillStatus.Void, OrderStatus.Completed,
                    new[] { (items[0], 10) },
                    Array.Empty<(PaymentMethod, decimal)>());

                // Credit note on Wednesday against earlier Monday bill (-50)
                db.CreditNotes.Add(new CreditNote
                {
                    TenantId = 1,
                    OutletId = s.Outlet1Id,
                    BillId = monBillId,
                    Number = "CN/26/0001",
                    FinancialYear = 2026,
                    Sequence = 1,
                    BusinessDate = wed,
                    IssuedAt = new DateTime(2026, 11, 25, 10, 0, 0, DateTimeKind.Utc),
                    Reason = "Damaged item",
                    TaxableValue = 50m,
                    Total = 50m,
                    RefundMethod = PaymentMethod.Cash,
                    RefundAmount = 50m,
                });

                // Second outlet of SAME tenant (must NOT count for outlet 1)
                SeedBill(db, 1, s.Outlet2Id, 5, wed, new DateTime(2026, 11, 25, 7, 0, 0, DateTimeKind.Utc),
                    BillStatus.Paid, OrderStatus.Completed,
                    new[] { (items[3], 5) },
                    new[] { (PaymentMethod.Cash, items[3].Price * 5) });

                // Second tenant (must NOT count)
                var otherTenant = new Tenant { Name = "Other Biz", IsActive = true };
                db.Tenants.Add(otherTenant);
                db.SaveChanges();
                var otherOutlet = new Outlet { TenantId = otherTenant.Id, Name = "Other Main", TimeZone = "Asia/Kolkata" };
                db.Outlets.Add(otherOutlet);
                db.SaveChanges();
                SeedBill(db, otherTenant.Id, otherOutlet.Id, 6, wed, new DateTime(2026, 11, 25, 7, 0, 0, DateTimeKind.Utc),
                    BillStatus.Paid, OrderStatus.Completed,
                    new[] { (items[4], 9) },
                    new[] { (PaymentMethod.Cash, items[4].Price * 9) });
            }

            var manager = As(f, "manager");
            var salesReport = await Read(await manager.GetAsync("/api/reports/sales?from=2026-11-23&to=2026-11-29"));
            var analysis = await Read(await manager.GetAsync("/api/reports/analysis?from=2026-11-23&to=2026-11-29"));

            Assert.Equal("day", analysis.GetProperty("groupBy").GetString());

            // Totals match /api/reports/sales
            var totals = analysis.GetProperty("totals");
            Assert.Equal(salesReport.GetProperty("netSales").GetDecimal(), totals.GetProperty("sales").GetDecimal());
            Assert.Equal(salesReport.GetProperty("billCount").GetInt32(), totals.GetProperty("bills").GetInt32());
            Assert.Equal(3, totals.GetProperty("bills").GetInt32());
            Assert.Equal(8, totals.GetProperty("itemsSold").GetInt32()); // 2+1 + 3+1 + 1

            // Previous period had no sales -> previous.sales == 0 and changePercent values are null
            var prev = analysis.GetProperty("previous");
            Assert.Equal(0m, prev.GetProperty("sales").GetDecimal());
            Assert.Equal(0, prev.GetProperty("bills").GetInt32());
            Assert.Equal(JsonValueKind.Null, analysis.GetProperty("changePercent").GetProperty("sales").ValueKind);
            Assert.Equal(JsonValueKind.Null, analysis.GetProperty("changePercent").GetProperty("bills").ValueKind);

            // Daily series zero-filled (7 days)
            var series = analysis.GetProperty("series").EnumerateArray().ToList();
            Assert.Equal(7, series.Count);
            Assert.Equal("2026-11-23", series[0].GetProperty("start").GetString());
            Assert.Equal(0, series[1].GetProperty("bills").GetInt32()); // Tue empty

            // Weekday vs weekend split (5 weekdays vs 2 weekend days)
            var wk = analysis.GetProperty("weekdayWeekend").GetProperty("weekday");
            var we = analysis.GetProperty("weekdayWeekend").GetProperty("weekend");
            Assert.Equal(5, wk.GetProperty("days").GetInt32());
            Assert.Equal(1, wk.GetProperty("bills").GetInt32());
            Assert.Equal(2, we.GetProperty("days").GetInt32());
            Assert.Equal(2, we.GetProperty("bills").GetInt32());

            // DayOfWeek Monday..Sunday (7 items)
            var dow = analysis.GetProperty("dayOfWeek").EnumerateArray().ToList();
            Assert.Equal(7, dow.Count);
            Assert.Equal("Monday", dow[0].GetProperty("day").GetString());
            Assert.Equal("Sunday", dow[6].GetProperty("day").GetString());
            Assert.Equal(1m, dow[5].GetProperty("averageBills").GetDecimal()); // 1 Sat in range, 1 bill

            // Top items weekday vs weekend counts for Dish 01 (2 on Mon, 3+1=4 on Sat/Sun)
            var topDish1 = analysis.GetProperty("topItems").EnumerateArray().First(x => x.GetProperty("name").GetString() == "Dish 01");
            Assert.Equal(6, topDish1.GetProperty("quantity").GetInt32());
            Assert.Equal(2, topDish1.GetProperty("weekdayQuantity").GetInt32());
            Assert.Equal(4, topDish1.GetProperty("weekendQuantity").GetInt32());

            // Hours 0..23 converted to Asia/Kolkata (+05:30): Mon bill at 18:45 UTC -> hour 0; Sat+Sun bills -> hour 14
            var hours = analysis.GetProperty("hours").EnumerateArray().ToList();
            Assert.Equal(24, hours.Count);
            Assert.Equal(1, hours[0].GetProperty("bills").GetInt32());
            Assert.Equal(2, hours[14].GetProperty("bills").GetInt32());
            Assert.Equal(0, hours[18].GetProperty("bills").GetInt32());
        }

        [Fact]
        public async Task Analysis_BucketsCapsSharesAndMovers_WorkCorrectly()
        {
            var s = Build();
            using var f = s.Factory;

            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var items = db.MenuItems.OrderBy(m => m.Id).ToList();

                // Previous period: Dec 01..Dec 07 (items[1] sold 10, items[0] sold 5, items[11] sold 3 < 5)
                var prevLines = new List<(MenuItem, int)> { (items[1], 10), (items[0], 5), (items[11], 3) };
                SeedBill(db, 1, s.Outlet1Id, 10, new DateOnly(2026, 12, 2), new DateTime(2026, 12, 2, 10, 0, 0, DateTimeKind.Utc),
                    BillStatus.Paid, OrderStatus.Completed, prevLines, new[] { (PaymentMethod.Cash, prevLines.Sum(x => x.Item1.Price * x.Item2)) });

                // Current period: Dec 08..Dec 14 (12 items so top 10 + Other; items[0] jumps 5->12 (+7), items[1] drops 10->2 (-8), items[11] 3->4 excluded (<5 both))
                var curLines = new List<(MenuItem, int)>
                {
                    (items[0], 12),
                    (items[1], 2),
                    (items[2], 9),
                    (items[3], 8),
                    (items[4], 7),
                    (items[5], 6),
                    (items[6], 5),
                    (items[7], 5),
                    (items[8], 5),
                    (items[9], 5),
                    (items[10], 5),
                    (items[11], 4),
                };
                SeedBill(db, 1, s.Outlet1Id, 11, new DateOnly(2026, 12, 9), new DateTime(2026, 12, 9, 10, 0, 0, DateTimeKind.Utc),
                    BillStatus.Paid, OrderStatus.Completed, curLines, new[] { (PaymentMethod.Upi, 1000m), (PaymentMethod.Cash, curLines.Sum(x => x.Item1.Price * x.Item2) - 1000m) });
            }

            var admin = As(f, "admin");
            var res = await Read(await admin.GetAsync("/api/reports/analysis?from=2026-12-08&to=2026-12-14&groupBy=week"));

            Assert.Equal("week", res.GetProperty("groupBy").GetString());
            // Dec 08 (Tue)..Dec 14 (Mon) spans 2 Monday-start weeks: 2026-12-07 and 2026-12-14
            var series = res.GetProperty("series").EnumerateArray().ToList();
            Assert.Equal(2, series.Count);
            Assert.Equal("2026-12-07", series[0].GetProperty("start").GetString());
            Assert.Equal("2026-12-14", series[1].GetProperty("start").GetString());
            Assert.Equal(0, series[1].GetProperty("bills").GetInt32());

            // ANA2: every item is listed (no Other row), largest amount first; no item and no rupee is lost
            var topItems = res.GetProperty("topItems").EnumerateArray().ToList();
            Assert.Equal(12, topItems.Count);
            Assert.DoesNotContain(topItems, x => x.GetProperty("name").GetString() == "Other");
            var itemAmounts = topItems.Select(x => x.GetProperty("amount").GetDecimal()).ToList();
            Assert.Equal(itemAmounts.OrderByDescending(a => a).ToList(), itemAmounts);
            Assert.Equal(res.GetProperty("totals").GetProperty("itemsSold").GetInt32(), topItems.Sum(x => x.GetProperty("quantity").GetInt32()));
            Assert.Equal(res.GetProperty("totals").GetProperty("grossSales").GetDecimal(), itemAmounts.Sum());

            // ANA2: allCategories lists every category with its own share and the same money as the grouped chart
            var allCategories = res.GetProperty("allCategories").EnumerateArray().ToList();
            Assert.True(allCategories.Count >= 7);
            Assert.Equal(
                res.GetProperty("categories").EnumerateArray().Sum(c => c.GetProperty("amount").GetDecimal()),
                allCategories.Sum(c => c.GetProperty("amount").GetDecimal()));

            // Categories: 7 distinct categories -> capped at 6 + "Other", shares add up to 100 (±0.1)
            var categories = res.GetProperty("categories").EnumerateArray().ToList();
            Assert.Equal(7, categories.Count);
            Assert.Equal("Other", categories[6].GetProperty("name").GetString());
            var catShareSum = categories.Sum(c => c.GetProperty("share").GetDecimal());
            Assert.InRange(catShareSum, 99.9m, 100.1m);

            // Payments shares add up to 100 (±0.1)
            var payments = res.GetProperty("payments").EnumerateArray().ToList();
            var payShareSum = payments.Sum(p => p.GetProperty("share").GetDecimal());
            Assert.InRange(payShareSum, 99.9m, 100.1m);

            // Previous & changePercent non-null
            Assert.NotEqual(JsonValueKind.Null, res.GetProperty("changePercent").GetProperty("sales").ValueKind);
            Assert.Equal(0m, res.GetProperty("changePercent").GetProperty("bills").GetDecimal()); // 1 vs 1 bill

            // Movers: Dish 02 fell (-8), Dish 12 (<5 in both periods) is NOT present
            var rising = res.GetProperty("movers").GetProperty("rising").EnumerateArray().ToList();
            var falling = res.GetProperty("movers").GetProperty("falling").EnumerateArray().ToList();
            Assert.True(rising.Count <= 5);
            Assert.Contains(rising, r => r.GetProperty("name").GetString() == "Dish 01" && r.GetProperty("change").GetInt32() == 7);
            Assert.Contains(falling, fl => fl.GetProperty("name").GetString() == "Dish 02" && fl.GetProperty("change").GetInt32() == -8);
            Assert.DoesNotContain(rising.Concat(falling), m => m.GetProperty("name").GetString() == "Dish 12");

            // Month and year grouping with empty gaps
            var monthRes = await Read(await admin.GetAsync("/api/reports/analysis?from=2026-10-05&to=2026-12-14&groupBy=month"));
            Assert.Equal(3, monthRes.GetProperty("series").GetArrayLength()); // Oct, Nov, Dec
            var yearRes = await Read(await admin.GetAsync("/api/reports/analysis?from=2025-01-01&to=2026-12-31&groupBy=year"));
            Assert.Equal(2, yearRes.GetProperty("series").GetArrayLength()); // 2025, 2026

            // Default groupBy thresholds: <=62 day, 63..182 week, >182 month
            Assert.Equal("day", (await Read(await admin.GetAsync("/api/reports/analysis?from=2026-10-01&to=2026-11-30"))).GetProperty("groupBy").GetString());
            Assert.Equal("week", (await Read(await admin.GetAsync("/api/reports/analysis?from=2026-09-01&to=2026-12-01"))).GetProperty("groupBy").GetString());
            Assert.Equal("month", (await Read(await admin.GetAsync("/api/reports/analysis?from=2026-01-01&to=2026-12-31"))).GetProperty("groupBy").GetString());
        }

        [Fact]
        public async Task Analysis_ValidationAndRoles_AreEnforced()
        {
            var s = Build();
            using var f = s.Factory;
            var manager = As(f, "manager");

            // 732 days -> 400 "Choose up to two years."
            var tooLong = await manager.GetAsync("/api/reports/analysis?from=2024-01-01&to=2026-01-02");
            Assert.Equal(HttpStatusCode.BadRequest, tooLong.StatusCode);
            Assert.Equal("Choose up to two years.", (await Read(tooLong)).GetProperty("message").GetString());

            // ANA2 negative: a day without bills has no items, no Other row, no categories and zero sales
            var emptyDay = await Read(await manager.GetAsync("/api/reports/analysis?from=2026-06-01&to=2026-06-01"));
            Assert.Equal(0, emptyDay.GetProperty("topItems").GetArrayLength());
            Assert.Equal(0, emptyDay.GetProperty("allCategories").GetArrayLength());
            Assert.Equal(0m, emptyDay.GetProperty("totals").GetProperty("sales").GetDecimal());

            // 731 days (max allowed) -> 200
            Assert.Equal(HttpStatusCode.OK, (await manager.GetAsync("/api/reports/analysis?from=2025-01-01&to=2027-01-01")).StatusCode);

            // to before from -> 400
            Assert.Equal(HttpStatusCode.BadRequest, (await manager.GetAsync("/api/reports/analysis?from=2026-12-10&to=2026-12-01")).StatusCode);

            // bad groupBy -> 400
            var badGroup = await manager.GetAsync("/api/reports/analysis?from=2026-12-01&to=2026-12-07&groupBy=quarter");
            Assert.Equal(HttpStatusCode.BadRequest, badGroup.StatusCode);
            Assert.Equal("Choose day, week, month or year.", (await Read(badGroup)).GetProperty("message").GetString());

            // cashier / waiter / kitchen -> 403
            foreach (var role in new[] { "cashier", "waiter", "kitchen" })
            {
                Assert.Equal(HttpStatusCode.Forbidden, (await As(f, role).GetAsync("/api/reports/analysis")).StatusCode);
            }
        }
    }
}
