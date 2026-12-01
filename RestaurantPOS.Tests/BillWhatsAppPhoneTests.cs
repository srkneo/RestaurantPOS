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
    // WA1: saving a customer's 10-digit WhatsApp mobile number on a bill (that bill only, works in support sessions).
    public class BillWhatsAppPhoneTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public BillWhatsAppPhoneTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private record Setup(WebApplicationFactory<Program> Factory, int OrderId, int BillId, int OtherTenantBillId);

        private Setup Build()
        {
            var dbName = Guid.NewGuid().ToString();
            var f = _factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            {
                services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
            }));

            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var category = new MenuCategory { Name = "WA1", SortOrder = 1 };
            db.MenuCategories.Add(category);
            db.SaveChanges();
            var item = new MenuItem { Name = "Tea", Price = 20m, Category = "WA1", CategoryId = category.Id };
            db.MenuItems.Add(item);
            db.SaveChanges();

            var order = new KitchenOrder { OrderType = OrderType.Takeaway, TokenNumber = 1, CustomerName = "Asha", Status = OrderStatus.Received };
            order.Items.Add(new OrderItem { MenuItemId = item.Id, ItemName = item.Name, Quantity = 1, UnitPrice = item.Price });
            db.KitchenOrders.Add(order);
            db.SaveChanges();
            var bill = new Bill
            {
                KitchenOrderId = order.Id, InvoiceNumber = "INV/26-27/000001", FinancialYear = 2026, Sequence = 1,
                BusinessDate = new DateOnly(2026, 12, 1), TaxMode = TaxMode.None, ItemsTotal = 20m, Total = 20m, OrderLabel = "Takeaway · Asha", TokenNumber = 1,
            };
            db.Bills.Add(bill);

            var otherTenant = new Tenant { Name = "Other Biz", IsActive = true };
            db.Tenants.Add(otherTenant);
            db.SaveChanges();
            var otherOutlet = new Outlet { TenantId = otherTenant.Id, Name = "Main" };
            db.Outlets.Add(otherOutlet);
            db.SaveChanges();
            db.CurrentTenantId = otherTenant.Id;
            db.CurrentOutletId = otherOutlet.Id;
            var otherOrder = new KitchenOrder { OrderType = OrderType.Takeaway, TokenNumber = 1, CustomerName = "Other", Status = OrderStatus.Received };
            db.KitchenOrders.Add(otherOrder);
            db.SaveChanges();
            var otherBill = new Bill
            {
                KitchenOrderId = otherOrder.Id, InvoiceNumber = "INV/26-27/000001", FinancialYear = 2026, Sequence = 1,
                BusinessDate = new DateOnly(2026, 12, 1), TaxMode = TaxMode.None, ItemsTotal = 50m, Total = 50m, OrderLabel = "Takeaway · Other", TokenNumber = 1,
            };
            db.Bills.Add(otherBill);
            db.SaveChanges();

            return new Setup(f, order.Id, bill.Id, otherBill.Id);
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1", string? extraRole = null)
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            if (extraRole != null) client.DefaultRequestHeaders.Add("X-Test-Extra-Role", extraRole);
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        [Theory]
        [InlineData("9876543210", "9876543210")]
        [InlineData("+91 98765-43210", "9876543210")]
        [InlineData("09876543210", "9876543210")]
        [InlineData("919876543210", "9876543210")]
        public async Task Cashier_SavesCleanedNumberOnBillOnly(string input, string expected)
        {
            var s = Build();
            using var _ = s.Factory;
            var res = await As(s.Factory, "cashier").PutAsync($"/api/bills/{s.BillId}/customer-phone", Json(new { phone = input }));
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var dto = await Read(res);
            Assert.Equal(expected, dto.GetProperty("customerPhone").GetString());

            using var scope = s.Factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Equal(expected, db.Bills.IgnoreQueryFilters().Single(b => b.Id == s.BillId).CustomerPhone);
            Assert.Null(db.KitchenOrders.IgnoreQueryFilters().Single(o => o.Id == s.OrderId).CustomerPhone);
        }

        [Fact]
        public async Task SupportSession_IsAllowedToSaveWhatsAppNumber()
        {
            var s = Build();
            using var _ = s.Factory;
            var res = await As(s.Factory, "admin", "1", "support").PutAsync($"/api/bills/{s.BillId}/customer-phone", Json(new { phone = "9876543210" }));
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            Assert.Equal("9876543210", (await Read(res)).GetProperty("customerPhone").GetString());
        }

        [Theory]
        [InlineData("kitchen")]
        [InlineData("waiter")]
        public async Task KitchenAndWaiter_AreRefused403(string role)
        {
            var s = Build();
            using var _ = s.Factory;
            var res = await As(s.Factory, role).PutAsync($"/api/bills/{s.BillId}/customer-phone", Json(new { phone = "9876543210" }));
            Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
        }

        [Fact]
        public async Task AnotherBusinessBill_Returns404AndIsUntouched()
        {
            var s = Build();
            using var _ = s.Factory;
            var res = await As(s.Factory, "cashier", "1").PutAsync($"/api/bills/{s.OtherTenantBillId}/customer-phone", Json(new { phone = "9876543210" }));
            Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);

            using var scope = s.Factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Null(db.Bills.IgnoreQueryFilters().Single(b => b.Id == s.OtherTenantBillId).CustomerPhone);
        }

        [Theory]
        [InlineData("")]
        [InlineData("   ")]
        [InlineData("987654321")]
        [InlineData("5876543210")]
        [InlineData("98765abc10")]
        [InlineData("98765432101")]
        public async Task BadNumber_Returns400(string bad)
        {
            var s = Build();
            using var _ = s.Factory;
            var res = await As(s.Factory, "cashier").PutAsync($"/api/bills/{s.BillId}/customer-phone", Json(new { phone = bad }));
            Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
            Assert.Equal("Enter a 10-digit mobile number.", (await Read(res)).GetProperty("message").GetString());
        }
    }
}
