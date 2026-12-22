using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace RestaurantPOS.Tests
{
    // INT2: every grocery figure against numbers worked out by hand (docs/grocery-accuracy-tests.md), on real PostgreSQL.
    [Collection("Postgres")]
    public class GroceryAccuracyPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public GroceryAccuracyPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
        {
            _pg = pg;
            _factory = factory;
        }

        [Fact]
        public async Task INT2_The_bills_reports_stock_and_khata_match_the_hand_worked_book()
        {
            if (GroceryBook.DockerMissing(_pg)) return;
            using var book = await GroceryBook.Open(_pg, _factory, "int2");

            // Each bill: items total, discount, round off, total, saving and change.
            string Bill(string name)
            {
                var b = book.Bills[name];
                return string.Join(" ", new[] { "gross", "discount", "roundOff", "total", "saving", "change" }.Select(n => $"{GroceryBook.Dec(b, n):0.00}"));
            }
            Assert.Equal("269.00 0.00 0.00 269.00 16.00 231.00", Bill("G1"));
            Assert.Equal("307.50 30.75 0.25 277.00 75.00 0.00", Bill("G2"));
            Assert.Equal("113.50 0.00 0.50 114.00 6.00 0.00", Bill("G3"));
            Assert.Equal("357.00 0.00 0.00 357.00 5.00 0.00", Bill("G4"));
            Assert.Equal("552.00 0.00 0.00 552.00 30.00 0.00", Bill("G5"));
            var soap = book.Bills["G2"].GetProperty("lines").EnumerateArray().First();
            Assert.Equal(84m, GroceryBook.Dec(soap, "total"));
            Assert.Equal(42m, GroceryBook.Dec(soap, "offerSaving"));

            var owner = book.As("admin");
            await GroceryBook.CheckReports(owner);
            await GroceryBook.CheckStock(owner);
            await GroceryBook.CheckKhata(owner, book.Customer);
        }
    }
}
