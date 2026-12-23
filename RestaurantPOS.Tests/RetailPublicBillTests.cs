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
using POSSystem.Billing;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;
using POSSystem.Retail;
using Xunit;

namespace RestaurantPOS.Tests
{
    // EBILL1 (owner, 23 Dec 2026): the link in the WhatsApp message of a grocery bill opens that bill without signing in, and nothing else.
    public class RetailPublicBillTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailPublicBillTests(WebApplicationFactory<Program> factory)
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

        private static async Task<int> Sale(WebApplicationFactory<Program> f, string status = RetailSale.Paid)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.CurrentTenantId = 1;
            var outlet = await db.Outlets.SingleAsync(o => o.Id == 1);
            (outlet.Address, outlet.ReceiptFooter) = ("Station Road", "Visit again");
            var sale = new RetailSale
            {
                Status = status, Number = 5, FinancialYear = 2026, BillNo = "INV/26-27/5", PaidAt = DateTime.UtcNow, Total = 50m, Gross = 50m, MrpTotal = 56m, Saving = 6m, Cash = 50m,
                HoldName = "Lady in red saree", PaidByName = "Asha", RetailDiscountId = 3
            };
            sale.Lines.Add(new RetailSaleLine { RetailProductId = 9, Name = "Salt 1 kg", Quantity = 2, Mrp = 28m, Price = 25m, Total = 50m });
            db.RetailSales.Add(sale);
            await db.SaveChangesAsync();
            return sale.Id;
        }

        private static async Task<string> Link(HttpClient seller, int id) =>
            (await seller.GetFromJsonAsync<JsonElement>($"/api/retail/sales/{id}/link")).GetProperty("token").GetString()!;

        [Fact]
        public async Task The_customer_opens_the_bill_without_signing_in()
        {
            using var f = Build();
            var id = await Sale(f);
            var token = await Link(As(f, "cashier", "cashier-1", "Asha"), id);
            var guest = f.CreateClient();
            var text = await guest.GetStringAsync($"/api/public/retail-bill/{Uri.EscapeDataString(token)}");
            var body = JsonDocument.Parse(text).RootElement;
            Assert.Equal("INV/26-27/5", body.GetProperty("receipt").GetProperty("billNo").GetString());
            Assert.Equal("Salt 1 kg", body.GetProperty("receipt").GetProperty("lines")[0].GetProperty("name").GetString());
            Assert.Equal("Station Road", body.GetProperty("store").GetProperty("address").GetString());
            Assert.Equal("Visit again", body.GetProperty("store").GetProperty("footer").GetString());
            // Nothing about the people behind the bill.
            Assert.DoesNotContain("Asha", text);
            Assert.DoesNotContain("red saree", text);
        }

        [Fact]
        public async Task Only_the_exact_link_of_a_paid_bill_works()
        {
            using var f = Build();
            var cashier = As(f, "cashier", "cashier-1", "Asha");
            var paid = await Sale(f);
            var held = await Sale(f, RetailSale.Held);
            Assert.Equal(HttpStatusCode.NotFound, (await cashier.GetAsync($"/api/retail/sales/{held}/link")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await cashier.GetAsync("/api/retail/sales/999/link")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "kitchen", "kitchen-1").GetAsync($"/api/retail/sales/{paid}/link")).StatusCode);

            var guest = f.CreateClient();
            var token = await Link(cashier, paid);
            var middle = token.Length / 2;
            var changed = token[..middle] + (token[middle] == 'A' ? 'B' : 'A') + token[(middle + 1)..];
            var protection = f.Services.GetRequiredService<IDataProtectionProvider>();
            foreach (var wrong in new[] { "5", $"{paid}", changed, new string('A', 500), PublicBillEndpoints.TokenFor(protection, 1, paid), RetailPublicBillEndpoints.TokenFor(protection, 1, held), RetailPublicBillEndpoints.TokenFor(protection, 2, paid) })
                Assert.Equal(HttpStatusCode.NotFound, (await guest.GetAsync($"/api/public/retail-bill/{Uri.EscapeDataString(wrong)}")).StatusCode);
            // A link of the grocery counter opens no restaurant bill.
            Assert.Equal(HttpStatusCode.NotFound, (await guest.GetAsync($"/api/public/bill/{Uri.EscapeDataString(token)}")).StatusCode);
        }

        [Fact]
        public async Task A_stopped_business_shows_no_bills()
        {
            using var f = Build();
            var id = await Sale(f);
            var token = await Link(As(f, "cashier", "cashier-1", "Asha"), id);
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                (await db.Tenants.SingleAsync(t => t.Id == 1)).IsActive = false;
                await db.SaveChangesAsync();
            }
            f.Services.GetRequiredService<TenantStatus>().Forget(1); // as the platform page does
            var guest = f.CreateClient();
            guest.DefaultRequestHeaders.Add("X-Test-Tenant", "2");
            Assert.Equal(HttpStatusCode.NotFound, (await guest.GetAsync($"/api/public/retail-bill/{Uri.EscapeDataString(token)}")).StatusCode);
        }
    }
}
