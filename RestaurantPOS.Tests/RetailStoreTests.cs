using System;
using System.Collections.Generic;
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
using POSSystem.Retail;
using Xunit;

namespace RestaurantPOS.Tests
{
    // RTL04: the shop details at the top of a grocery bill come from the business and its outlet.
    public class RetailStoreTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailStoreTests(WebApplicationFactory<Program> factory)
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
            var body = await response.Content.ReadAsStringAsync();
            Assert.True(response.IsSuccessStatusCode, $"{(int)response.StatusCode}: {body}");
            using var doc = JsonDocument.Parse(body);
            return doc.RootElement.Clone();
        }

        [Fact]
        public async Task The_bill_header_shows_this_shops_name_address_and_gstin()
        {
            using var f = Build();
            string shopName;
            int otherTenant, otherOutlet;
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var tenant = db.Tenants.FirstOrDefault(x => x.Id == 1);
                if (tenant == null)
                {
                    tenant = new Tenant { Id = 1, Name = "Shree Kirana", IsActive = true };
                    db.Tenants.Add(tenant);
                }
                shopName = tenant.Name;
                var outlet = db.Outlets.IgnoreQueryFilters().FirstOrDefault(o => o.Id == 1);
                if (outlet == null)
                {
                    outlet = new Outlet { Id = 1, TenantId = 1, Name = "Main" };
                    db.Outlets.Add(outlet);
                }
                outlet.Address = "Station Road, Anand";
                outlet.Phone = "9825012345";
                outlet.Gstin = "24ABCDE1234F1Z5";
                outlet.ReceiptFooter = "Thank you, visit again";
                var other = new Tenant { Name = "Other shop " + Guid.NewGuid().ToString("N")[..6], IsActive = true };
                db.Tenants.Add(other);
                db.SaveChanges();
                var otherShop = new Outlet { TenantId = other.Id, Name = "Other main" };
                db.Outlets.Add(otherShop);
                db.SaveChanges();
                otherTenant = other.Id;
                otherOutlet = otherShop.Id;
            }

            var store = await Read(await As(f, "cashier").GetAsync("/api/retail/store"));
            Assert.Equal(shopName, store.GetProperty("shopName").GetString());
            Assert.Equal("Station Road, Anand", store.GetProperty("address").GetString());
            Assert.Equal("24ABCDE1234F1Z5", store.GetProperty("gstin").GetString());
            Assert.Equal("Thank you, visit again", store.GetProperty("footer").GetString());

            // Another business sees its own details, never this shop's.
            var theirs = await Read(await As(f, "cashier", otherTenant.ToString(), otherOutlet.ToString()).GetAsync("/api/retail/store"));
            Assert.StartsWith("Other shop", theirs.GetProperty("shopName").GetString());
            Assert.Equal(JsonValueKind.Null, theirs.GetProperty("gstin").ValueKind);
            // Naming this shop's outlet from another business shows nothing of it (negative).
            var wrongOutlet = await Read(await As(f, "cashier", otherTenant.ToString(), "1").GetAsync("/api/retail/store"));
            Assert.Equal(JsonValueKind.Null, wrongOutlet.GetProperty("address").ValueKind);
            Assert.Equal(JsonValueKind.Null, wrongOutlet.GetProperty("gstin").ValueKind);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "waiter").GetAsync("/api/retail/store")).StatusCode);
        }
    }
}
