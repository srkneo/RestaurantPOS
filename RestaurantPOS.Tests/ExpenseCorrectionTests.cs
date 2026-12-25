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
using Xunit;

namespace RestaurantPOS.Tests
{
    // EXPFIX1 (owner, 24 Dec 2026): a wrong expense of today is taken back and entered again; both lines stay.
    public class ExpenseCorrectionTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public ExpenseCorrectionTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private WebApplicationFactory<Program> Build() => TestBusinessDay.AwayFromDayStart(BuildFactory());

        private WebApplicationFactory<Program> BuildFactory()
        {
            var dbName = Guid.NewGuid().ToString();
            return _factory.WithWebHostBuilder(builder =>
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

        private static async Task<int> Spend(HttpClient c, decimal amount, string paidFrom, string category = "Milk")
        {
            var res = await c.PostAsync("/api/expenses", Json(new { category, amount, paidFrom, note = "Amul" }));
            Assert.Equal(HttpStatusCode.Created, res.StatusCode);
            return (await Read(res)).GetProperty("id").GetInt32();
        }

        private static Task<HttpResponseMessage> Correct(HttpClient c, int id, string? reason, object? expense = null) =>
            c.PostAsync($"/api/expenses/{id}/correct", Json(new { reason, expense }));

        private static async Task<string> Refused(HttpResponseMessage res, HttpStatusCode status)
        {
            Assert.Equal(status, res.StatusCode);
            return (await Read(res)).GetProperty("message").GetString()!;
        }

        private static async Task<decimal> Expected(HttpClient c) => (await Read(await c.GetAsync("/api/shifts/current"))).GetProperty("shift").GetProperty("expectedCash").GetDecimal();

        [Fact]
        public async Task A_wrong_amount_is_put_right_in_the_list_the_reports_and_the_drawer()
        {
            using var f = Build();
            var cashier = As(f, "cashier");
            await cashier.PostAsync("/api/shifts/open", Json(new { openingCash = 2000m }));
            var id = await Spend(cashier, 1200m, "Till");
            Assert.Equal(800m, await Expected(cashier));

            Assert.Equal(HttpStatusCode.OK, (await Correct(cashier, id, "one zero too many", new { category = "Milk", amount = 120m, paidFrom = "Till", note = "Amul" })).StatusCode);
            Assert.Equal(1880m, await Expected(cashier));
            var day = await Read(await cashier.GetAsync("/api/expenses"));
            Assert.Equal(120m, day.GetProperty("total").GetDecimal());
            Assert.Equal(120m, day.GetProperty("fromTill").GetDecimal());
            var rows = day.GetProperty("expenses").EnumerateArray().OrderBy(e => e.GetProperty("id").GetInt32()).ToList();
            Assert.Equal(new[] { 1200m, -1200m, 120m }, rows.Select(e => e.GetProperty("amount").GetDecimal()));
            Assert.Equal(new[] { true, false, false }, rows.Select(e => e.GetProperty("corrected").GetBoolean()));
            Assert.Equal(id, rows[1].GetProperty("correctsId").GetInt32());
            Assert.Equal("Correction: one zero too many", rows[1].GetProperty("note").GetString());

            var report = await Read(await As(f, "manager").GetAsync("/api/reports/sales"));
            Assert.Equal(120m, report.GetProperty("expenseTotal").GetDecimal());
            Assert.Equal(1, report.GetProperty("expenses")[0].GetProperty("count").GetInt32());

            // Negative: once only, and never the correction itself.
            Assert.Equal("This expense was already corrected.", await Refused(await Correct(cashier, id, "again"), HttpStatusCode.Conflict));
            Assert.Equal("This line is a correction already.", await Refused(await Correct(cashier, rows[1].GetProperty("id").GetInt32(), "again"), HttpStatusCode.BadRequest));
        }

        [Fact]
        public async Task An_expense_that_did_not_happen_is_taken_back_and_leaves_the_report()
        {
            using var f = Build();
            var cashier = As(f, "cashier");
            var id = await Spend(cashier, 500m, "Other", "Gas");
            Assert.Equal(HttpStatusCode.OK, (await Correct(cashier, id, "typed twice")).StatusCode);
            Assert.Equal(0m, (await Read(await cashier.GetAsync("/api/expenses"))).GetProperty("total").GetDecimal());
            Assert.Equal(0, (await Read(await As(f, "manager").GetAsync("/api/reports/sales"))).GetProperty("expenses").GetArrayLength());
        }

        [Fact]
        public async Task A_drawer_that_was_counted_already_keeps_its_figures()
        {
            using var f = Build();
            var cashier = As(f, "cashier");
            await cashier.PostAsync("/api/shifts/open", Json(new { openingCash = 2000m }));
            var id = await Spend(cashier, 1200m, "Till");
            var version = (await Read(await cashier.GetAsync("/api/shifts/current"))).GetProperty("shift").GetProperty("version").GetInt32();
            Assert.Equal(HttpStatusCode.OK, (await cashier.PostAsync("/api/shifts/current/close", Json(new { countedCash = 800m, version }))).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await cashier.PostAsync("/api/shifts/open", Json(new { openingCash = 300m }))).StatusCode);

            Assert.Equal(HttpStatusCode.OK, (await Correct(cashier, id, "wrong amount", new { category = "Milk", amount = 120m, paidFrom = "Till" })).StatusCode);
            Assert.Equal(300m, await Expected(cashier));
            Assert.Equal(120m, (await Read(await cashier.GetAsync("/api/expenses"))).GetProperty("fromTill").GetDecimal());
        }

        [Fact]
        public async Task Paid_from_elsewhere_can_become_paid_from_the_till_and_a_wrong_new_line_changes_nothing()
        {
            using var f = Build();
            var cashier = As(f, "cashier");
            await cashier.PostAsync("/api/shifts/open", Json(new { openingCash = 1000m }));
            var id = await Spend(cashier, 100m, "Other");
            Assert.Equal("Enter an amount above 0, up to 10,00,000.", await Refused(await Correct(cashier, id, "x", new { category = "Milk", amount = 0m, paidFrom = "Till" }), HttpStatusCode.BadRequest));
            Assert.Equal(100m, (await Read(await cashier.GetAsync("/api/expenses"))).GetProperty("total").GetDecimal());
            Assert.Equal(HttpStatusCode.OK, (await Correct(cashier, id, "was cash", new { category = "Milk", amount = 100m, paidFrom = "Till" })).StatusCode);
            Assert.Equal(900m, await Expected(cashier));
        }

        [Fact]
        public async Task A_reason_a_known_expense_and_a_till_role_are_needed()
        {
            using var f = Build();
            var cashier = As(f, "cashier");
            var id = await Spend(cashier, 100m, "Other");
            Assert.Equal("Write why the expense is corrected.", await Refused(await Correct(cashier, id, "  "), HttpStatusCode.BadRequest));
            Assert.Equal("The reason can be at most 60 characters.", await Refused(await Correct(cashier, id, new string('a', 61)), HttpStatusCode.BadRequest));
            Assert.Equal("This expense was not found.", await Refused(await Correct(cashier, 9999, "x"), HttpStatusCode.NotFound));
            Assert.Equal(HttpStatusCode.Forbidden, (await Correct(As(f, "waiter"), id, "x")).StatusCode);
        }
    }
}
