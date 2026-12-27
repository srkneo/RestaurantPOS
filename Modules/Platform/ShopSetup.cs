using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Platform
{
    public record ShopSetupRequest(string? RestaurantName, string? OutletType, string? OwnerName, string? OwnerEmail, string? OwnerPassword, string? OwnerPhone = null);

    public record ShopSetupDto(bool Needed, IReadOnlyList<string> Types);

    // WIN2a: the first start of the POS on a Windows shop PC. The installer asks nothing, so the owner gives the business a
    // name and chooses a password here. Only on this PC itself, and only while there is no owner yet; after that, and
    // everywhere else, there is no such page (404).
    public static class ShopSetup
    {
        private static readonly SemaphoreSlim One = new(1, 1);

        // The Grocery edition offers grocery stores, the Restaurant edition every other type.
        public static IReadOnlyList<string> TypesOf(string? edition) =>
            OutletTypes.Keys.Where(k => k == OutletTypes.Grocery == (edition == OutletTypes.Grocery)).ToList();

        public static bool IsThisPc(IPAddress? address) =>
            address is not null && IPAddress.IsLoopback(address.IsIPv4MappedToIPv6 ? address.MapToIPv4() : address);

        private static async Task<bool> NeededAsync(HttpContext http, IConfiguration config, AppDbContext db, CancellationToken ct) =>
            string.Equals(config["Shop:Setup"], "true", StringComparison.OrdinalIgnoreCase)
            && IsThisPc(http.Connection.RemoteIpAddress)
            && !await db.Users.AnyAsync(u => !u.IsPlatformAdmin, ct);

        public static WebApplication MapShopSetupEndpoints(this WebApplication app)
        {
            app.MapGet("/api/setup", async (HttpContext http, IConfiguration config, AppDbContext db, CancellationToken ct) =>
                    await NeededAsync(http, config, db, ct)
                        ? Results.Ok(new ShopSetupDto(true, TypesOf(config["Shop:Edition"])))
                        : Results.NotFound())
                .AllowAnonymous().RequireRateLimiting(RateLimits.Qr).WithTags("Setup")
                .WithName("GetShopSetup").WithSummary("A new Windows shop PC: the business types to choose from (404 when it is set up)");

            app.MapPost("/api/setup", async (ShopSetupRequest req, HttpContext http, IConfiguration config, AppDbContext db,
                UserManager<AppUser> users, SignInManager<AppUser> signIn, LicenceDesk desk, CancellationToken ct) =>
            {
                await One.WaitAsync(ct);
                try
                {
                    if (!await NeededAsync(http, config, db, ct)) return Results.NotFound();
                    var type = req.OutletType?.Trim();
                    var errors = await PlatformEndpoints.ValidateAsync(new CreateTenantRequest(
                        req.RestaurantName, "Main", req.OwnerName, req.OwnerEmail, req.OwnerPassword, type), users);
                    if (type is null || !TypesOf(config["Shop:Edition"]).Contains(type)) errors["outlettype"] = new[] { "Choose a known outlet type." };
                    // SELF1: with the mobile number the 30-day free trial starts by itself.
                    var phone = req.OwnerPhone?.Trim();
                    if (!string.IsNullOrEmpty(phone) && !SubscriptionEndpoints.IsMobile(phone)) errors["ownerphone"] = new[] { "Enter a 10-digit mobile number." };
                    if (errors.Count > 0) return Results.ValidationProblem(errors);
                    var (owner, problems) = await CreateAsync(req, type!, db, users, ct);
                    if (owner is null) return Results.ValidationProblem(problems!);
                    await signIn.SignInAsync(owner, isPersistent: false);
                    return Results.Ok(new { trial = await desk.TryStartTrial(phone, owner.DisplayName, owner.Email, ct) });
                }
                finally
                {
                    One.Release();
                }
            })
                .AllowAnonymous().RequireRateLimiting(RateLimits.Login).WithTags("Setup")
                .WithName("SetUpShop").WithSummary("A new Windows shop PC: name the business and create its owner");
            return app;
        }

        // The database starts with one empty business (id 1). It becomes this shop.
        private static async Task<(AppUser? Owner, Dictionary<string, string[]>? Problems)> CreateAsync(ShopSetupRequest req, string type,
            AppDbContext db, UserManager<AppUser> users, CancellationToken ct)
        {
            var email = req.OwnerEmail!.Trim();
            var owner = new AppUser { UserName = email, Email = email, EmailConfirmed = true, DisplayName = req.OwnerName!.Trim(), TenantId = 1, OutletId = 1 };
            var created = await users.CreateAsync(owner, req.OwnerPassword!);
            if (!created.Succeeded)
                return (null, new Dictionary<string, string[]> { ["owneremail"] = created.Errors.Select(e => e.Description).ToArray() });
            await users.AddToRoleAsync(owner, "admin");

            var tenant = await db.Tenants.FirstAsync(t => t.Id == 1, ct);
            tenant.Name = req.RestaurantName!.Trim();
            if (!string.IsNullOrWhiteSpace(req.OwnerPhone)) tenant.OwnerPhone = req.OwnerPhone.Trim();
            var outlet = await db.Outlets.IgnoreQueryFilters().FirstAsync(o => o.TenantId == 1, ct);
            outlet.Settings = OutletTypes.ApplyPreset(type, outlet.GetSettings()).ToJson();
            // Saves the changes above too.
            await PlatformEndpoints.UpdateFeaturesAsync(tenant, new UpdateFeaturesRequest(type, null), db);
            return (owner, null);
        }
    }
}
