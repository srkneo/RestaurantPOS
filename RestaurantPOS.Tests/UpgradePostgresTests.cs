using System;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using POSSystem.Data;
using Xunit;

namespace RestaurantPOS.Tests
{
    // INT3: a shop with version 3.0.0 data is brought to the newest version the way the live server does it (the app starts
    // and runs its migrations). Every total stays the same to the paisa, no row is lost, and the shop can go on billing.
    [Collection("Postgres")]
    public class UpgradePostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        // The last migration of version 3.0.0.
        private const string OldVersion = "20261221224343_AddRetailBillYear";

        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public UpgradePostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
        {
            _pg = pg;
            _factory = factory;
        }

        private static string OldShop()
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "RestaurantPOS.csproj"))) dir = dir.Parent;
            Assert.NotNull(dir);
            return File.ReadAllText(Path.Combine(dir!.FullName, "RestaurantPOS.Tests", "Data", "shop-v3.0.0.sql"));
        }

        private static async Task Run(NpgsqlConnection conn, string sql)
        {
            await using var cmd = new NpgsqlCommand(sql, conn);
            await cmd.ExecuteNonQueryAsync();
        }

        private static async Task<decimal> Number(NpgsqlConnection conn, string sql)
        {
            await using var cmd = new NpgsqlCommand(sql, conn);
            return Convert.ToDecimal(await cmd.ExecuteScalarAsync());
        }

        // Rows and money of the tables a shop can't lose, read straight from the database.
        private static async Task<string> Totals(NpgsqlConnection conn)
        {
            var text = new StringBuilder();
            foreach (var (table, money) in new[]
            {
                ("billing.\"Bills\"", "Total"), ("billing.\"BillLines\"", "TaxableValue"), ("billing.\"BillPayments\"", "Amount"), ("billing.\"CreditNotes\"", "Total"),
                ("restaurant.\"KitchenOrders\"", "Id"), ("restaurant.\"OrderItems\"", "Quantity"), ("menu.\"MenuItems\"", "Price"),
                ("stock.\"StockItems\"", "Quantity"), ("stock.\"StockMoves\"", "Change"),
                ("retail.\"RetailProducts\"", "SellingPrice"), ("retail.\"RetailSales\"", "Total"), ("retail.\"RetailSaleLines\"", "Tax"),
                ("retail.\"RetailStockMoves\"", "Quantity"), ("retail.\"RetailPurchases\"", "Total"), ("retail.\"RetailPurchaseLines\"", "LineTotal"),
                ("retail.\"RetailReturns\"", "Amount"), ("retail.\"RetailReturnLines\"", "Amount"), ("retail.\"RetailKhataEntries\"", "Amount"),
            })
                text.AppendLine($"{table}: {await Number(conn, $"SELECT COUNT(*) FROM {table}")} rows, {await Number(conn, $"SELECT COALESCE(SUM(\"{money}\"), 0) FROM {table}"):0.###}");
            return text.ToString();
        }

        [Fact]
        public async Task INT3_A_shop_of_version_3_0_0_keeps_every_figure_after_the_update()
        {
            if (GroceryBook.DockerMissing(_pg)) return;
            var cs = GroceryBook.NewDatabase(_pg, "int3");

            // The old version's empty tables, then its rows. Rows a migration added itself come from the old shop too.
            await using (var old = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(cs).Options))
                await old.GetService<IMigrator>().MigrateAsync(OldVersion);
            await using var conn = new NpgsqlConnection(cs);
            await conn.OpenAsync();
            await Run(conn, """
                DO $$ DECLARE t record; BEGIN
                  FOR t IN SELECT schemaname, tablename FROM pg_tables
                    WHERE schemaname NOT IN ('pg_catalog', 'information_schema') AND tablename NOT IN ('__EFMigrationsHistory', 'AspNetRoles')
                  LOOP EXECUTE format('TRUNCATE TABLE %I.%I CASCADE', t.schemaname, t.tablename); END LOOP;
                END $$;
                """);
            await Run(conn, "SET session_replication_role = replica;\n" + OldShop() + "\nSET session_replication_role = DEFAULT;");
            var before = await Totals(conn);
            Assert.Contains("retail.\"RetailSales\": 7 rows", before);

            using var app = GroceryBook.App(_factory, cs);
            var owner = GroceryBook.As(app, "admin");
            using (var scope = app.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                Assert.Empty(await db.Database.GetPendingMigrationsAsync());
                Assert.False(db.Database.HasPendingModelChanges());
            }
            Assert.Equal(before, await Totals(conn));

            // The grocery figures are the hand-worked ones of docs/grocery-accuracy-tests.md.
            await GroceryBook.CheckReports(owner);
            await GroceryBook.CheckStock(owner);
            var customer = (int)await Number(conn, "SELECT \"Id\" FROM retail.\"RetailCustomers\"");
            await GroceryBook.CheckKhata(owner, customer);

            // The restaurant figures of the same two days, worked out by hand on that page too.
            var sales = await GroceryBook.Get(owner, $"/api/reports/sales?from={GroceryBook.From}&to={GroceryBook.To}");
            Assert.Equal("billCount=5.00 itemsTotal=1740.00 discount=96.00 taxableValue=1644.00 cgst=42.40 sgst=42.40 total=1729.00 creditTotal=210.00 netSales=1519.00",
                string.Join(" ", new[] { "billCount", "itemsTotal", "discount", "taxableValue", "cgst", "sgst", "total", "creditTotal", "netSales" }
                    .Select(n => $"{n}={GroceryBook.Dec(sales, n):0.00}")));

            // The shop goes on: the next grocery bill has the next number, and an old bill still opens.
            var biscuit = (int)await Number(conn, "SELECT \"Id\" FROM retail.\"RetailProducts\" WHERE \"Name\" = 'Book Biscuit'");
            var last = await Number(conn, "SELECT MAX(\"Number\") FROM retail.\"RetailSales\" WHERE \"OutletId\" = 1");
            var body = new StringContent(JsonSerializer.Serialize(new { lines = new[] { new { productId = biscuit, quantity = 2m } }, cash = 59m }), Encoding.UTF8, "application/json");
            var paid = await GroceryBook.As(app, "cashier").PostAsync("/api/retail/sales", body);
            var text = await paid.Content.ReadAsStringAsync();
            Assert.True(paid.IsSuccessStatusCode, text);
            using var bill = JsonDocument.Parse(text);
            Assert.Equal(last + 1, bill.RootElement.GetProperty("number").GetInt32());
            var first = (int)await Number(conn, "SELECT MIN(\"Id\") FROM retail.\"RetailSales\" WHERE \"OutletId\" = 1");
            Assert.Equal(269m, GroceryBook.Dec(await GroceryBook.Get(owner, $"/api/retail/sales/{first}"), "total"));
        }
    }
}
