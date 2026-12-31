using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Claims;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using POSSystem.Billing;
using POSSystem.Data;
using POSSystem.Help;
using POSSystem.Inventory;
using POSSystem.Menu;
using POSSystem.Models;
using POSSystem.Orders;
using POSSystem.Platform;
using POSSystem.Retail;
using Xunit;

namespace RestaurantPOS.Tests
{
    // HELP3 on real PostgreSQL: every look-up runs there, for every kind of question.
    [Collection("Postgres")]
    public class HelpLookPostgresTests : IClassFixture<PostgresFixture>
    {
        private readonly PostgresFixture _pg;

        public HelpLookPostgresTests(PostgresFixture pg) => _pg = pg;

        [Fact]
        public async Task Every_question_runs()
        {
            if (_pg.Container == null)
            {
                Assert.True(string.IsNullOrEmpty(Environment.GetEnvironmentVariable("CI")), "Docker is required in CI: " + _pg.DockerError);
                return;
            }
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container.GetConnectionString()) { Database = "help3_" + Guid.NewGuid().ToString("N") }.ConnectionString;
            await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(cs).Options) { CurrentTenantId = 1, CurrentOutletId = 1 };
            await db.Database.MigrateAsync();
            var today = BusinessClock.BusinessDate(DateTime.UtcNow, null, BusinessClock.DefaultDayStartHour);
            var table = new RestaurantTable { TableNumber = "T55", QRCodeString = "t1-55" };
            db.RestaurantTables.Add(table);
            var dish = new MenuItem { Name = "Paneer Zafrani", Price = 220m };
            db.MenuItems.Add(dish);
            db.StockItems.Add(new StockItem { Name = "Zafran", Quantity = 2m });
            var tea = new RetailProduct { Name = "Tea Zafran 250 g", LocalName = "ચા", SellingPrice = 90m, Mrp = 100m };
            db.RetailProducts.Add(tea);
            await db.SaveChangesAsync();
            var order = new KitchenOrder { TableId = table.Id, TokenNumber = 45, BusinessDate = today, Status = OrderStatus.Cancelled, CancelledAt = DateTime.UtcNow, CancelReason = "Guest left", Items = { new OrderItem { MenuItemId = dish.Id, ItemName = dish.Name, UnitPrice = 220m, Quantity = 1 } } };
            db.KitchenOrders.Add(order);
            await db.SaveChangesAsync();
            var bill = new Bill
            {
                KitchenOrderId = order.Id, InvoiceNumber = "INV/26-27/000120", Sequence = 120, FinancialYear = BillNumbers.FinancialYearOf(today), BusinessDate = today, OrderLabel = "Table T55", TokenNumber = 45,
                CustomerPhone = "98250 12345", ItemsTotal = 220m, Discount = 20m, Total = 200m, Status = BillStatus.Paid, PaidAt = DateTime.UtcNow, Payments = { new BillPayment { Method = PaymentMethod.Upi, Amount = 200m } }
            };
            db.Bills.Add(bill);
            var sale = new RetailSale { Status = RetailSale.Paid, Number = 7, FinancialYear = RetailBillNumbers.YearOf(today), BillNo = "INV/26-27/7", Total = 90m, Cash = 90m, PaidAt = DateTime.UtcNow, PaidByName = "Kiran", Lines = { new RetailSaleLine { RetailProductId = tea.Id, Name = tea.Name, Quantity = 1m, Total = 90m } } };
            db.RetailSales.AddRange(sale, new RetailSale { Status = RetailSale.Held, HoldName = "Meena", Total = 20m });
            db.RetailVoids.Add(new RetailVoid { Kind = RetailVoid.Line, Name = "Tea", Amount = 90m, UserName = "Kiran", UserId = "u" });
            await db.SaveChangesAsync();
            db.PaymentChanges.Add(new PaymentChange { DocumentId = bill.Id, BillNo = bill.InvoiceNumber, Amount = 200m, ApprovedBy = "Asha" });
            await db.SaveChangesAsync();
            db.ChangeTracker.Clear();

            var looks = new IHelpLook[] { new OrderLook(db), new BillLook(db), new DishLook(db), new StockLook(db), new RetailLook(db) };
            var owner = new ClaimsPrincipal(new ClaimsIdentity(new[] { new Claim(ClaimTypes.Role, "admin") }, "Test"));
            async Task<List<string>> Keys(LookAsk ask)
            {
                var keys = new List<string>();
                foreach (var look in looks)
                    foreach (var thing in (await look.FindAsync(ask, default))?.Things ?? Array.Empty<LookThing>())
                        foreach (var teller in looks)
                            keys.AddRange((await teller.TellAsync(thing, ask, default))?.Facts.Select(f => f.Key) ?? Array.Empty<string>());
                return keys;
            }
            LookAsk Ask(string kind, string topic = "state") => new(kind, topic, owner, _ => true, today);

            Assert.Contains("order.cancelled", await Keys(Ask("order", "why") with { Number = "45" }));
            Assert.Contains("order.cancelled", await Keys(Ask("order", "why") with { Table = "55" }));
            Assert.Empty(await Keys(Ask("order") with { Number = "45", Day = today.AddDays(-1) }));
            Assert.Empty(await Keys(Ask("order") with { Number = "46" }));
            Assert.Empty(await Keys(Ask("open")));
            Assert.Contains("table.free", await Keys(Ask("table") with { Table = "55" }));
            var paid = await Keys(Ask("bill", "paid") with { Number = "120" });
            Assert.Contains("pay.upi", paid);
            Assert.Contains("bill.discount", paid);
            Assert.Contains("bill.paid", await Keys(Ask("bill") with { Number = "inv/26-27/000120" }));
            Assert.Contains("sale.paidBy", await Keys(Ask("bill") with { Number = "7" }));
            Assert.Contains("pay.toCashBy", paid);
            Assert.Contains("bill.paid", await Keys(Ask("bill") with { Phone = "12345" }));
            Assert.Empty(await Keys(Ask("bill") with { Phone = "54321" }));
            Assert.Contains("sale.paidBy", await Keys(Ask("bill") with { Number = "INV/26-27/7" }));
            Assert.Contains("bill.discount", await Keys(Ask("bill", "discount")));
            Assert.Empty(await Keys(Ask("bill", "why")));
            Assert.Empty(await Keys(Ask("unpaid")));
            Assert.Contains("sale.held", await Keys(Ask("held")));
            var price = await Keys(Ask("item", "price") with { Name = "ZAFRAN" });
            Assert.Contains("price.piece", price);
            Assert.Contains("dish.available", price);
            Assert.Contains("price.mrp", await Keys(Ask("item", "price") with { Name = "ચા" }));
            Assert.Contains("stock.left", await Keys(Ask("item", "stock") with { Name = "zafran" }));
            Assert.Single((await new RetailLook(db).FindAsync(Ask("removed"), default))!.Things);
            // Another outlet of the same business sees nothing of this one, but shares the products.
            db.CurrentOutletId = 2;
            foreach (var kind in new[] { "order", "bill", "held", "table" }) Assert.Empty(await Keys(Ask(kind)));
        }
    }
}
