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
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;
using POSSystem.Reservations;
using Xunit;

namespace RestaurantPOS.Tests
{
    // C7a: every /api/reservations endpoint answers 403 with the C6 message when the caller's business does not have
    // the reservations capability (its own list C3 or its plan C4). Businesses that have it work as before.
    public class ReservationCapabilityTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string Off = "Reservations is not in your plan. Ask your provider to switch it on.";
        private static readonly string[] StaffRoles = { "waiter", "cashier", "manager", "admin" };
        private readonly WebApplicationFactory<Program> _factory;

        public ReservationCapabilityTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private (WebApplicationFactory<Program> Factory, TimeZoneInfo Zone) Build(Dictionary<string, string?>? settings = null)
        {
            var dbName = Guid.NewGuid().ToString();
            var f = _factory.WithWebHostBuilder(builder =>
            {
                if (settings != null) builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(settings));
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
            var zone = BusinessClock.FindZone(db.Outlets.Single(o => o.Id == 1).TimeZone);
            return (f, zone);
        }

        private static void SetTenant(WebApplicationFactory<Program> f, int id, string? capabilities, string? plan = null)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = db.Tenants.IgnoreQueryFilters().Single(t => t.Id == id);
            tenant.Capabilities = capabilities;
            tenant.Plan = plan;
            db.SaveChanges();
        }

        private static int AddTenant(WebApplicationFactory<Program> f, string name, string? capabilities)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = new Tenant { Name = name, IsActive = true, Capabilities = capabilities };
            db.Tenants.Add(tenant);
            db.SaveChanges();
            return tenant.Id;
        }

        private static List<Reservation> Stored(WebApplicationFactory<Program> f)
        {
            using var scope = f.Services.CreateScope();
            return scope.ServiceProvider.GetRequiredService<AppDbContext>().Reservations.IgnoreQueryFilters().AsNoTracking().ToList();
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1")
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        // The outlet's local date three days from now (no past-time problems).
        private static string Day(TimeZoneInfo zone) =>
            TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow.AddDays(3), zone).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

        private static object Booking(TimeZoneInfo zone, string name = "Patel family") =>
            new { customerName = name, phone = "98250 12345", people = 4, date = Day(zone), time = "20:00", note = "Birthday" };

        private static async Task AssertOff(HttpResponseMessage response)
        {
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            Assert.Equal(Off, doc.RootElement.GetProperty("message").GetString());
            Assert.Equal("reservations", doc.RootElement.GetProperty("capability").GetString());
        }

        private static async Task<int> Book(HttpClient client, TimeZoneInfo zone)
        {
            var created = await client.PostAsync("/api/reservations", Json(Booking(zone)));
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            using var doc = JsonDocument.Parse(await created.Content.ReadAsStringAsync());
            return doc.RootElement.GetProperty("id").GetInt32();
        }

        [Fact]
        public async Task FeatureOn_EveryStaffRole_UsesReservations()
        {
            var (f, zone) = Build();
            using var factory = f;
            SetTenant(f, 1, TenantCapabilities.ForType(OutletTypes.Restaurant));
            foreach (var role in StaffRoles)
            {
                var client = As(f, role);
                Assert.Equal(HttpStatusCode.OK, (await client.GetAsync($"/api/reservations?date={Day(zone)}")).StatusCode);
                Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/reservations/upcoming")).StatusCode);
            }
            var id = await Book(As(f, "waiter"), zone);
            Assert.True(id > 0);
            Assert.Equal(HttpStatusCode.OK, (await As(f, "cashier").PostAsync($"/api/reservations/{id}/status", Json(new { status = "cancelled" }))).StatusCode);
        }

        [Fact]
        public async Task OldBusinessWithoutAList_KeepsReservations()
        {
            var (f, zone) = Build();
            using var factory = f;
            SetTenant(f, 1, null);
            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").GetAsync($"/api/reservations?date={Day(zone)}")).StatusCode);
        }

        [Fact]
        public async Task FeatureOff_EveryEndpoint_Gets403WithTheMessage_ForEveryStaffRole()
        {
            var (f, zone) = Build();
            using var factory = f;
            var id = await Book(As(f, "waiter"), zone);
            SetTenant(f, 1, TenantCapabilities.ForType(OutletTypes.Cafe)); // a cafe has tables but no reservations
            foreach (var role in StaffRoles)
            {
                var client = As(f, role);
                await AssertOff(await client.GetAsync($"/api/reservations?date={Day(zone)}"));
                await AssertOff(await client.GetAsync("/api/reservations"));
                await AssertOff(await client.GetAsync("/api/reservations/upcoming"));
                await AssertOff(await client.PostAsync("/api/reservations", Json(Booking(zone, "Shah " + role))));
                await AssertOff(await client.PutAsync($"/api/reservations/{id}", Json(Booking(zone, "Changed"))));
                await AssertOff(await client.PostAsync($"/api/reservations/{id}/status", Json(new { status = "cancelled" })));
            }
            var stored = Assert.Single(Stored(f));
            Assert.Equal("Patel family", stored.CustomerName);
            Assert.Equal(ReservationStatus.Booked, stored.Status);
        }

        [Fact]
        public async Task FeatureOff_WrongInput_StillGets403_Not400()
        {
            var (f, zone) = Build();
            using var factory = f;
            SetTenant(f, 1, "[]");
            var client = As(f, "manager");
            await AssertOff(await client.PostAsync("/api/reservations", Json(new { })));
            await AssertOff(await client.PostAsync("/api/reservations", Json(new { customerName = "", people = 0, date = "31-12-2026", time = "25:99" })));
            await AssertOff(await client.GetAsync("/api/reservations?date=yesterday"));
            await AssertOff(await client.GetAsync("/api/reservations/upcoming?minutes=-5"));
            await AssertOff(await client.PostAsync("/api/reservations/999999/status", Json(new { status = "nonsense" })));
            Assert.Empty(Stored(f));
        }

        [Fact]
        public async Task Kitchen_StillGets403_WhetherTheFeatureIsOnOrOff()
        {
            var (f, zone) = Build();
            using var factory = f;
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "kitchen").GetAsync($"/api/reservations?date={Day(zone)}")).StatusCode);
            SetTenant(f, 1, "[]");
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "kitchen").GetAsync($"/api/reservations?date={Day(zone)}")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "kitchen").PostAsync("/api/reservations", Json(Booking(zone)))).StatusCode);
            Assert.Empty(Stored(f));
        }

        [Fact]
        public async Task AnotherBusinessSwitchedOff_DoesNotChangeThisOne()
        {
            var (f, zone) = Build();
            using var factory = f;
            var other = AddTenant(f, "Night Kitchen", TenantCapabilities.ForType(OutletTypes.CloudKitchen));
            await AssertOff(await As(f, "admin", other.ToString(CultureInfo.InvariantCulture)).GetAsync($"/api/reservations?date={Day(zone)}"));
            await AssertOff(await As(f, "waiter", other.ToString(CultureInfo.InvariantCulture)).PostAsync("/api/reservations", Json(Booking(zone))));
            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").GetAsync($"/api/reservations?date={Day(zone)}")).StatusCode);
            await Book(As(f, "waiter"), zone);
            Assert.Single(Stored(f));
        }

        [Fact]
        public async Task PlanWithoutReservations_Gets403_AndAPlanWithIt_Works()
        {
            var (f, zone) = Build(new Dictionary<string, string?>
            {
                ["Plans:monthly:Capabilities"] = "tables,stock",
                ["Plans:yearly:Capabilities"] = "tables,reservations"
            });
            using var factory = f;
            SetTenant(f, 1, null, "monthly");
            await AssertOff(await As(f, "admin").GetAsync($"/api/reservations?date={Day(zone)}"));
            await AssertOff(await As(f, "waiter").PostAsync("/api/reservations", Json(Booking(zone))));
            SetTenant(f, 1, null, "yearly");
            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").GetAsync($"/api/reservations?date={Day(zone)}")).StatusCode);
            await Book(As(f, "waiter"), zone);
        }

        [Fact]
        public async Task SwitchedBackOn_TheOldBookingsAreStillThere()
        {
            var (f, zone) = Build();
            using var factory = f;
            await Book(As(f, "waiter"), zone);
            SetTenant(f, 1, TenantCapabilities.ForType(OutletTypes.Bakery));
            await AssertOff(await As(f, "admin").GetAsync($"/api/reservations?date={Day(zone)}"));
            SetTenant(f, 1, TenantCapabilities.ForType(OutletTypes.Restaurant));
            var list = await As(f, "admin").GetAsync($"/api/reservations?date={Day(zone)}");
            Assert.Equal(HttpStatusCode.OK, list.StatusCode);
            using var doc = JsonDocument.Parse(await list.Content.ReadAsStringAsync());
            Assert.Equal("Patel family", Assert.Single(doc.RootElement.EnumerateArray()).GetProperty("customerName").GetString());
        }
    }
}
